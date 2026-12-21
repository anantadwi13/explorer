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
	return isReservedSegment(first)
}

// isReservedSegment reports whether one path segment names the reserved
// folder on some file system explorer runs on.
func isReservedSegment(seg string) bool { return namesProtected(seg, reservedName, "explor~") }

// isGitSegment reports whether one path segment names `.git` on some file
// system explorer runs on.
func isGitSegment(seg string) bool { return namesProtected(seg, ".git", "git~") }

// namesProtected reports whether seg can open the protected entry name
// (".git", ".explorer") on some file system, not just when it is equal to it
// ignoring case. It follows the checks git itself makes on paths:
//   - HFS+ (macOS) ignores some invisible code points, so ".g\u200cit" is ".git";
//   - Windows drops trailing dots and spaces (".git.", ".git "), opens a
//     stream with "name:stream" (".git::$INDEX_ALLOCATION"), and accepts the
//     8.3 short name (shortPrefix plus digits, such as "GIT~1").
//
// The check is the same on every system, so a name refused on Windows is
// refused on Linux too.
func namesProtected(seg, name, shortPrefix string) bool {
	s := strings.Map(func(r rune) rune {
		if hfsIgnorable(r) {
			return -1
		}
		return r
	}, seg)
	if i := strings.IndexByte(s, ':'); i >= 0 {
		s = s[:i]
	}
	s = strings.TrimRight(s, ". ")
	if strings.EqualFold(s, name) {
		return true
	}
	if len(s) > len(shortPrefix) && strings.EqualFold(s[:len(shortPrefix)], shortPrefix) {
		return strings.Trim(s[len(shortPrefix):], "0123456789") == ""
	}
	return false
}

// hfsIgnorable reports the code points HFS+ leaves out when it compares
// names (the list git's utf8.c uses).
func hfsIgnorable(r rune) bool {
	switch {
	case r >= 0x200c && r <= 0x200f, // zero-width non-joiner .. right-to-left mark
		r >= 0x202a && r <= 0x202e, // directional embeddings and overrides
		r >= 0x206a && r <= 0x206f, // deprecated format characters
		r == 0xfeff:                // zero-width no-break space
		return true
	}
	return false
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
