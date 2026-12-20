package git

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// symlinkRepo commits an absolute link leaving the repo, an absolute link
// inside it and a relative one.
func symlinkRepo(t *testing.T) (string, *Repo) {
	t.Helper()
	dir := t.TempDir()
	initRepo(t, dir)
	writeFile(t, dir, "notes.txt", "hi\n")
	for name, target := range map[string]string{
		"outside": "/etc/hostname",
		"inside":  filepath.Join(dir, "notes.txt"),
		"rel":     "notes.txt",
	} {
		if err := os.Symlink(target, filepath.Join(dir, name)); err != nil {
			t.Skipf("symlinks unavailable: %v", err)
		}
	}
	commitAll(t, dir, "init", time.Date(2025, 1, 1, 10, 0, 0, 0, time.UTC))
	r, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	return dir, r
}

func relink(t *testing.T, path, target string) {
	t.Helper()
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, path); err != nil {
		t.Fatal(err)
	}
}

func TestStatus_UnchangedSymlinksAreClean(t *testing.T) {
	_, r := symlinkRepo(t)

	res, err := r.Status()
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Staged) != 0 || len(res.Unstaged) != 0 || len(res.Untracked) != 0 {
		t.Errorf("unchanged symlinks should not be listed, got %+v", res)
	}
	for _, name := range []string{"outside", "inside", "rel"} {
		if got := r.pathStatusBucket(name); got != "clean" {
			t.Errorf("%s: bucket = %q, want clean", name, got)
		}
	}
}

func TestStatus_RetargetedSymlinkDiffsTheTargets(t *testing.T) {
	dir, r := symlinkRepo(t)
	relink(t, filepath.Join(dir, "outside"), "/etc/hosts")

	res, err := r.Status()
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Unstaged) != 1 {
		t.Fatalf("expected 1 unstaged entry, got %+v", res.Unstaged)
	}
	f := res.Unstaged[0]
	if *f.NewPath != "outside" || f.Additions != 1 || f.Deletions != 1 {
		t.Errorf("got path=%s +%d -%d, want outside +1 -1", *f.NewPath, f.Additions, f.Deletions)
	}
	from, to, _, err := r.loadUnstagedSides("outside")
	if err != nil {
		t.Fatal(err)
	}
	// The link's target, never the contents of the file it points at.
	if string(from) != "/etc/hostname" || string(to) != "/etc/hosts" {
		t.Errorf("sides = %q -> %q", from, to)
	}
}
