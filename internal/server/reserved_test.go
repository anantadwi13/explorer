package server_test

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/anantadwi13/explorer/internal/server"
)

// addExplorerFolder puts an unfinished upload where the server would.
func addExplorerFolder(t *testing.T, root string) {
	t.Helper()
	os.MkdirAll(filepath.Join(root, ".explorer", "uploads"), 0o700)
	os.WriteFile(filepath.Join(root, ".explorer", "uploads", strings.Repeat("a", 32)+".part"), []byte("secret"), 0o600)
	os.WriteFile(filepath.Join(root, ".explorer", ".gitignore"), []byte("*\n"), 0o644)
}

func treeNames(t *testing.T, srv http.Handler, c *http.Cookie, p string) []string {
	t.Helper()
	w := do(srv, "GET", "/api/tree?path="+p, "", nil, cookiesOf(c)...)
	if w.Code != 200 {
		t.Fatalf("tree %q: %d %s", p, w.Code, w.Body.String())
	}
	var resp struct{ Entries []struct{ Name string } }
	json.Unmarshal(w.Body.Bytes(), &resp)
	var out []string
	for _, e := range resp.Entries {
		out = append(out, e.Name)
	}
	return out
}

func cookiesOf(c *http.Cookie) []*http.Cookie {
	if c == nil {
		return nil
	}
	return []*http.Cookie{c}
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

func TestReservedHiddenFromRootListing(t *testing.T) {
	root := makeTestRoot(t)
	addExplorerFolder(t, root)
	os.Mkdir(filepath.Join(root, ".EXPLORER"), 0o755) // also hidden (case-insensitive)
	srv := server.New(root)
	names := treeNames(t, srv, nil, "")
	if contains(names, ".explorer") || contains(names, ".EXPLORER") || !contains(names, "readme.md") {
		t.Errorf("%v", names)
	}
}

func TestReservedReadsRefusedInEveryMode(t *testing.T) {
	root := makeTestRoot(t)
	addExplorerFolder(t, root)
	id := strings.Repeat("a", 32)
	rw, _, c := newUploadServerAt(t, root)
	ro := server.New(root)
	for name, tc := range map[string]struct {
		srv http.Handler
		c   *http.Cookie
	}{"read-only": {ro, nil}, "write": {rw, c}} {
		t.Run(name, func(t *testing.T) {
			for _, p := range []string{
				"/raw/.explorer/uploads/" + id + ".part",
				"/raw/.EXPLORER/uploads/" + id + ".part",
				"/raw/.explorer/nothing",
				"/raw/.explorer",
				"/api/meta?path=.explorer/uploads/" + id + ".part",
				"/api/meta?path=.Explorer",
				"/api/tree?path=.explorer",
				"/api/tree?path=.explorer/uploads",
				"/api/tree?path=./.explorer/",
				"/api/count?path=.explorer",
			} {
				if name == "read-only" && strings.HasPrefix(p, "/api/count") {
					continue // read_only answers first
				}
				assertStatusKind(t, do(tc.srv, "GET", p, "", nil, cookiesOf(tc.c)...), 403, "forbidden_path")
			}
			// ?ref= does not read the folder
			w := do(tc.srv, "GET", "/raw/.explorer/uploads/"+id+".part?ref=HEAD", "", nil, cookiesOf(tc.c)...)
			if w.Code == 200 || strings.Contains(w.Body.String(), "forbidden_path") {
				t.Errorf("ref request: %d %s", w.Code, w.Body.String())
			}
		})
	}
}

func TestReservedNotReachableThroughSymlink(t *testing.T) {
	root := makeTestRoot(t)
	addExplorerFolder(t, root)
	os.Symlink(".explorer/uploads", filepath.Join(root, "peek"))
	os.Symlink(".explorer", filepath.Join(root, "peek2"))
	srv := server.New(root)
	id := strings.Repeat("a", 32)
	assertStatusKind(t, do(srv, "GET", "/api/tree?path=peek", "", nil), 403, "forbidden_path")
	assertStatusKind(t, do(srv, "GET", "/api/tree?path=peek2", "", nil), 403, "forbidden_path")
	assertStatusKind(t, do(srv, "GET", "/raw/peek/"+id+".part", "", nil), 403, "forbidden_path")
	assertStatusKind(t, do(srv, "GET", "/api/meta?path=peek/"+id+".part", "", nil), 403, "forbidden_path")
}

func TestReservedWritesRefused(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	addExplorerFolder(t, root)
	id := strings.Repeat("a", 32)
	os.WriteFile(filepath.Join(root, ".explorer", "notes.txt"), []byte("x"), 0o600)
	os.Symlink(".explorer", filepath.Join(root, "peek"))
	os.Symlink(".explorer/notes.txt", filepath.Join(root, "peek.txt"))
	os.Mkdir(filepath.Join(root, "stuff"), 0o755)
	os.WriteFile(filepath.Join(root, "stuff", "a.txt"), nil, 0o644)

	assertStatusKind(t, put(srv, ".explorer/notes.txt", "x", "*", c), 403, "forbidden_path")
	assertStatusKind(t, put(srv, ".EXPLORER/new.txt", "x", "*", c), 403, "forbidden_path")
	assertStatusKind(t, put(srv, "peek.txt", "x", "*", c), 403, "forbidden_path")
	assertStatusKind(t, put(srv, "peek/notes.txt", "x", "*", c), 403, "forbidden_path")

	for _, p := range []string{".explorer", ".EXPLORER", ".explorer/new.txt", ".explorer/uploads/" + id + ".part", "peek/new.txt"} {
		assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", p, "type", "file")), 403, "forbidden_path")
		assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", p, "type", "folder")), 403, "forbidden_path")
	}
	for _, p := range []string{".explorer", ".explorer/notes.txt", "peek/notes.txt"} {
		assertStatusKind(t, post(srv, c, "/api/rename", jsonBody("path", p, "name", "x")), 403, "forbidden_path")
		assertStatusKind(t, post(srv, c, "/api/delete", jsonBody("path", p, "confirm", p)), 403, "forbidden_path")
	}
	// renamed into place, in the served root
	assertStatusKind(t, post(srv, c, "/api/rename", jsonBody("path", "stuff", "name", ".explorer")), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/rename", jsonBody("path", "stuff", "name", ".EXPLORER")), 403, "forbidden_path")
	// a rename into the folder is not possible either (names have no slash), and
	// a rename inside it is refused above
	assertStatusKind(t, do(srv, "GET", "/api/count?path=.explorer", "", nil, c), 403, "forbidden_path")
	assertStatusKind(t, do(srv, "GET", "/api/count?path=peek", "", nil, c), 403, "forbidden_path")

	if !exists(filepath.Join(root, "stuff", "a.txt")) || exists(filepath.Join(root, ".explorer", "new.txt")) {
		t.Error("something was changed")
	}
	if readFile(t, filepath.Join(root, ".explorer", "notes.txt")) != "x" {
		t.Error("notes.txt in .explorer changed")
	}
	if !exists(filepath.Join(root, ".explorer", "uploads", id+".part")) {
		t.Error("the unfinished upload was deleted")
	}
}

func TestReservedDeeperIsOrdinary(t *testing.T) {
	root := makeTestRoot(t)
	os.MkdirAll(filepath.Join(root, "docs", ".explorer"), 0o755)
	os.WriteFile(filepath.Join(root, "docs", ".explorer", "readme.txt"), []byte("hello"), 0o644)
	srv, _, c := newUploadServerAt(t, root)
	if names := treeNames(t, srv, c, "docs"); !contains(names, ".explorer") {
		t.Errorf("%v", names)
	}
	w := do(srv, "GET", "/raw/docs/.explorer/readme.txt", "", nil, c)
	if w.Code != 200 || w.Body.String() != "hello" {
		t.Errorf("%d %s", w.Code, w.Body.String())
	}
	if w := put(srv, "docs/.explorer/readme.txt", "bye", "*", c); w.Code != 200 {
		t.Errorf("save: %d %s", w.Code, w.Body.String())
	}
	if w := post(srv, c, "/api/create", jsonBody("path", "docs/.explorer/new.txt", "type", "file")); w.Code != 201 {
		t.Errorf("create: %d %s", w.Code, w.Body.String())
	}
	if w := post(srv, c, "/api/rename", jsonBody("path", "docs/.explorer", "name", ".explorer2")); w.Code != 200 {
		t.Errorf("rename: %d %s", w.Code, w.Body.String())
	}
	if w := post(srv, c, "/api/rename", jsonBody("path", "docs/.explorer2", "name", ".explorer")); w.Code != 200 {
		t.Errorf("rename back: %d %s", w.Code, w.Body.String())
	}
}

func TestReservedCountSkipsExplorerFolder(t *testing.T) {
	root := makeTestRoot(t)
	addExplorerFolder(t, root)
	srv, _, c := newUploadServerAt(t, root)
	before := do(srv, "GET", "/api/count?path=", "", nil, c).Body.String()
	os.WriteFile(filepath.Join(root, ".explorer", "uploads", "more"), nil, 0o600)
	after := do(srv, "GET", "/api/count?path=", "", nil, c).Body.String()
	if before != after {
		t.Errorf("count changed with .explorer content: %s vs %s", before, after)
	}
}

func TestReservedRefViewsUnaffected(t *testing.T) {
	// A commit that tracks a file inside .explorer is still readable by ref:
	// the rule is about the folder, not the git objects.
	root := t.TempDir()
	initRepo(t, root)
	os.MkdirAll(filepath.Join(root, ".explorer"), 0o755)
	os.WriteFile(filepath.Join(root, ".explorer", "tracked.txt"), []byte("in git"), 0o644)
	runGit(t, root, "add", "-f", "-A")
	runGit(t, root, "commit", "-m", "x")
	sha := headSHA(t, root)
	srv := server.New(root)
	w := do(srv, "GET", "/raw/.explorer/tracked.txt?ref="+sha, "", nil)
	if w.Code != 200 || w.Body.String() != "in git" {
		t.Errorf("%d %s", w.Code, w.Body.String())
	}
	if w := do(srv, "GET", "/api/meta?path=.explorer/tracked.txt&ref="+sha, "", nil); w.Code != 200 {
		t.Errorf("meta by ref: %d %s", w.Code, w.Body.String())
	}
	assertStatusKind(t, do(srv, "GET", "/raw/.explorer/tracked.txt", "", nil), 403, "forbidden_path")
}
