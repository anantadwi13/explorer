package server_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/anantadwi13/explorer/internal/server"
)

func TestTreeMarksFollowedLinks(t *testing.T) {
	root, _ := filepath.EvalSymlinks(t.TempDir())
	os.Mkdir(filepath.Join(root, "dir"), 0700)
	os.WriteFile(filepath.Join(root, "file.txt"), []byte("x"), 0600)
	for link, target := range map[string]string{"to-dir": "dir", "to-file": "file.txt"} {
		if err := os.Symlink(target, filepath.Join(root, link)); err != nil {
			t.Skipf("symlinks unavailable: %v", err)
		}
	}
	w := httptest.NewRecorder()
	server.New(root).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/tree?path=", nil))

	var resp struct {
		Entries []struct {
			Name, Type string
			Symlink    bool
		}
	}
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, e := range resp.Entries {
		got[e.Name] = fmt.Sprintf("%s %t", e.Type, e.Symlink)
	}
	want := map[string]string{"dir": "dir false", "file.txt": "file false", "to-dir": "dir true", "to-file": "file true"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("entries = %v, want %v", got, want)
	}
}

func TestOutsideLinks(t *testing.T) {
	root, outside := t.TempDir(), t.TempDir()
	root, _ = filepath.EvalSymlinks(root)
	os.WriteFile(filepath.Join(outside, "secret-name.txt"), []byte("x"), 0600)
	for link, target := range map[string]string{
		"to-file":     filepath.Join(outside, "secret-name.txt"),
		"to-dir":      outside,
		"to-missing":  filepath.Join(outside, "secret-missing"),
		"rel-missing": "../secret-missing",
		"chain":       "to-missing",
		"in-missing":  "nothing-here",
		"loop":        "loop",
	} {
		if err := os.Symlink(target, filepath.Join(root, link)); err != nil {
			t.Skipf("symlinks unavailable: %v", err)
		}
	}
	srv := server.New(root)
	get := func(url string) (int, string) {
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, httptest.NewRequest(http.MethodGet, url, nil))
		return w.Code, w.Body.String()
	}

	_, body := get("/api/tree?path=")
	want := `{"entries":[{"name":"chain","type":"outside_link"},{"name":"rel-missing","type":"outside_link"},` +
		`{"name":"to-dir","type":"outside_link"},{"name":"to-file","type":"outside_link"},{"name":"to-missing","type":"outside_link"}]}`
	if strings.TrimSpace(body) != want {
		t.Errorf("listing = %s\nwant      %s", body, want)
	}

	for _, p := range []string{"to-file", "to-dir", "to-missing", "rel-missing", "chain", "to-dir/secret-name.txt", "to-dir/nope"} {
		for _, url := range []string{"/api/tree?path=" + p, "/api/meta?path=" + p, "/raw/" + p} {
			code, body := get(url)
			if code != http.StatusBadRequest || !strings.Contains(body, `"outside_root"`) || strings.Contains(body, "secret") {
				t.Errorf("%s: %d %s", url, code, body)
			}
		}
	}

	for _, p := range []string{"in-missing", "loop", "nothing"} {
		if code, body := get("/api/meta?path=" + p); code != http.StatusNotFound {
			t.Errorf("%s: %d %s, want not_found", p, code, body)
		}
	}
}
