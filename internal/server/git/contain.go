package git

import (
	"path"
	"path/filepath"

	"github.com/anantadwi13/explorer/internal/server/resolver"
)

// checkParent returns an outside_root error when a folder on the way to rel is
// a symlink leaving the repo. rel itself is not resolved: a link there is read
// as a link, never followed.
func (r *Repo) checkParent(rel string) error {
	parent := path.Dir(rel)
	if parent == "." {
		return nil
	}
	root, err := filepath.EvalSymlinks(r.root)
	if err != nil {
		return err
	}
	// Other resolve errors mean there is nothing to read, which the caller
	// already treats as an absent file.
	if _, err := resolver.New(root).Resolve(parent); resolver.IsResolveError(err, resolver.ErrOutsideRoot) {
		return err
	}
	return nil
}
