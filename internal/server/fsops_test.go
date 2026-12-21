package server_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/anantadwi13/explorer/internal/server"
)

// newFsServer is a write-mode server whose root also has an `outside` folder
// next to it, with a sentinel that no test may disturb.
func newFsServer(t *testing.T) (*server.Server, string, *http.Cookie, string) {
	t.Helper()
	srv, root, c := newWriteServer(t)
	t.Cleanup(func() { srv.Close() })
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "sentinel.txt"), []byte("keep"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ents, _ := os.ReadDir(outside)
		if len(ents) != 1 || readFile(t, filepath.Join(outside, "sentinel.txt")) != "keep" {
			t.Errorf("the folder outside the root was changed: %v", ents)
		}
	})
	return srv, root, c, outside
}

func post(srv http.Handler, c *http.Cookie, route, body string) *httptest.ResponseRecorder {
	if c == nil {
		return do(srv, http.MethodPost, route, body, nil)
	}
	return do(srv, http.MethodPost, route, body, nil, c)
}

func jsonBody(kv ...string) string {
	var parts []string
	for i := 0; i+1 < len(kv); i += 2 {
		k, _ := json.Marshal(kv[i])
		v, _ := json.Marshal(kv[i+1])
		parts = append(parts, string(k)+":"+string(v))
	}
	return "{" + strings.Join(parts, ",") + "}"
}

func exists(p string) bool {
	_, err := os.Lstat(p)
	return err == nil
}

// --- opt-in, session, origin ---

func TestFsopsRefusedWithoutWrite(t *testing.T) {
	srv, root := newTestServer(t)
	for _, tc := range []struct{ method, route, body string }{
		{"POST", "/api/create", `{"path":"new.txt","type":"file"}`},
		{"POST", "/api/rename", `{"path":"notes.txt","name":"x"}`},
		{"POST", "/api/delete", `{"path":"notes.txt","confirm":"notes.txt"}`},
		{"GET", "/api/count?path=docs", ""},
		{"POST", "/api/count", ""}, // wrong method: still read_only first
		// before the Origin check, as for PUT /raw/
	} {
		w := do(srv, tc.method, tc.route, tc.body, nil)
		assertStatusKind(t, w, 403, "read_only")
	}
	w := do(srv, "POST", "/api/create", `{"path":"new.txt","type":"file"}`, map[string]string{"Origin": "http://evil.example"})
	assertStatusKind(t, w, 403, "read_only")
	if exists(filepath.Join(root, "new.txt")) {
		t.Error("new.txt was created")
	}
	if !exists(filepath.Join(root, "notes.txt")) {
		t.Error("notes.txt was deleted")
	}
}

func TestFsopsNeedSession(t *testing.T) {
	srv, root, _, _ := newFsServer(t)
	w := post(srv, nil, "/api/delete", `{"path":"notes.txt","confirm":"notes.txt"}`)
	assertStatusKind(t, w, 401, "unauthorized")
	w = do(srv, "GET", "/api/count?path=docs", "", nil)
	assertStatusKind(t, w, 401, "unauthorized")
	if !exists(filepath.Join(root, "notes.txt")) {
		t.Error("notes.txt was deleted")
	}
}

func TestFsopsForbiddenOrigin(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	w := do(srv, "POST", "/api/delete", `{"path":"notes.txt","confirm":"notes.txt"}`, map[string]string{"Origin": "http://evil.example"}, c)
	assertStatusKind(t, w, 403, "forbidden_origin")
	if !exists(filepath.Join(root, "notes.txt")) {
		t.Error("notes.txt was deleted")
	}
}

// --- body and method ---

