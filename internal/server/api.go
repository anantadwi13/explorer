package server

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	gitpkg "github.com/anantadwi13/explorer/internal/server/git"
	"github.com/anantadwi13/explorer/internal/server/mime"
	"github.com/anantadwi13/explorer/internal/server/resolver"
)

// inlineSizeCap is the maximum file size (bytes) for inline markdown/text
// preview. Documentation-only on the Go side: the SPA enforces this in
// `INLINE_CAP` (web/src/api/client.ts) before fetching /raw/ for text. Both
// constants and the spec must move together.
const inlineSizeCap = 5 * 1024 * 1024

type treeEntry struct {
	Name  string     `json:"name"`
	Type  string     `json:"type"`
	Size  *int64     `json:"size,omitempty"`
	Mtime *time.Time `json:"mtime,omitempty"`
	Mime  *string    `json:"mime,omitempty"`
	Kind  *string    `json:"kind,omitempty"`
	// Symlink marks a followed link; Type and the rest describe its target.
	Symlink bool `json:"symlink,omitempty"`
}

type treeResponse struct {
	Entries []treeEntry `json:"entries"`
}

func (s *Server) handleTree(w http.ResponseWriter, r *http.Request) {
	reqPath := r.URL.Query().Get("path")
	reqPath = strings.TrimPrefix(reqPath, "/")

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
	if !res.Info.IsDir() {
		writeError(w, "not_regular", "path is not a directory", http.StatusBadRequest)
		return
	}
	atRoot := res.AbsPath == s.root

	entries, err := os.ReadDir(res.AbsPath)
	if err != nil {
		writeError(w, "internal_error", err.Error(), http.StatusInternalServerError)
		return
	}

	var dirs, files []treeEntry
	for _, e := range entries {
		name := e.Name()
		if atRoot && isReservedSegment(name) {
			continue
		}
		entryPath := filepath.Join(res.AbsPath, name)

		// Resolve symlinks for each entry.
		childRes, err := s.resolver.Resolve(filepath.Join(reqPath, name))
		if err != nil {
			// A link out of the root is listed by name only: anything else
			// would describe something outside. Other failures are dropped.
			if e.Type()&os.ModeSymlink != 0 && resolver.IsResolveError(err, resolver.ErrOutsideRoot) {
				files = append(files, treeEntry{Name: name, Type: "outside_link"})
			}
			continue
		}

		isLink := e.Type()&os.ModeSymlink != 0
		if childRes.Info.IsDir() {
			dirs = append(dirs, treeEntry{Name: name, Type: "dir", Symlink: isLink})
		} else {
			sz := childRes.Info.Size()
			mt := childRes.Info.ModTime()
			mimeType := mime.Detect(entryPath)
			entry := treeEntry{
				Name:    name,
				Type:    "file",
				Size:    &sz,
				Mtime:   &mt,
				Mime:    &mimeType,
				Symlink: isLink,
			}
			if k := fileKind(mimeType); k != "" {
				entry.Kind = &k
			}
			files = append(files, entry)
		}
	}

	caseInsensitive := func(a, b string) bool {
		return strings.ToLower(a) < strings.ToLower(b)
	}
	sort.Slice(dirs, func(i, j int) bool { return caseInsensitive(dirs[i].Name, dirs[j].Name) })
	sort.Slice(files, func(i, j int) bool { return caseInsensitive(files[i].Name, files[j].Name) })

	all := append(dirs, files...)
	if all == nil {
		all = []treeEntry{}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(treeResponse{Entries: all})
}

// metaResponse is the body for GET /api/meta — file metadata only,
// never content. The SPA fetches bytes via /raw/<path> and decodes
// + size-caps client-side.
type metaResponse struct {
	Size  int64     `json:"size"`
	Mtime time.Time `json:"mtime"`
	Mime  string    `json:"mime"`
	Kind  string    `json:"kind,omitempty"`
}

func (s *Server) handleMeta(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	reqPath := q.Get("path")
	reqPath = strings.TrimPrefix(reqPath, "/")
	ref := q.Get("ref")

	if ref != "" {
		s.handleMetaAtRef(w, reqPath, ref)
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

	mimeType := mime.Detect(res.AbsPath)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(metaResponse{
		Size:  res.Info.Size(),
		Mtime: res.Info.ModTime(),
		Mime:  mimeType,
		Kind:  fileKind(mimeType),
	})
}

// handleMetaAtRef serves /api/meta?path=<p>&ref=<r> using git-tree containment
// instead of the filesystem path-resolver. The mode is structurally bounded:
// the path either exists in the named commit's tree or it does not, with no
// `..` traversal surface (see the path-resolver capability's two-mode
// containment requirement).
func (s *Server) handleMetaAtRef(w http.ResponseWriter, path, ref string) {
	if !gitpkg.ValidRefWithCaret(ref) {
		writeError(w, errKindUnknownRef, "unknown ref", http.StatusNotFound)
		return
	}
	repo, err := gitpkg.Open(s.root)
	if err != nil {
		writeError(w, errKindUnknownRef, "unknown ref", http.StatusNotFound)
		return
	}
	content, mimeType, size, when, err := repo.BlobAt(ref, path)
	if err != nil {
		writeRefBlobError(w, err)
		return
	}
	_ = content // not returned by /api/meta
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(metaResponse{
		Size:  size,
		Mtime: when,
		Mime:  mimeType,
		Kind:  fileKind(mimeType),
	})
}

// writeRefBlobError maps git package errors from BlobAt to typed HTTP
// responses for the /raw/?ref= and /api/meta?ref= surfaces.
func writeRefBlobError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, gitpkg.ErrUnknownRef), errors.Is(err, gitpkg.ErrNotARepo):
		writeError(w, errKindUnknownRef, "unknown ref", http.StatusNotFound)
	case errors.Is(err, gitpkg.ErrNotFound):
		writeError(w, errKindNotFound, "not found", http.StatusNotFound)
	default:
		writeError(w, errKindInternal, err.Error(), http.StatusInternalServerError)
	}
}

// fileKind classifies a MIME type into one of: "markdown", "text", "image",
// "pdf", or "".
func fileKind(mimeType string) string {
	mt := strings.ToLower(mimeType)
	mt = strings.SplitN(mt, ";", 2)[0]
	mt = strings.TrimSpace(mt)

	if mt == "text/markdown" {
		return "markdown"
	}
	if strings.HasPrefix(mt, "text/") {
		return "text"
	}
	// Known text-like application types
	switch mt {
	case "application/json", "application/xml", "application/yaml":
		return "text"
	}
	if strings.HasPrefix(mt, "image/") {
		return "image"
	}
	if mt == "application/pdf" {
		return "pdf"
	}
	return ""
}
