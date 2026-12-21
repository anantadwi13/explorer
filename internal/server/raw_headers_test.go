package server_test

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/anantadwi13/explorer/internal/server"
)

func assertRawHardening(t *testing.T, h http.Header) {
	t.Helper()
	if got := h.Get("Content-Security-Policy"); got != "sandbox" {
		t.Errorf("CSP = %q", got)
	}
	if got := h.Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("nosniff = %q", got)
	}
}

func TestRawScriptCapableTypesAreAttachments(t *testing.T) {
	root := makeTestRoot(t)
	files := map[string]string{
		"site.html":   "text/html",
		"page.xhtml":  "application/xhtml+xml",
		"logo.svg":    "image/svg+xml",
		"data.xml":    "xml",
		"página.html": "text/html",
	}
	for name := range files {
		os.WriteFile(filepath.Join(root, name), []byte("<p>x</p>"), 0600)
	}
	srv := server.New(root)
	for name, wantCT := range files {
		w := do(srv, http.MethodGet, "/raw/"+name, "", nil)
		if w.Code != 200 {
			t.Errorf("%s: %d", name, w.Code)
			continue
		}
		if ct := w.Header().Get("Content-Type"); !strings.Contains(ct, wantCT) {
			t.Logf("%s: content-type %q", name, ct)
		}
		cd := w.Header().Get("Content-Disposition")
		if !strings.HasPrefix(cd, "attachment; filename*=UTF-8''") {
			t.Errorf("%s: Content-Disposition = %q (content-type %q)", name, cd, w.Header().Get("Content-Type"))
		}
		assertRawHardening(t, w.Header())
	}
	w := do(srv, http.MethodGet, "/raw/site.html", "", nil)
	if got := w.Header().Get("Content-Disposition"); got != "attachment; filename*=UTF-8''site.html" {
		t.Errorf("site.html: %q", got)
	}
	if !strings.HasPrefix(w.Header().Get("Content-Type"), "text/html; charset=utf-8") {
		t.Errorf("content-type %q", w.Header().Get("Content-Type"))
	}
	w = do(srv, http.MethodGet, "/raw/p%C3%A1gina.html", "", nil)
	if got := w.Header().Get("Content-Disposition"); got != "attachment; filename*=UTF-8''p%C3%A1gina.html" {
		t.Errorf("non-ASCII: %q", got)
	}
}

func TestRawApplicationXMLIsAttachment(t *testing.T) {
	// Directly exercise the application/xml branch via a file whose extension
	// maps to it, if any; otherwise text/xml covers the same code path.
	root := makeTestRoot(t)
	os.WriteFile(filepath.Join(root, "feed.xml"), []byte("<a/>"), 0600)
	w := do(server.New(root), http.MethodGet, "/raw/feed.xml", "", nil)
	if !strings.HasPrefix(w.Header().Get("Content-Disposition"), "attachment;") {
		t.Errorf("xml not an attachment: %q (%q)", w.Header().Get("Content-Disposition"), w.Header().Get("Content-Type"))
	}
}

func TestRawImageAndTextHaveNoDisposition(t *testing.T) {
	srv, _ := newTestServer(t)
	for _, p := range []string{"/raw/logo.png", "/raw/readme.md", "/raw/main.go"} {
		w := do(srv, http.MethodGet, p, "", nil)
		if w.Header().Get("Content-Disposition") != "" {
			t.Errorf("%s: unexpected Content-Disposition", p)
		}
		assertRawHardening(t, w.Header())
	}
}

func TestRawErrorsCarryHardeningHeaders(t *testing.T) {
	srv, _ := newTestServer(t)
	for _, p := range []string{"/raw/missing.txt", "/raw/docs", "/raw/link_out.txt", "/raw/x?ref=nope"} {
		w := do(srv, http.MethodGet, p, "", nil)
		if w.Code < 400 {
			t.Errorf("%s: expected error, got %d", p, w.Code)
		}
		assertRawHardening(t, w.Header())
	}
}

func TestRawAtRefSVGAttachment(t *testing.T) {
	root, _ := makeRepoTestRoot(t)
	// Commit an svg and an html into the repo via git CLI.
	os.WriteFile(filepath.Join(root, "logo.svg"), []byte("<svg/>"), 0600)
	runGit(t, root, "add", "logo.svg")
	runGit(t, root, "commit", "-m", "svg")
	srv := server.New(root)
	w := do(srv, http.MethodGet, "/raw/logo.svg?ref="+headSHA(t, root), "", nil)
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	if got := w.Header().Get("Content-Disposition"); got != "attachment; filename*=UTF-8''logo.svg" {
		t.Errorf("Content-Disposition = %q", got)
	}
	assertRawHardening(t, w.Header())
}
