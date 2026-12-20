package git

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/anantadwi13/explorer/internal/server/resolver"
)

const canary = "CANARY outside the repo"

// containRepo has a tracked dir/file.txt, an untracked link `out` to a folder
// outside the repo, and an untracked link `in` to dir.
func containRepo(t *testing.T) (dir, outside string, r *Repo) {
	t.Helper()
	dir, outside = t.TempDir(), t.TempDir()
	initRepo(t, dir)
	writeFile(t, dir, "dir/file.txt", "tracked\n")
	commitAll(t, dir, "init", time.Date(2025, 1, 1, 10, 0, 0, 0, time.UTC))
	writeFile(t, outside, "file.txt", canary+"\n")
	for link, target := range map[string]string{"out": outside, "in": "dir", "dir/nested": outside} {
		if err := os.Symlink(target, filepath.Join(dir, link)); err != nil {
			t.Skipf("symlinks unavailable: %v", err)
		}
	}
	r, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	return dir, outside, r
}

func unstagedPatch(t *testing.T, r *Repo, path string) (string, error) {
	t.Helper()
	res, err := r.Patch(PatchSourceUnstaged, "", path, 0, 0)
	b, jsonErr := json.Marshal(res)
	if jsonErr != nil {
		t.Fatal(jsonErr)
	}
	return string(b), err
}

func TestPatch_UnstagedRefusesLinksLeavingTheRepo(t *testing.T) {
	_, _, r := containRepo(t)

	for _, path := range []string{"out/file.txt", "dir/nested/file.txt", "in/nested/file.txt"} {
		body, err := unstagedPatch(t, r, path)
		if !resolver.IsResolveError(err, resolver.ErrOutsideRoot) {
			t.Errorf("%s: err = %v, want outside_root", path, err)
		}
		if strings.Contains(body, canary) {
			t.Errorf("%s: leaked %s", path, body)
		}
	}
}

func TestPatch_UnstagedStillReadsInsideTheRepo(t *testing.T) {
	dir, _, r := containRepo(t)
	writeFile(t, dir, "dir/file.txt", "edited\n")

	for _, path := range []string{"dir/file.txt", "in/file.txt"} {
		body, err := unstagedPatch(t, r, path)
		if err != nil || !strings.Contains(body, "edited") {
			t.Errorf("%s: body = %s, err = %v", path, body, err)
		}
	}

	if err := os.RemoveAll(filepath.Join(dir, "dir")); err != nil {
		t.Fatal(err)
	}
	body, err := unstagedPatch(t, r, "dir/file.txt")
	if err != nil || !strings.Contains(body, `"del"`) {
		t.Errorf("deleted folder: body = %s, err = %v", body, err)
	}
}

func TestPatch_TrackedFolderReplacedByOutwardLinkShowsOnlyTheDeletion(t *testing.T) {
	dir, outside, r := containRepo(t)
	if err := os.RemoveAll(filepath.Join(dir, "dir")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(dir, "dir")); err != nil {
		t.Fatal(err)
	}

	body, err := unstagedPatch(t, r, "dir/file.txt")
	if err != nil || !strings.Contains(body, "tracked") || strings.Contains(body, canary) {
		t.Errorf("body = %s, err = %v", body, err)
	}
	res, err := r.Status()
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range res.Unstaged {
		if f.Additions != 0 {
			t.Errorf("counted lines from outside the repo: %+v", f)
		}
	}
}
