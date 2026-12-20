package server

// SetRename replaces the rename step of a save and returns a restore func.
func SetRename(f func(oldpath, newpath string) error) (restore func()) {
	old := rename
	rename = f
	return func() { rename = old }
}

// SetAfterCheck replaces the hook that runs between a create's checks and its
// change, and returns a restore func.
func SetAfterCheck(f func()) (restore func()) {
	old := afterCheck
	afterCheck = f
	return func() { afterCheck = old }
}
