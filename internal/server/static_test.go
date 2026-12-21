package server_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/anantadwi13/explorer/internal/server"
)

// A file named index.html must be viewable: its SPA route must not be
// redirected to the folder.
func TestSPARouteEndingInIndexHTMLIsNotRedirected(t *testing.T) {
	srv := server.New(t.TempDir())
	for _, url := range []string{
		"/view/index.html",
		"/view/site/index.html?view=code",
		"/view/site/notes.md",
	} {
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, url, nil))
		if rec.Code != http.StatusOK {
			t.Errorf("%s: status %d, Location %q", url, rec.Code, rec.Header().Get("Location"))
		}
	}
}

// The SPA shell is read-only: other methods are 405, never index.html.
func TestStaticRefusesOtherMethods(t *testing.T) {
	srv := server.New(t.TempDir())
	for _, method := range []string{http.MethodPost, http.MethodPut, http.MethodDelete, http.MethodPatch, http.MethodOptions} {
		for _, url := range []string{"/", "/view/a.md", "/favicon.svg"} {
			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, httptest.NewRequest(method, url, nil))
			if rec.Code != http.StatusMethodNotAllowed || rec.Header().Get("Allow") != "GET, HEAD" {
				t.Errorf("%s %s: status %d Allow %q", method, url, rec.Code, rec.Header().Get("Allow"))
			}
		}
	}
	for _, method := range []string{http.MethodGet, http.MethodHead} {
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, httptest.NewRequest(method, "/view/a.md", nil))
		if rec.Code != http.StatusOK {
			t.Errorf("%s: status %d", method, rec.Code)
		}
	}
}

// A save aimed out of /raw/ never answers 200: with the dots still in the
// path the raw handler refuses it, and once a client has collapsed them
// (curl does) the request is a plain PUT on a static route, which is 405.
func TestPutWithDotDotOutOfRaw(t *testing.T) {
	srv, _, c := newWriteServer(t)
	hdr := map[string]string{"If-Match": "*"}
	w := do(srv, http.MethodPut, "/raw/%2e%2e/outside.md", "pwn", hdr, c)
	assertStatusKind(t, w, http.StatusBadRequest, "outside_root")
	w = do(srv, http.MethodPut, "/outside.md", "pwn", hdr, c)
	assertStatusKind(t, w, http.StatusMethodNotAllowed, "bad_request")
}
