package server

import "os"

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

// SetUploadRename replaces the rename that puts a finished upload in place
// and returns a restore func.
func SetUploadRename(f func(root *os.Root, oldpath, newpath string) error) (restore func()) {
	old := uploadRename
	uploadRename = f
	return func() { uploadRename = old }
}

// LoginClient exposes loginClient to the black-box tests.
var LoginClient = loginClient