func TestFsopsBodyAndMethod(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	big := `{"path":"` + strings.Repeat("a", 5000) + `","type":"file"}`
	for name, tc := range map[string]struct{ route, body string }{
		"empty":             {"/api/create", ""},
		"not json":          {"/api/create", "path=x"},
		"missing type":      {"/api/create", `{"path":"x"}`},
		"missing path":      {"/api/create", `{"type":"file"}`},
		"unknown field":     {"/api/create", `{"path":"x","type":"file","extra":1}`},
		"bad type":          {"/api/create", `{"path":"x","type":"symlink"}`},
		"trailing data":     {"/api/create", `{"path":"x","type":"file"} {}`},
		"oversized":         {"/api/create", big},
		"rename no name":    {"/api/rename", `{"path":"notes.txt"}`},
		"delete no confirm": {"/api/delete", `{"path":"notes.txt"}`},
	} {
		t.Run(name, func(t *testing.T) {
			assertStatusKind(t, post(srv, c, tc.route, tc.body), 400, "bad_request")
		})
	}
	for _, route := range []string{"/api/create", "/api/rename", "/api/delete"} {
		assertStatusKind(t, do(srv, "GET", route, "", nil, c), 405, "bad_request")
	}
	assertStatusKind(t, do(srv, "POST", "/api/count?path=docs", "", nil, c), 405, "bad_request")
	if exists(filepath.Join(root, "x")) {
		t.Error("x was created")
	}
}

// --- names and paths ---

func TestCreateTraversalRefused(t *testing.T) {
	srv, root, c, outside := newFsServer(t)
	for _, p := range []string{"../escape", "docs/../../escape", "docs//x", "./x", "docs/./x"} {
		w := post(srv, c, "/api/create", jsonBody("path", p, "type", "folder"))
		assertStatusKind(t, w, 400, "outside_root")
	}
	if exists(filepath.Join(filepath.Dir(root), "escape")) || exists(filepath.Join(outside, "escape")) {
		t.Error("something was created outside")
	}
}

func TestInvalidNames(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	long := strings.Repeat("a", 256)
	for name, n := range map[string]string{
		"slash": "sub/b.txt", "backslash": `a\b`, "dot": ".", "dotdot": "..", "empty": "",
		"nul": "a\x00b", "long": long, "git": ".git", "GIT": ".GIT", "Git": ".Git",
	} {
		t.Run(name, func(t *testing.T) {
			w := post(srv, c, "/api/rename", jsonBody("path", "notes.txt", "name", n))
			assertStatusKind(t, w, 400, "invalid_name")
		})
	}
	if !exists(filepath.Join(root, "notes.txt")) {
		t.Error("notes.txt vanished")
	}
	// create: the last segment is a name too
	assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", "docs/"+long, "type", "file")), 400, "invalid_name")
	assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", "", "type", "file")), 400, "invalid_name")
}

func TestUnusualNamesAllowed(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	for _, n := range []string{"my notes.md", "résumé.md", "日本語.txt", ".env", ".gitignore", "a.git", strings.Repeat("é", 127)} {
		w := post(srv, c, "/api/create", jsonBody("path", n, "type", "file"))
		if w.Code != 201 {
			t.Errorf("%q: %d %s", n, w.Code, w.Body.String())
		}
		if !exists(filepath.Join(root, n)) {
			t.Errorf("%q not created", n)
		}
	}
}

func TestNothingInsideGit(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	os.MkdirAll(filepath.Join(root, ".git", "hooks"), 0o755)
	os.WriteFile(filepath.Join(root, ".git", "config"), []byte("x"), 0o600)
	assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", ".git/hooks/pre-commit", "type", "file")), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", ".GIT/x", "type", "file")), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", "docs/.Git", "type", "folder")), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/rename", jsonBody("path", ".git/config", "name", "c2")), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/rename", jsonBody("path", ".git", "name", "g2")), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/delete", jsonBody("path", ".git", "confirm", ".git")), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/delete", jsonBody("path", ".git/config", "confirm", ".git/config")), 403, "forbidden_path")
	if !exists(filepath.Join(root, ".git", "config")) || exists(filepath.Join(root, ".git", "hooks", "pre-commit")) {
		t.Error(".git was changed")
	}
}

// Names that open .git or .explorer on Windows (trailing dots and spaces,
// streams, 8.3 short names) or on HFS+ (ignored invisible code points) are
// refused on every system.
var gitLookalikes = []string{".git.", ".git ", ".GIT. .", ".git::$INDEX_ALLOCATION", ".git:x", "GIT~1", "git~12", ".g\u200cit", "\u200e.git\ufeff"}
var explorerLookalikes = []string{".explorer.", ".EXPLORER ", ".explorer::$DATA", "EXPLOR~1", ".expl\u200dorer"}

