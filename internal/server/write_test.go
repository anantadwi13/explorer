package server_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/anantadwi13/explorer/internal/server"
)

func newWriteServer(t *testing.T) (*server.Server, string, *http.Cookie) {
	t.Helper()
	root := makeTestRoot(t)
	srv := server.New(root, server.WithPassword(testPassword), server.WithFailDelay(0), server.WithWrite())
	return srv, root, login(t, srv, testPassword)
}

func etagOf(t *testing.T, srv http.Handler, c *http.Cookie, p string) string {
	t.Helper()
	w := do(srv, http.MethodGet, "/raw/"+p, "", nil, c)
	if w.Code != 200 {
		t.Fatalf("GET %s: %d", p, w.Code)
	}
	e := w.Header().Get("ETag")
	if e == "" {
		t.Fatal("no ETag")
	}
	return e
}

func put(srv http.Handler, p, body, ifMatch string, c *http.Cookie, extra ...string) *httptest.ResponseRecorder {
	h := map[string]string{}
	if ifMatch != "" {
		h["If-Match"] = ifMatch
	}
	for i := 0; i+1 < len(extra); i += 2 {
		h[extra[i]] = extra[i+1]
	}
	if c == nil {
		return do(srv, http.MethodPut, "/raw/"+p, body, h)
	}
	return do(srv, http.MethodPut, "/raw/"+p, body, h, c)
}

func readFile(t *testing.T, p string) string {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func assertStatusKind(t *testing.T, w *httptest.ResponseRecorder, status int, kind string) {
	t.Helper()
	if w.Code != status {
		t.Fatalf("status = %d, want %d (%s)", w.Code, status, w.Body.String())
	}
	assertErrorKind(t, w.Body.String(), kind)
}

func assertNoTempFiles(t *testing.T, root string) {
	t.Helper()
	filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err == nil && strings.HasSuffix(d.Name(), ".tmp") && strings.Contains(d.Name(), ".explorer-") {
			t.Errorf("temporary file left behind: %s", p)
		}
		return nil
	})
}

// --- write-mode: opt-in and capabilities ---

func TestSaveRefusedWithoutWrite(t *testing.T) {
	srv, root := newTestServer(t)
	w := put(srv, "readme.md", "changed", "*", nil)
	assertStatusKind(t, w, 403, "read_only")
	if got := readFile(t, filepath.Join(root, "readme.md")); got != "# Hello\nworld" {
		t.Errorf("file changed: %q", got)
	}
	// Refused before any other check of the request: even a missing file or
	// a bad path answers read_only.
	assertStatusKind(t, put(srv, "nope.md", "x", "", nil), 403, "read_only")
	assertStatusKind(t, put(srv, "../x", "x", "", nil), 403, "read_only")
}

func TestSaveRefusedWithoutWriteKeepsRawHeaders(t *testing.T) {
	srv, _ := newTestServer(t)
	w := put(srv, "readme.md", "changed", "*", nil)
	if w.Header().Get("Content-Security-Policy") != "sandbox" || w.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("raw security headers missing: %v", w.Header())
	}
}

func TestSaveNeedsSessionInWriteMode(t *testing.T) {
	srv, root, _ := newWriteServer(t)
	w := put(srv, "readme.md", "changed", "*", nil)
	assertStatusKind(t, w, 401, "unauthorized")
	if got := readFile(t, filepath.Join(root, "readme.md")); got != "# Hello\nworld" {
		t.Errorf("file changed: %q", got)
	}
}

func TestCapabilitiesReadOnly(t *testing.T) {
	srv, _ := newTestServer(t)
	w := do(srv, http.MethodGet, "/api/capabilities", "", nil)
	if w.Code != 200 {
		t.Fatalf("status %d", w.Code)
	}
	var got map[string]bool
	json.Unmarshal(w.Body.Bytes(), &got)
	if v, ok := got["write"]; !ok || v {
		t.Errorf("body = %s, want write:false", w.Body.String())
	}
}

func TestCapabilitiesWrite(t *testing.T) {
	srv, _, c := newWriteServer(t)
	w := do(srv, http.MethodGet, "/api/capabilities", "", nil, c)
	if w.Code != 200 {
		t.Fatalf("status %d", w.Code)
	}
	var got map[string]bool
	json.Unmarshal(w.Body.Bytes(), &got)
	if !got["write"] {
		t.Errorf("body = %s, want write:true", w.Body.String())
	}
}

