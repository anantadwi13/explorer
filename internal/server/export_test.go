package server

// SetRename replaces the rename step of a save and returns a restore func.
func SetRename(f func(oldpath, newpath string) error) (restore func()) {
	old := rename
	rename = f
	return func() { rename = old }
}
