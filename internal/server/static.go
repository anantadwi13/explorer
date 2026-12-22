package server

import (
	"io/fs"
	"net/http"
	"strings"

	"github.com/anantadwi13/explorer/internal/server/ui"
)

// spaCSP is the Content-Security-Policy of the SPA shell and its files. It is
// a second line of defence for a renderer that parses served files inside the
// app: no inline or remote script and no eval. It is also sent with the PDF
// worker script, which is why WebAssembly compilation is allowed. Styles need
// 'unsafe-inline' (CodeMirror, React style attributes) and markdown may show
// remote images. /raw/ has its own, stricter policy.
const spaCSP = "default-src 'self'; " +
	"script-src 'self' 'wasm-unsafe-eval'; " +
	"style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data: blob: http: https:; " +
	"font-src 'self' data:; " +
	"worker-src 'self'; " +
	"connect-src 'self'; " +
	"object-src 'none'; " +
	"base-uri 'none'; " +
	"form-action 'self'"

func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Security-Policy", spaCSP)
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
