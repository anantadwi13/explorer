package server

import (
	"net/http"
	"path"
	"path/filepath"
	"strings"
)

// reservedName is the folder at the served root that holds explorer's own
// data (unfinished uploads). It is reserved in every mode, with or without
// --write: nothing can read, list, change or create it through the API.
const reservedName = ".explorer"

// isReservedRel reports whether a slash-separated request path has the
// reserved name as its first segment (compared case-insensitively, like
// `.git`, because some file systems ignore case). The path is cleaned first,
// so `docs/../.explorer` counts; a path that leaves the root does not, and
// is left to the resolver to refuse.
func isReservedRel(p string) bool {
	p = strings.TrimLeft(filepath.ToSlash(p), "/")
	p = path.Clean(p)
	if p == "." {
		return false
	}
	first, _, _ := strings.Cut(p, "/")
	return strings.EqualFold(first, reservedName)
}

// isReservedAbs reports whether a resolved real path is the reserved folder
// or inside it.
func (s *Server) isReservedAbs(abs string) bool {
	rel, err := filepath.Rel(s.root, abs)
	if err != nil {
		return false
	}
	return isReservedRel(rel)
}

func errReservedPath() *saveError {
	return fsErr(errKindForbiddenPath, "the .explorer folder is reserved for explorer", http.StatusForbidden)
}
