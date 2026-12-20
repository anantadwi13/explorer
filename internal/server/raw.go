package server

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	gitpkg "github.com/anantadwi13/explorer/internal/server/git"
	"github.com/anantadwi13/explorer/internal/server/mime"
)

func (s *Server) handleRaw(w http.ResponseWriter, r *http.Request) {
	// Strip the /raw/ prefix; the rest is the percent-decoded path (net/http decodes for us).
	urlPath := r.URL.Path
	reqPath := strings.TrimPrefix(urlPath, "/raw/")
	reqPath = strings.TrimPrefix(reqPath, "/")
	ref := r.URL.Query().Get("ref")

	if ref != "" {
		s.handleRawAtRef(w, r, reqPath, ref)
		return
	}

	res, err := s.resolver.Resolve(reqPath)
	if err != nil {
		writeResolveError(w, err)
		return
	}
	if res.Info.IsDir() {
		writeError(w, "not_regular", "path is a directory", http.StatusBadRequest)
		return
	}

	f, err := os.Open(res.AbsPath)
	if err != nil {
		if os.IsPermission(err) {
			writeError(w, "permission_denied", "permission denied", http.StatusForbidden)
		} else {
			writeError(w, "internal_error", err.Error(), http.StatusInternalServerError)
		}
		return
	}
	defer f.Close()

	// Stat the open handle so the validators describe the bytes being sent.
	info, err := f.Stat()
	if err != nil {
		writeError(w, "internal_error", err.Error(), http.StatusInternalServerError)
		return
	}
	etag := fmt.Sprintf(`"%x-%x"`, info.ModTime().UnixNano(), info.Size())
	serveRaw(w, r, mime.Detect(res.AbsPath), etag, info.ModTime(), f)
}

// serveRaw streams content with byte-range support, so that downloads can be
// paused and resumed. The ETag lets a resume detect that the bytes changed, in
// which case the whole file is sent again instead of a mismatched tail.
func serveRaw(w http.ResponseWriter, r *http.Request, mimeType, etag string, modTime time.Time, content io.ReadSeeker) {
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("ETag", etag)
	// Without this, Last-Modified lets browsers reuse a stale copy unasked.
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeContent(w, r, "", modTime, content)
}

// handleRawAtRef serves /raw/<path>?ref=<r> using git-tree containment. See
// the path-resolver capability's two-mode containment requirement for the
// security model: ref-scoped requests bypass the filesystem resolver and rely
// on the structural bounding of the git tree lookup.
func (s *Server) handleRawAtRef(w http.ResponseWriter, r *http.Request, path, ref string) {
	if !gitpkg.ValidRefWithCaret(ref) {
		writeError(w, errKindUnknownRef, "unknown ref", http.StatusNotFound)
		return
	}
	repo, err := gitpkg.Open(s.root)
	if err != nil {
		writeError(w, errKindUnknownRef, "unknown ref", http.StatusNotFound)
		return
	}
	content, mimeType, _, _, err := repo.BlobAt(ref, path)
	if err != nil {
		writeRefBlobError(w, err)
		return
	}
	// A branch name can move between requests, so the ETag follows the bytes.
	// There is no modification time to report for a blob.
	etag := fmt.Sprintf(`"%x"`, sha256.Sum256(content))
	serveRaw(w, r, mimeType, etag, time.Time{}, bytes.NewReader(content))
}
