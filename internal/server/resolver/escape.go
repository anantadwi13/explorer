package resolver

import (
	"os"
	"path/filepath"
	"strings"
)

// maxLinks bounds the links followed, so a symlink loop ends.
const maxLinks = 40

// leavesRoot reports whether joined, a path lexically under root, leads through
// a symlink out of it. Unlike EvalSymlinks it answers for missing targets, so
// an outward link does not reveal what exists outside. Nothing outside root is
// touched.
func leavesRoot(root, joined string) bool {
	rel, err := filepath.Rel(root, joined)
	if err != nil {
		return false
	}
	split := func(p string) []string { return strings.Split(p, string(filepath.Separator)) }
	cur, parts, links := root, split(rel), 0
	for len(parts) > 0 {
		part := parts[0]
		parts = parts[1:]
		switch part {
		case "", ".":
			continue
		case "..":
			cur = filepath.Dir(cur)
		default:
			next := filepath.Join(cur, part)
			info, err := os.Lstat(next)
			if err != nil {
				return false
			}
			if info.Mode()&os.ModeSymlink == 0 {
				cur = next
				break
			}
			target, err := os.Readlink(next)
			if links++; err != nil || links > maxLinks {
				return false
			}
			if !filepath.IsAbs(target) {
				parts = append(split(target), parts...)
				continue
			}
			target = filepath.Clean(target)
			if !isContained(root, target) {
				return true
			}
			rest, err := filepath.Rel(root, target)
			if err != nil {
				return false
			}
			cur, parts = root, append(split(rest), parts...)
			continue
		}
		if !isContained(root, cur) {
			return true
		}
	}
	return false
}
