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