func TestGitLookalikeNamesRefused(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	for _, n := range gitLookalikes {
		assertStatusKind(t, post(srv, c, "/api/rename", jsonBody("path", "notes.txt", "name", n)), 400, "invalid_name")
		assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", "docs/"+n, "type", "folder")), 403, "forbidden_path")
		assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", n+"/hooks", "type", "folder")), 403, "forbidden_path")
		assertStatusKind(t, post(srv, c, "/api/upload", startBody("docs/"+n, 3, false)), 403, "forbidden_path")
		if exists(filepath.Join(root, "docs", n)) {
			t.Errorf("%q was created", n)
		}
	}
	// An entry with such a name that is already there (on Linux it is an
	// ordinary file) cannot be changed either, so the rule is the same on
	// every system.
	os.WriteFile(filepath.Join(root, ".git."), []byte("x"), 0o644)
	assertStatusKind(t, post(srv, c, "/api/delete", jsonBody("path", ".git.", "confirm", ".git.")), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/rename", jsonBody("path", ".git.", "name", "y")), 403, "forbidden_path")
	if !exists(filepath.Join(root, ".git.")) {
		t.Error(".git. was removed")
	}
}

func TestExplorerLookalikeNamesRefusedAtRoot(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	for _, n := range explorerLookalikes {
		assertStatusKind(t, post(srv, c, "/api/rename", jsonBody("path", "notes.txt", "name", n)), 403, "forbidden_path")
		assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", n, "type", "folder")), 403, "forbidden_path")
		assertStatusKind(t, post(srv, c, "/api/upload", startBody(n+"/uploads/x.json", 3, false)), 403, "forbidden_path")
		if exists(filepath.Join(root, n)) {
			t.Errorf("%q was created", n)
		}
	}
	// deeper down they are ordinary names, like .explorer itself
	if w := post(srv, c, "/api/create", jsonBody("path", "docs/.explorer.", "type", "file")); w.Code != 201 {
		t.Errorf("docs/.explorer.: %d %s", w.Code, w.Body.String())
	}
}

func TestLookalikeLikeNamesStillAllowed(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	for _, n := range []string{"git~", "git~x", "git~1a", ".gitx", "x.git.", ".explorers", "explor~", "a:b.txt"} {
		if w := post(srv, c, "/api/create", jsonBody("path", "docs/"+n, "type", "file")); w.Code != 201 {
			t.Errorf("%q: %d %s", n, w.Code, w.Body.String())
		}
		if !exists(filepath.Join(root, "docs", n)) {
			t.Errorf("%q not created", n)
		}
	}
}

func TestSymlinkIntoGitAsParent(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	os.MkdirAll(filepath.Join(root, ".git", "hooks"), 0o755)
	os.Symlink(".git/hooks", filepath.Join(root, "hooks"))
	assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", "hooks/post-merge", "type", "file")), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/rename", jsonBody("path", "hooks/x", "name", "y")), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/delete", jsonBody("path", "hooks/x", "confirm", "hooks/x")), 403, "forbidden_path")
	if exists(filepath.Join(root, ".git", "hooks", "post-merge")) {
		t.Error("file created inside .git")
	}
}

func TestSymlinkOutsideAsParent(t *testing.T) {
	srv, root, c, outside := newFsServer(t)
	os.Symlink(outside, filepath.Join(root, "out"))
	assertStatusKind(t, post(srv, c, "/api/create", jsonBody("path", "out/x.txt", "type", "file")), 400, "outside_root")
	assertStatusKind(t, post(srv, c, "/api/rename", jsonBody("path", "out/sentinel.txt", "name", "z")), 400, "outside_root")
	assertStatusKind(t, post(srv, c, "/api/delete", jsonBody("path", "out/sentinel.txt", "confirm", "out/sentinel.txt")), 400, "outside_root")
}

func TestSymlinkSwappedDuringCreate(t *testing.T) {
	srv, root, c, outside := newFsServer(t)
	os.Mkdir(filepath.Join(root, "swap"), 0o755)
	restore := server.SetAfterCheck(func() {
		os.Remove(filepath.Join(root, "swap"))
		os.Symlink(outside, filepath.Join(root, "swap"))
	})
	defer restore()
	w := post(srv, c, "/api/create", jsonBody("path", "swap/x.txt", "type", "file"))
	if w.Code == 201 {
		t.Fatalf("create succeeded: %s", w.Body.String())
	}
	assertStatusKind(t, w, 400, "outside_root")
	if exists(filepath.Join(outside, "x.txt")) {
		t.Error("file created outside the root")
	}
}

