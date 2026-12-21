package server

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"strings"
	"time"

	gitpkg "github.com/anantadwi13/explorer/internal/server/git"
	"github.com/anantadwi13/explorer/internal/server/mime"
)

// setRawSecurityHeaders hardens every /raw/ response, errors included: the
// sandbox policy strips scripts and the session from anything a browser
// renders, and nosniff stops it from guessing a more dangerous type.
func setRawSecurityHeaders(w http.ResponseWriter) {
	w.Header().Set("Content-Security-Policy", "sandbox")
	w.Header().Set("X-Content-Type-Options", "nosniff")
}

// attachmentTypes are the MIME types a browser could run scripts from; they
// are always sent as downloads.
var attachmentTypes = map[string]bool{
	"text/html":             true,
	"application/xhtml+xml": true,
	"image/svg+xml":         true,
	"text/xml":              true,
	"application/xml":       true,
}

func baseMIME(ct string) string {
	if i := strings.IndexByte(ct, ';'); i >= 0 {
		ct = ct[:i]
	}
	return strings.ToLower(strings.TrimSpace(ct))
}

// encodeFilename percent-encodes name as an RFC 5987 ext-value.
func encodeFilename(name string) string {
	const attrChars = "!#$&+-.^_`|~"
	var b strings.Builder
	for i := 0; i < len(name); i++ {
		c := name[i]
		if c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || strings.IndexByte(attrChars, c) >= 0 {
			b.WriteByte(c)
		} else {
			fmt.Fprintf(&b, "%%%02X", c)
		}
	}
	return b.String()
}

// etagFor is the validator /raw/ sends for a working-tree file; a save's
// If-Match is compared against the same string.
func etagFor(info os.FileInfo) string {
	return fmt.Sprintf(`"%x-%x"`, info.ModTime().UnixNano(), info.Size())
}

func (s *Server) handleRaw(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet, http.MethodHead:
	case http.MethodPut:
		s.handlePut(w, r)
		return
	default:
		w.Header().Set("Allow", "GET, HEAD, PUT")
		writeError(w, errKindBadRequest, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// Strip the /raw/ prefix; the rest is the percent-decoded path (net/http decodes for us).
	urlPath := r.URL.Path
	reqPath := strings.TrimPrefix(urlPath, "/raw/")
	reqPath = strings.TrimPrefix(reqPath, "/")
	ref := r.URL.Query().Get("ref")

	if ref != "" {
		s.handleRawAtRef(w, r, reqPath, ref)
		return
	}

	if isReservedRel(reqPath) {
		errReservedPath().write(w)
		return
	}
	res, err := s.resolver.Resolve(reqPath)
	if err != nil {
		writeResolveError(w, err)
		return
	}
	if s.isReservedAbs(res.AbsPath) {
		errReservedPath().write(w)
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
	etag := etagFor(info)
	serveRaw(w, r, path.Base(reqPath), mime.Detect(res.AbsPath), etag, info.ModTime(), f)
}

// serveRaw streams content with byte-range support, so that downloads can be
// paused and resumed. The ETag lets a resume detect that the bytes changed, in
// which case the whole file is sent again instead of a mismatched tail.
func serveRaw(w http.ResponseWriter, r *http.Request, name, mimeType, etag string, modTime time.Time, content io.ReadSeeker) {
	w.Header().Set("Content-Type", mimeType)
	if attachmentTypes[baseMIME(mimeType)] {
		w.Header().Set("Content-Disposition", "attachment; filename*=UTF-8''"+encodeFilename(name))
	}
	w.Header().Set("ETag", etag)
	// Without this, Last-Modified lets browsers reuse a stale copy unasked.
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeContent(w, r, "", modTime, content)
}

// handleRawAtRef serves /raw/<path>?ref=<r> using git-tree containment. See
// the path-resolver capability's two-mode containment requirement for the
// security model: ref-scoped requests bypass the filesystem resolver and rely
// on the structural bounding of the git tree lookup.
func (s *Server) handleRawAtRef(w http.ResponseWriter, r *http.Request, reqPath, ref string) {
	if !gitpkg.ValidRefWithCaret(ref) {
		writeError(w, errKindUnknownRef, "unknown ref", http.StatusNotFound)
		return
	}
	repo, err := gitpkg.Open(s.root)
	if err != nil {
		writeError(w, errKindUnknownRef, "unknown ref", http.StatusNotFound)
		return
	}
	content, mimeType, _, _, err := repo.BlobAt(ref, reqPath)
	if err != nil {
		writeRefBlobError(w, err)
		return
	}
	// A branch name can move between requests, so the ETag follows the bytes.
	// There is no modification time to report for a blob.
	etag := fmt.Sprintf(`"%x"`, sha256.Sum256(content))
	serveRaw(w, r, path.Base(reqPath), mimeType, etag, time.Time{}, bytes.NewReader(content))
}
