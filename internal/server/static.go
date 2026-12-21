package server

import (
	"io/fs"
	"net/http"
	"strings"

	"github.com/anantadwi13/explorer/internal/server/ui"
)

func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	// The SPA shell and its assets are only ever read. Without this, any
	// other method got index.html with 200, also for a request such as
	// PUT /raw/../x whose path is cleaned out of /raw/ by the mux.
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		writeError(w, errKindBadRequest, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	dist, err := fs.Sub(ui.FS, "dist")
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}

	path := strings.TrimPrefix(r.URL.Path, "/")

	// Serve the exact file if it exists; otherwise fall back to index.html for SPA routes.
	if path != "" {
		if _, err := dist.Open(path); err == nil {
			http.FileServerFS(dist).ServeHTTP(w, r)
			return
		}
	}

	// ServeFileFS redirects any URL ending in /index.html to its directory,
	// which would lose a SPA route such as /view/<dir>/index.html.
	fallback := r.Clone(r.Context())
	fallback.URL.Path = "/"
	http.ServeFileFS(w, fallback, dist, "index.html")
}