// --- create ---

func TestCreateFileAndFolder(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	os.Mkdir(filepath.Join(root, "notes"), 0o755)
	w := post(srv, c, "/api/create", `{"path":"notes/todo.md","type":"file"}`)
	if w.Code != 201 || strings.TrimSpace(w.Body.String()) != `{"path":"notes/todo.md"}` {
		t.Fatalf("file: %d %s", w.Code, w.Body.String())
	}
	st, err := os.Stat(filepath.Join(root, "notes", "todo.md"))
	if err != nil || !st.Mode().IsRegular() || st.Size() != 0 {
		t.Errorf("not an empty file: %v %v", st, err)
	}
	w = post(srv, c, "/api/create", `{"path":"notes/2027/","type":"folder"}`)
	if w.Code != 201 || strings.TrimSpace(w.Body.String()) != `{"path":"notes/2027"}` {
		t.Fatalf("folder: %d %s", w.Code, w.Body.String())
	}
	if st, err := os.Stat(filepath.Join(root, "notes", "2027")); err != nil || !st.IsDir() {
		t.Errorf("not a folder: %v", err)
	}
	// leading slash is ignored; creating at the root
	w = post(srv, c, "/api/create", `{"path":"/top.txt","type":"file"}`)
	if w.Code != 201 || !strings.Contains(w.Body.String(), `"top.txt"`) {
		t.Errorf("root create: %d %s", w.Code, w.Body.String())
	}
}

func TestCreateNameTaken(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	os.WriteFile(filepath.Join(root, "docs", "todo.md"), []byte("keep"), 0o600)
	assertStatusKind(t, post(srv, c, "/api/create", `{"path":"docs/todo.md","type":"folder"}`), 409, "exists")
	assertStatusKind(t, post(srv, c, "/api/create", `{"path":"docs/todo.md","type":"file"}`), 409, "exists")
	assertStatusKind(t, post(srv, c, "/api/create", `{"path":"docs","type":"folder"}`), 409, "exists")
	if readFile(t, filepath.Join(root, "docs", "todo.md")) != "keep" {
		t.Error("existing file was changed")
	}
}

func TestCreateOverDanglingSymlink(t *testing.T) {
	srv, root, c, outside := newFsServer(t)
	os.Symlink(filepath.Join(outside, "nope"), filepath.Join(root, "dangling"))
	assertStatusKind(t, post(srv, c, "/api/create", `{"path":"dangling","type":"file"}`), 409, "exists")
	if exists(filepath.Join(outside, "nope")) {
		t.Error("the link's target was created")
	}
}

func TestCreateParentMissingOrFile(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	assertStatusKind(t, post(srv, c, "/api/create", `{"path":"drafts/a.md","type":"file"}`), 404, "not_found")
	if exists(filepath.Join(root, "drafts")) {
		t.Error("drafts created")
	}
	assertStatusKind(t, post(srv, c, "/api/create", `{"path":"notes.txt/a.md","type":"file"}`), 400, "not_regular")
}

func TestCreateInsideSymlinkedFolder(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	os.Symlink(filepath.Join(root, "docs"), filepath.Join(root, "docs_link")) // absolute target
	os.Symlink("docs", filepath.Join(root, "docs_rel"))                       // relative target
	for _, l := range []string{"docs_link", "docs_rel"} {
		w := post(srv, c, "/api/create", jsonBody("path", l+"/new-"+l+".md", "type", "file"))
		if w.Code != 201 {
			t.Fatalf("%s: %d %s", l, w.Code, w.Body.String())
		}
		if !exists(filepath.Join(root, "docs", "new-"+l+".md")) {
			t.Errorf("%s: not created in the real folder", l)
		}
	}
}

func TestConcurrentSameCreate(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	const n = 12
	codes := make([]int, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			codes[i] = post(srv, c, "/api/create", `{"path":"same.txt","type":"file"}`).Code
		}()
	}
	wg.Wait()
	created, taken := 0, 0
	for _, code := range codes {
		switch code {
		case 201:
			created++
		case 409:
			taken++
		}
	}
	if created != 1 || taken != n-1 {
		t.Errorf("created=%d taken=%d codes=%v", created, taken, codes)
	}
	if !exists(filepath.Join(root, "same.txt")) {
		t.Error("not created")
	}
}

// --- rename ---

