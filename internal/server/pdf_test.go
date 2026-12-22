package server_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/anantadwi13/explorer/internal/server"
)

func pdfServer(t *testing.T) *server.Server {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "a.pdf"), []byte("%PDF-1.7\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	return server.New(root)
}

func get(srv http.Handler, target string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	srv.ServeHTTP(w, httptest.NewRequest(http.MethodGet, target, nil))
	return w
}

func TestPDFKind(t *testing.T) {
	srv := pdfServer(t)

	var meta map[string]any
	if err := json.Unmarshal(get(srv, "/api/meta?path=a.pdf").Body.Bytes(), &meta); err != nil {
		t.Fatal(err)
	}
	if meta["kind"] != "pdf" || meta["mime"] != "application/pdf" {
		t.Fatalf("meta = %v", meta)
	}
	if body := get(srv, "/api/tree?path=").Body.String(); !strings.Contains(body, `"kind":"pdf"`) {
		t.Fatalf("tree = %s", body)
	}
}

func TestSPAContentSecurityPolicy(t *testing.T) {
	srv := pdfServer(t)

	for _, target := range []string{"/", "/view/a.pdf", "/theme-init.js"} {
		csp := get(srv, target).Header().Get("Content-Security-Policy")
		if !strings.Contains(csp, "script-src 'self' 'wasm-unsafe-eval';") {
			t.Errorf("%s: Content-Security-Policy = %q", target, csp)
		}
	}
	if csp := get(srv, "/raw/a.pdf").Header().Get("Content-Security-Policy"); csp != "sandbox" {
		t.Errorf("/raw/: Content-Security-Policy = %q, want sandbox", csp)
	}
}
