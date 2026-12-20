package git

import (
	"os"
	"path/filepath"

	gogit "github.com/go-git/go-git/v5"
	"github.com/go-git/go-git/v5/plumbing"
	"github.com/go-git/go-git/v5/plumbing/filemode"
)

// worktreeStatus is go-git's Worktree.Status without its false "modified"
// entries for symlinks. go-billy rewrites an absolute link target relative to
// the repo root when reading it, so the hash never matches the committed one.
func (r *Repo) worktreeStatus() (gogit.Status, error) {
	wt, err := r.repo.Worktree()
	if err != nil {
		return nil, err
	}
	st, err := wt.Status()
	if err != nil {
		return nil, err
	}
	idx, err := r.repo.Storer.Index()
	if err != nil {
		return nil, err
	}
	for _, e := range idx.Entries {
		if e.Mode != filemode.Symlink {
			continue
		}
		fs, ok := st[e.Name]
		if !ok || fs.Worktree != gogit.Modified {
			continue
		}
		target, err := os.Readlink(filepath.Join(r.root, filepath.FromSlash(e.Name)))
		if err != nil || plumbing.ComputeHash(plumbing.BlobObject, []byte(target)) != e.Hash {
			continue
		}
		if fs.Staging == gogit.Unmodified {
			delete(st, e.Name)
		} else {
			fs.Worktree = gogit.Unmodified
		}
	}
	return st, nil
}