func TestRenameFile(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	os.MkdirAll(filepath.Join(root, "notes"), 0o755)
	os.WriteFile(filepath.Join(root, "notes", "todo.md"), []byte("body"), 0o600)
	w := post(srv, c, "/api/rename", `{"path":"notes/todo.md","name":"done.md"}`)
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"path":"notes/done.md"}` {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if readFile(t, filepath.Join(root, "notes", "done.md")) != "body" || exists(filepath.Join(root, "notes", "todo.md")) {
		t.Error("not renamed")
	}
	// a folder, at the root
	w = post(srv, c, "/api/rename", `{"path":"docs/","name":"manuals"}`)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"manuals"`) {
		t.Fatalf("folder: %d %s", w.Code, w.Body.String())
	}
	if !exists(filepath.Join(root, "manuals", "api.md")) {
		t.Error("folder not renamed")
	}
}

func TestRenameSymlinkRenamesLink(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	os.Symlink("notes.txt", filepath.Join(root, "link"))
	w := post(srv, c, "/api/rename", `{"path":"link","name":"link2"}`)
	if w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if tgt, err := os.Readlink(filepath.Join(root, "link2")); err != nil || tgt != "notes.txt" {
		t.Errorf("link2: %q %v", tgt, err)
	}
	if exists(filepath.Join(root, "link")) || readFile(t, filepath.Join(root, "notes.txt")) != "plain text" {
		t.Error("link or target wrong")
	}
	// a link to a folder is renamed, not its folder
	os.Symlink("docs", filepath.Join(root, "dlink"))
	if w := post(srv, c, "/api/rename", `{"path":"dlink","name":"dlink2"}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if !exists(filepath.Join(root, "docs", "api.md")) {
		t.Error("folder moved")
	}
}

func TestRenameTargetTaken(t *testing.T) {
	srv, root, c, outside := newFsServer(t)
	os.WriteFile(filepath.Join(root, "a.txt"), []byte("A"), 0o600)
	os.WriteFile(filepath.Join(root, "b.txt"), []byte("B"), 0o600)
	os.Symlink(filepath.Join(outside, "nope"), filepath.Join(root, "dangling"))
	assertStatusKind(t, post(srv, c, "/api/rename", `{"path":"a.txt","name":"b.txt"}`), 409, "exists")
	assertStatusKind(t, post(srv, c, "/api/rename", `{"path":"a.txt","name":"dangling"}`), 409, "exists")
	if readFile(t, filepath.Join(root, "a.txt")) != "A" || readFile(t, filepath.Join(root, "b.txt")) != "B" {
		t.Error("files changed")
	}
}

func TestRenameHardlinkIsNotSameName(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	os.WriteFile(filepath.Join(root, "a.txt"), []byte("A"), 0o600)
	if err := os.Link(filepath.Join(root, "a.txt"), filepath.Join(root, "b.txt")); err != nil {
		t.Skip("no hard links")
	}
	assertStatusKind(t, post(srv, c, "/api/rename", `{"path":"a.txt","name":"b.txt"}`), 409, "exists")
	if !exists(filepath.Join(root, "a.txt")) {
		t.Error("a.txt vanished")
	}
}

func TestRenameSameNameAndMissing(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	w := post(srv, c, "/api/rename", `{"path":"notes.txt","name":"notes.txt"}`)
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"path":"notes.txt"}` {
		t.Errorf("same name: %d %s", w.Code, w.Body.String())
	}
	if readFile(t, filepath.Join(root, "notes.txt")) != "plain text" {
		t.Error("changed")
	}
	assertStatusKind(t, post(srv, c, "/api/rename", `{"path":"missing.txt","name":"x"}`), 404, "not_found")
	assertStatusKind(t, post(srv, c, "/api/rename", `{"path":"nodir/x.txt","name":"y"}`), 404, "not_found")
}

func TestRenameRootRefused(t *testing.T) {
	srv, _, c, _ := newFsServer(t)
	assertStatusKind(t, post(srv, c, "/api/rename", `{"path":"","name":"x"}`), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/rename", `{"path":"/","name":"x"}`), 403, "forbidden_path")
}

func TestRenameCaseOnly(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	w := post(srv, c, "/api/rename", `{"path":"notes.txt","name":"Notes.txt"}`)
	if w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	ents, _ := os.ReadDir(root)
	found := false
	for _, e := range ents {
		if e.Name() == "Notes.txt" {
			found = true
		}
		if e.Name() == "notes.txt" {
			t.Error("old name still listed")
		}
	}
	if !found {
		t.Error("Notes.txt missing")
	}
}

// --- delete ---

func TestDeleteFile(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	w := post(srv, c, "/api/delete", `{"path":"docs/api.md","confirm":"docs/api.md"}`)
	if w.Code != 204 || w.Body.Len() != 0 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if exists(filepath.Join(root, "docs", "api.md")) {
		t.Error("still there")
	}
	assertStatusKind(t, post(srv, c, "/api/delete", `{"path":"docs/api.md","confirm":"docs/api.md"}`), 404, "not_found")
}

func TestDeleteConfirmMismatch(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	assertStatusKind(t, post(srv, c, "/api/delete", `{"path":"docs/api.md","confirm":"api.md"}`), 400, "bad_request")
	assertStatusKind(t, post(srv, c, "/api/delete", `{"path":"docs","confirm":"Docs"}`), 400, "bad_request")
	assertStatusKind(t, post(srv, c, "/api/delete", `{"path":"docs","confirm":" docs"}`), 400, "bad_request")
	assertStatusKind(t, post(srv, c, "/api/delete", `{"path":"docs","confirm":""}`), 400, "bad_request")
	if !exists(filepath.Join(root, "docs", "api.md")) {
		t.Error("deleted despite mismatch")
	}
}

func TestDeleteFolder(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	os.MkdirAll(filepath.Join(root, "old", "a", "b"), 0o755)
	os.WriteFile(filepath.Join(root, "old", "a", "b", "f.txt"), []byte("x"), 0o600)
	os.WriteFile(filepath.Join(root, "old", "g.txt"), []byte("x"), 0o600)
	w := post(srv, c, "/api/delete", `{"path":"old","confirm":"old/"}`)
	if w.Code != 204 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if exists(filepath.Join(root, "old")) {
		t.Error("still there")
	}
}

func TestDeleteSymlinkToFolder(t *testing.T) {
	srv, root, c, outside := newFsServer(t)
	os.Symlink("docs", filepath.Join(root, "link"))
	if w := post(srv, c, "/api/delete", `{"path":"link","confirm":"link"}`); w.Code != 204 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if exists(filepath.Join(root, "link")) || !exists(filepath.Join(root, "docs", "api.md")) {
		t.Error("link or target wrong")
	}
	// a link leaving the root is removed as a link; the target stays
	os.Symlink(outside, filepath.Join(root, "outlink"))
	if w := post(srv, c, "/api/delete", `{"path":"outlink","confirm":"outlink"}`); w.Code != 204 {
		t.Fatalf("outlink: %d %s", w.Code, w.Body.String())
	}
	if exists(filepath.Join(root, "outlink")) {
		t.Error("outlink still there")
	}
	// (the cleanup in newFsServer proves the sentinel survived)
}

func TestDeleteRootRefused(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	assertStatusKind(t, post(srv, c, "/api/delete", `{"path":"","confirm":""}`), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/delete", `{"path":"/","confirm":"/"}`), 403, "forbidden_path")
	if !exists(filepath.Join(root, "notes.txt")) {
		t.Error("root contents deleted")
	}
}

// --- count ---

func TestCountSmallFolder(t *testing.T) {
	srv, root, c, outside := newFsServer(t)
	os.MkdirAll(filepath.Join(root, "notes", "sub", "deep"), 0o755)
	for _, f := range []string{"a", "b", "c", "sub/d", "sub/deep/e"} {
		os.WriteFile(filepath.Join(root, "notes", f), nil, 0o600)
	}
	os.Symlink(outside, filepath.Join(root, "notes", "outlink")) // counted as one entry, not followed
	w := do(srv, "GET", "/api/count?path=notes", "", nil, c)
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"files":6,"capped":false}` {
		t.Errorf("%d %s", w.Code, w.Body.String())
	}
}

func TestCountCapped(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	big := filepath.Join(root, "big")
	os.Mkdir(big, 0o755)
	for i := 0; i < 1005; i++ {
		os.WriteFile(filepath.Join(big, fmt.Sprintf("f%04d", i)), nil, 0o600)
	}
	w := do(srv, "GET", "/api/count?path=big", "", nil, c)
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"files":1000,"capped":true}` {
		t.Errorf("%d %s", w.Code, w.Body.String())
	}
	// exactly 1000 is not capped
	os.Remove(filepath.Join(big, "f1004"))
	os.Remove(filepath.Join(big, "f1003"))
	os.Remove(filepath.Join(big, "f1002"))
	os.Remove(filepath.Join(big, "f1001"))
	os.Remove(filepath.Join(big, "f1000"))
	w = do(srv, "GET", "/api/count?path=big", "", nil, c)
	if strings.TrimSpace(w.Body.String()) != `{"files":1000,"capped":false}` {
		t.Errorf("exact: %s", w.Body.String())
	}
}

func TestCountErrors(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	assertStatusKind(t, do(srv, "GET", "/api/count?path=notes.txt", "", nil, c), 400, "not_regular")
	assertStatusKind(t, do(srv, "GET", "/api/count?path=nope", "", nil, c), 404, "not_found")
	assertStatusKind(t, do(srv, "GET", "/api/count?path=..", "", nil, c), 400, "outside_root")
	// unreadable subfolders are skipped
	if os.Getuid() != 0 {
		os.MkdirAll(filepath.Join(root, "p", "locked"), 0o755)
		os.WriteFile(filepath.Join(root, "p", "locked", "x"), nil, 0o600)
		os.WriteFile(filepath.Join(root, "p", "y"), nil, 0o600)
		os.Chmod(filepath.Join(root, "p", "locked"), 0)
		defer os.Chmod(filepath.Join(root, "p", "locked"), 0o755)
		w := do(srv, "GET", "/api/count?path=p", "", nil, c)
		if strings.TrimSpace(w.Body.String()) != `{"files":1,"capped":false}` {
			t.Errorf("locked: %d %s", w.Code, w.Body.String())
		}
	}
}

// --- order of checks (design decision 8) ---

func TestFsopsCheckOrder(t *testing.T) {
	srv, root, c, _ := newFsServer(t)
	// session before body shape
	assertStatusKind(t, post(srv, nil, "/api/create", "garbage"), 401, "unauthorized")
	// body shape before path syntax
	assertStatusKind(t, post(srv, c, "/api/create", `{"path":"../x","type":"bogus"}`), 400, "bad_request")
	// path syntax before .git
	assertStatusKind(t, post(srv, c, "/api/create", `{"path":"../.git/x","type":"file"}`), 400, "outside_root")
	// root-as-entry before .git/name rules
	assertStatusKind(t, post(srv, c, "/api/rename", `{"path":"","name":".git"}`), 403, "forbidden_path")
	// .git on the request path before name rules
	assertStatusKind(t, post(srv, c, "/api/rename", `{"path":".git/x","name":"a/b"}`), 403, "forbidden_path")
	// name rules before parent resolution
	assertStatusKind(t, post(srv, c, "/api/rename", `{"path":"nodir/x","name":"a/b"}`), 400, "invalid_name")
	// parent resolution before the delete confirmation
	assertStatusKind(t, post(srv, c, "/api/delete", `{"path":"nodir/x","confirm":"zzz"}`), 404, "not_found")
	// confirmation before existence
	assertStatusKind(t, post(srv, c, "/api/delete", `{"path":"missing","confirm":"zzz"}`), 400, "bad_request")
	// existence last
	assertStatusKind(t, post(srv, c, "/api/delete", `{"path":"missing","confirm":"missing"}`), 404, "not_found")
	_ = root
}

// --- one change at a time ---

func TestSavesAndChangesShareOneLock(t *testing.T) {
	// Mixed concurrent saves, renames and creates must not error out or panic.
	srv, root, c, _ := newFsServer(t)
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			post(srv, c, "/api/create", jsonBody("path", fmt.Sprintf("n%d.txt", i), "type", "file"))
			put(srv, "notes.txt", "x", "*", c)
			post(srv, c, "/api/rename", jsonBody("path", fmt.Sprintf("n%d.txt", i), "name", fmt.Sprintf("m%d.txt", i)))
		}()
	}
	wg.Wait()
	for i := 0; i < 8; i++ {
		if !exists(filepath.Join(root, fmt.Sprintf("m%d.txt", i))) {
			t.Errorf("m%d.txt missing", i)
		}
	}
	assertNoTempFiles(t, root)
}