func TestCapabilitiesGatedByLogin(t *testing.T) {
	srv, _, _ := newWriteServer(t)
	assertStatusKind(t, do(srv, http.MethodGet, "/api/capabilities", "", nil), 401, "unauthorized")
}

// --- saving ---

func TestSaveSuccess(t *testing.T) {
	srv, root, c := newWriteServer(t)
	p := filepath.Join(root, "readme.md")
	if err := os.Chmod(p, 0o640); err != nil {
		t.Fatal(err)
	}
	old := etagOf(t, srv, c, "readme.md")
	body := "# New\n\nüñí — ✓\n"
	w := put(srv, "readme.md", body, old, c)
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	newTag := w.Header().Get("ETag")
	if newTag == "" || newTag == old {
		t.Errorf("ETag = %q (old %q)", newTag, old)
	}
	var meta struct {
		Size  int64  `json:"size"`
		Mtime string `json:"mtime"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &meta); err != nil || meta.Size != int64(len(body)) || meta.Mtime == "" {
		t.Errorf("body = %s (%v)", w.Body.String(), err)
	}
	if got := do(srv, http.MethodGet, "/raw/readme.md", "", nil, c); got.Body.String() != body {
		t.Errorf("GET returns %q", got.Body.String())
	}
	if etagOf(t, srv, c, "readme.md") != newTag {
		t.Errorf("PUT ETag differs from the ETag GET sends")
	}
	fi, _ := os.Stat(p)
	if fi.Mode().Perm() != 0o640 {
		t.Errorf("permission bits = %v, want 0640", fi.Mode().Perm())
	}
	assertNoTempFiles(t, root)
	if w.Header().Get("Content-Security-Policy") != "sandbox" {
		t.Errorf("raw headers missing on PUT response")
	}
}

func TestSaveSubdirectoryAndEmptyBody(t *testing.T) {
	srv, root, c := newWriteServer(t)
	w := put(srv, "docs/api.md", "", etagOf(t, srv, c, "docs/api.md"), c)
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	if got := readFile(t, filepath.Join(root, "docs", "api.md")); got != "" {
		t.Errorf("content %q", got)
	}
}

func TestSaveConflict(t *testing.T) {
	srv, root, c := newWriteServer(t)
	old := etagOf(t, srv, c, "readme.md")
	if w := put(srv, "readme.md", "first", old, c); w.Code != 200 {
		t.Fatalf("first save: %d", w.Code)
	}
	w := put(srv, "readme.md", "second", old, c)
	assertStatusKind(t, w, 412, "conflict")
	if got := readFile(t, filepath.Join(root, "readme.md")); got != "first" {
		t.Errorf("content %q", got)
	}
}

func TestSaveConflictAfterExternalChange(t *testing.T) {
	srv, root, c := newWriteServer(t)
	old := etagOf(t, srv, c, "notes.txt")
	if err := os.WriteFile(filepath.Join(root, "notes.txt"), []byte("changed elsewhere!"), 0o600); err != nil {
		t.Fatal(err)
	}
	assertStatusKind(t, put(srv, "notes.txt", "mine", old, c), 412, "conflict")
	if got := readFile(t, filepath.Join(root, "notes.txt")); got != "changed elsewhere!" {
		t.Errorf("content %q", got)
	}
}

func TestSaveForcedOverwrite(t *testing.T) {
	srv, root, c := newWriteServer(t)
	if w := put(srv, "readme.md", "forced", "*", c); w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	if got := readFile(t, filepath.Join(root, "readme.md")); got != "forced" {
		t.Errorf("content %q", got)
	}
}

func TestSaveMissingIfMatch(t *testing.T) {
	srv, root, c := newWriteServer(t)
	assertStatusKind(t, put(srv, "readme.md", "x", "", c), 400, "bad_request")
	if got := readFile(t, filepath.Join(root, "readme.md")); got != "# Hello\nworld" {
		t.Errorf("content %q", got)
	}
}

func TestSaveInsideGit(t *testing.T) {
	srv, root, c := newWriteServer(t)
	os.MkdirAll(filepath.Join(root, ".git", "hooks"), 0o755)
	os.WriteFile(filepath.Join(root, ".git", "config"), []byte("[core]"), 0o600)
	os.WriteFile(filepath.Join(root, ".git", "hooks", "pre-commit"), []byte("#!/bin/sh"), 0o700)
	for _, p := range []string{".git/config", ".GIT/hooks/pre-commit", ".Git/config", ".git/not-there"} {
		assertStatusKind(t, put(srv, p, "evil", "*", c), 403, "forbidden_path")
	}
	if got := readFile(t, filepath.Join(root, ".git", "config")); got != "[core]" {
		t.Errorf(".git/config changed: %q", got)
	}
	if got := readFile(t, filepath.Join(root, ".git", "hooks", "pre-commit")); got != "#!/bin/sh" {
		t.Errorf("hook changed: %q", got)
	}
}

func TestSaveNestedGitDir(t *testing.T) {
	srv, root, c := newWriteServer(t)
	os.MkdirAll(filepath.Join(root, "sub", ".git"), 0o755)
	os.WriteFile(filepath.Join(root, "sub", ".git", "HEAD"), []byte("ref"), 0o600)
	assertStatusKind(t, put(srv, "sub/.git/HEAD", "x", "*", c), 403, "forbidden_path")
}

func TestSaveSymlinkIntoGit(t *testing.T) {
	srv, root, c := newWriteServer(t)
	os.MkdirAll(filepath.Join(root, ".git"), 0o755)
	os.WriteFile(filepath.Join(root, ".git", "config"), []byte("[core]"), 0o600)
	os.Symlink(filepath.Join(root, ".git", "config"), filepath.Join(root, "link.txt"))
	os.Symlink(".git", filepath.Join(root, "gitdir"))
	assertStatusKind(t, put(srv, "link.txt", "evil", "*", c), 403, "forbidden_path")
	assertStatusKind(t, put(srv, "gitdir/config", "evil", "*", c), 403, "forbidden_path")
	if got := readFile(t, filepath.Join(root, ".git", "config")); got != "[core]" {
		t.Errorf(".git/config changed: %q", got)
	}
}

func TestSaveSymlinkToOrdinaryFile(t *testing.T) {
	srv, root, c := newWriteServer(t)
	os.WriteFile(filepath.Join(root, "docs", "real.md"), []byte("old"), 0o600)
	os.Symlink("docs/real.md", filepath.Join(root, "link.md"))
	w := put(srv, "link.md", "via link", etagOf(t, srv, c, "link.md"), c)
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	if got := readFile(t, filepath.Join(root, "docs", "real.md")); got != "via link" {
		t.Errorf("target content %q", got)
	}
	fi, err := os.Lstat(filepath.Join(root, "link.md"))
	if err != nil || fi.Mode()&os.ModeSymlink == 0 {
		t.Errorf("link.md must still be a symlink (%v)", err)
	}
	assertNoTempFiles(t, root)
}

func TestSaveSymlinkOutsideRoot(t *testing.T) {
	srv, _, c := newWriteServer(t)
	assertStatusKind(t, put(srv, "link_out.txt", "x", "*", c), 400, "outside_root")
}

func TestSaveNotTextFile(t *testing.T) {
	srv, root, c := newWriteServer(t)
	assertStatusKind(t, put(srv, "logo.png", "x", "*", c), 400, "bad_request")
	assertStatusKind(t, put(srv, "release.zip", "x", "*", c), 400, "bad_request")
	if got, _ := os.ReadFile(filepath.Join(root, "logo.png")); len(got) != 10 {
		t.Errorf("png changed")
	}
}

func TestSaveDirectoryIsNotRegular(t *testing.T) {
	srv, _, c := newWriteServer(t)
	assertStatusKind(t, put(srv, "docs", "x", "*", c), 400, "not_regular")
	assertStatusKind(t, put(srv, "", "x", "*", c), 400, "not_regular")
}

func TestSaveBodyTooLarge(t *testing.T) {
	srv, root, c := newWriteServer(t)
	big := strings.Repeat("a", 5*1024*1024+1)
	assertStatusKind(t, put(srv, "readme.md", big, "*", c), 413, "too_large")
	if got := readFile(t, filepath.Join(root, "readme.md")); got != "# Hello\nworld" {
		t.Errorf("content changed")
	}
	assertNoTempFiles(t, root)
	// Exactly 5 MB is fine.
	exact := strings.Repeat("a", 5*1024*1024)
	if w := put(srv, "readme.md", exact, "*", c); w.Code != 200 {
		t.Errorf("5 MB save: %d %s", w.Code, w.Body.String())
	}
}

func TestSaveBodyTooLargeWithoutContentLength(t *testing.T) {
	srv, root, c := newWriteServer(t)
	req := httptest.NewRequest(http.MethodPut, "/raw/readme.md", strings.NewReader(strings.Repeat("a", 5*1024*1024+5)))
	req.ContentLength = -1
	req.Header.Set("If-Match", "*")
	req.AddCookie(c)
	w := httptest.NewRecorder()
	srv.ServeHTTP(w, req)
	assertStatusKind(t, w, 413, "too_large")
	assertNoTempFiles(t, root)
}

func TestSaveBodyNotUTF8(t *testing.T) {
	srv, root, c := newWriteServer(t)
	assertStatusKind(t, put(srv, "readme.md", "\xff\xfe\x00", "*", c), 400, "not_utf8")
	if got := readFile(t, filepath.Join(root, "readme.md")); got != "# Hello\nworld" {
		t.Errorf("content changed")
	}
	assertNoTempFiles(t, root)
}

func TestSaveMissingFile(t *testing.T) {
	srv, root, c := newWriteServer(t)
	assertStatusKind(t, put(srv, "does-not-exist.md", "x", "*", c), 404, "not_found")
	if _, err := os.Stat(filepath.Join(root, "does-not-exist.md")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("file was created (%v)", err)
	}
}

func TestSaveCrossOrigin(t *testing.T) {
	srv, root, c := newWriteServer(t)
	w := put(srv, "readme.md", "x", "*", c, "Origin", "http://evil.example", "Host", "explorer.local:8080")
	assertStatusKind(t, w, 403, "forbidden_origin")
	if got := readFile(t, filepath.Join(root, "readme.md")); got != "# Hello\nworld" {
		t.Errorf("content changed")
	}
	// A same-origin save passes.
	w = put(srv, "readme.md", "ok", "*", c, "Origin", "http://explorer.local:8080", "Host", "explorer.local:8080")
	if w.Code != 200 {
		t.Errorf("same-origin save: %d %s", w.Code, w.Body.String())
	}
}

func TestSaveRefRefused(t *testing.T) {
	srv, root, c := newWriteServer(t)
	w := do(srv, http.MethodPut, "/raw/readme.md?ref=main", "x", map[string]string{"If-Match": "*"}, c)
	assertStatusKind(t, w, 400, "bad_request")
	if got := readFile(t, filepath.Join(root, "readme.md")); got != "# Hello\nworld" {
		t.Errorf("content changed")
	}
}

// The order of checks: each case fails one check and also fails every later one.
func TestSaveCheckOrder(t *testing.T) {
	srv, root, c := newWriteServer(t)
	os.MkdirAll(filepath.Join(root, ".git"), 0o755)
	os.WriteFile(filepath.Join(root, ".git", "config"), []byte("x"), 0o600)
	huge := strings.Repeat("\xff", 5*1024*1024+1)

	// path (404) before .git, except that a missing path under .git is still refused
	assertStatusKind(t, put(srv, "missing.md", huge, "", c), 404, "not_found")
	assertStatusKind(t, put(srv, ".git/missing", huge, "", c), 403, "forbidden_path")
	// .git before kind / If-Match / body checks
	assertStatusKind(t, put(srv, ".git/config", huge, "", c), 403, "forbidden_path")
	// kind before If-Match
	assertStatusKind(t, put(srv, "logo.png", huge, "", c), 400, "bad_request")
	// If-Match missing before conflict/body
	r := put(srv, "readme.md", huge, "", c)
	assertStatusKind(t, r, 400, "bad_request")
	if !strings.Contains(r.Body.String(), "If-Match") {
		t.Errorf("expected the If-Match message: %s", r.Body.String())
	}
	// conflict before too_large
	assertStatusKind(t, put(srv, "readme.md", huge, `"stale"`, c), 412, "conflict")
	// too_large before not_utf8
	assertStatusKind(t, put(srv, "readme.md", huge, "*", c), 413, "too_large")
	// not_utf8 last
	assertStatusKind(t, put(srv, "readme.md", "\xff", "*", c), 400, "not_utf8")
}

func TestSaveFailureRemovesTempFile(t *testing.T) {
	srv, root, c := newWriteServer(t)
	restore := server.SetRename(func(oldpath, newpath string) error { return errors.New("boom") })
	defer restore()
	w := put(srv, "readme.md", "new", "*", c)
	assertStatusKind(t, w, 500, "internal_error")
	if got := readFile(t, filepath.Join(root, "readme.md")); got != "# Hello\nworld" {
		t.Errorf("content changed: %q", got)
	}
	assertNoTempFiles(t, root)
	entries, _ := os.ReadDir(root)
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".readme.md") {
			t.Errorf("leftover %s", e.Name())
		}
	}
}

func TestSaveUnwritableDirectory(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root ignores directory permissions")
	}
	srv, root, c := newWriteServer(t)
	dir := filepath.Join(root, "ro")
	os.Mkdir(dir, 0o755)
	os.WriteFile(filepath.Join(dir, "a.md"), []byte("a"), 0o600)
	os.Chmod(dir, 0o555)
	defer os.Chmod(dir, 0o755)
	assertStatusKind(t, put(srv, "ro/a.md", "b", "*", c), 403, "permission_denied")
	if got := readFile(t, filepath.Join(dir, "a.md")); got != "a" {
		t.Errorf("content changed")
	}
}

func TestSaveSerialised(t *testing.T) {
	srv, root, c := newWriteServer(t)
	done := make(chan *httptest.ResponseRecorder, 8)
	for i := 0; i < 8; i++ {
		go func() { done <- put(srv, "notes.txt", strings.Repeat("z", 1000), "*", c) }()
	}
	for i := 0; i < 8; i++ {
		if w := <-done; w.Code != 200 {
			t.Errorf("concurrent save: %d %s", w.Code, w.Body.String())
		}
	}
	assertNoTempFiles(t, root)
}

// --- other methods on /raw/ ---

func TestRawUnsupportedMethod(t *testing.T) {
	srv, root, c := newWriteServer(t)
	for _, m := range []string{http.MethodDelete, http.MethodPost, http.MethodPatch, http.MethodOptions} {
		w := do(srv, m, "/raw/readme.md", "", nil, c)
		assertStatusKind(t, w, 405, "bad_request")
		if w.Header().Get("Content-Security-Policy") != "sandbox" || w.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Errorf("%s: raw security headers missing", m)
		}
	}
	if _, err := os.Stat(filepath.Join(root, "readme.md")); err != nil {
		t.Errorf("file removed: %v", err)
	}
	// Also on a server without write mode.
	srv2, _ := newTestServer(t)
	assertStatusKind(t, do(srv2, http.MethodDelete, "/raw/readme.md", "", nil), 405, "bad_request")
}

func TestRawHeadStillWorks(t *testing.T) {
	srv, _, c := newWriteServer(t)
	w := do(srv, http.MethodHead, "/raw/readme.md", "", nil, c)
	if w.Code != 200 || w.Header().Get("ETag") == "" {
		t.Errorf("HEAD: %d %v", w.Code, w.Header())
	}
}

func TestPutEtagMatchesHeadAfterSave(t *testing.T) {
	srv, _, c := newWriteServer(t)
	w := put(srv, "notes.txt", "abc", "*", c)
	if w.Code != 200 {
		t.Fatal(w.Code)
	}
	h := do(srv, http.MethodHead, "/raw/notes.txt", "", nil, c)
	if h.Header().Get("ETag") != w.Header().Get("ETag") {
		t.Errorf("ETag mismatch: %q vs %q", h.Header().Get("ETag"), w.Header().Get("ETag"))
	}
}

func TestWriteModeRequiresPassword(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("New with write mode and no password did not panic")
		}
	}()
	server.New(t.TempDir(), server.WithWrite())
}
