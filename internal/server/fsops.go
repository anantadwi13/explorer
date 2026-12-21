package server

import (
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/anantadwi13/explorer/internal/server/resolver"
)

// File management: create, rename, delete and the folder count. All changes
// go through s.fsRoot (an os.Root at the served folder); resolver.Resolve is
// only used beforehand to find the real path of a parent folder.

const (
	maxFsopsBody  = 4 * 1024
	maxNameBytes  = 255
	countCap      = 1000
	pathEscapeMsg = "path escapes from parent" // text of os.Root's escape error
)

// isFsopsPath reports whether p (already cleaned) is a file-management route.
func isFsopsPath(p string) bool {
	switch p {
	case "/api/create", "/api/rename", "/api/delete", "/api/count":
		return true
	}
	return false
}

// afterCheck runs between the checks on a parent folder and the change;
// tests use it to swap the folder for a symlink and prove os.Root refuses.
var afterCheck = func() {}

func (e *saveError) Error() string { return e.kind + ": " + e.message }

func fsErr(kind, msg string, status int) *saveError {
	return &saveError{kind, msg, status}
}

// mapFsError turns an error from an os.Root call or the resolver into an
// error envelope.
func mapFsError(err error) *saveError {
	var se *saveError
	var re *resolver.ResolveError
	switch {
	case errors.As(err, &se):
		return se
	case errors.As(err, &re):
		return fsErr(string(re.Kind), re.Message, resolveErrorStatus(re.Kind))
	case errors.Is(err, fs.ErrExist):
		return fsErr(errKindExists, "something with that name already exists", http.StatusConflict)
	case errors.Is(err, fs.ErrNotExist):
		return fsErr(errKindNotFound, "no such file or directory", http.StatusNotFound)
	case errors.Is(err, fs.ErrPermission):
		return fsErr(errKindPermission, "permission denied", http.StatusForbidden)
	case strings.Contains(err.Error(), pathEscapeMsg):
		return fsErr(errKindOutsideRoot, "path resolves outside served root", http.StatusBadRequest)
	}
	return fsErr(errKindInternal, err.Error(), http.StatusInternalServerError)
}

// readJSONBody reads a JSON object of at most 4 KB into dst. Unknown fields,
// trailing data and an oversized or malformed body answer bad_request.
func readJSONBody(w http.ResponseWriter, r *http.Request, dst any) *saveError {
	bad := func(msg string) *saveError { return fsErr(errKindBadRequest, msg, http.StatusBadRequest) }
	if r.ContentLength > maxFsopsBody {
		return bad("request body is larger than 4 KB")
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxFsopsBody+1))
	if err != nil {
		return bad("could not read the request body")
	}
	if len(data) > maxFsopsBody {
		return bad("request body is larger than 4 KB")
	}
	dec := json.NewDecoder(strings.NewReader(string(data)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return bad("request body must be a JSON object with the documented fields")
	}
	if dec.More() {
		return bad("request body must be a single JSON object")
	}
	return nil
}

func requireMethod(w http.ResponseWriter, r *http.Request, method string) bool {
	if r.Method == method {
		return true
	}
	w.Header().Set("Allow", method)
	writeError(w, errKindBadRequest, "method not allowed", http.StatusMethodNotAllowed)
	return false
}

// normRel normalises a request path: leading and trailing slashes are
// ignored; an absolute path, or an empty, `.` or `..` segment, is refused
// with outside_root. The result is slash-separated; "" is the served root.
func normRel(p string) (string, *saveError) {
	escape := fsErr(errKindOutsideRoot, "path escapes served root", http.StatusBadRequest)
	if strings.ContainsRune(p, 0) {
		return "", fsErr(errKindBadRequest, "path contains a NUL byte", http.StatusBadRequest)
	}
	p = strings.Trim(p, "/")
	if p == "" {
		return "", nil
	}
	if filepath.IsAbs(filepath.FromSlash(p)) || filepath.VolumeName(filepath.FromSlash(p)) != "" {
		return "", escape
	}
	for _, seg := range strings.Split(p, "/") {
		if seg == "" || seg == "." || seg == ".." {
			return "", escape
		}
	}
	return p, nil
}

var errGitPath = func() *saveError {
	return fsErr(errKindForbiddenPath, "files inside .git cannot be changed", http.StatusForbidden)
}

// checkName applies the rules for a new name (create target, rename target).
func checkName(name string) *saveError {
	bad := func(msg string) *saveError { return fsErr(errKindInvalidName, msg, http.StatusBadRequest) }
	switch {
	case name == "":
		return bad("the name cannot be empty")
	case name == "." || name == "..":
		return bad("the name cannot be . or ..")
	case strings.ContainsAny(name, "/\\\x00"):
		return bad("the name cannot contain / or \\")
	case len(name) > maxNameBytes:
		return bad("the name is longer than 255 bytes")
	case !utf8.ValidString(name):
		return bad("the name is not valid UTF-8")
	case isGitSegment(name):
		return bad("the name .git (or a name the file system treats as .git) is not allowed")
	}
	return nil
}

// parentOf resolves the folder that holds the entry at rel (a normalised,
// non-empty path) and returns that folder's real path relative to the
// served root, joined with the entry's name, ready for os.Root. It applies
// the `.git` rule to the parent's real path.
func (s *Server) parentOf(rel string) (realRel string, err *saveError) {
	dir, base := path.Split(rel)
	res, rerr := s.resolver.Resolve(strings.TrimSuffix(dir, "/"))
	if rerr != nil {
		return "", mapFsError(rerr)
	}
	if !res.Info.IsDir() {
		return "", fsErr(errKindNotRegular, "parent is not a folder", http.StatusBadRequest)
	}
	pr, perr := filepath.Rel(s.root, res.AbsPath)
	if perr != nil {
		return "", fsErr(errKindInternal, perr.Error(), http.StatusInternalServerError)
	}
	if hasGitSegment(pr) {
		return "", errGitPath()
	}
	target := filepath.Join(pr, base)
	if isReservedRel(target) {
		return "", errReservedPath()
	}
	return target, nil
}

// newEntryTarget applies the rules every new entry follows (create, upload):
// path syntax, `.git` and `.explorer` on the request path, name rules on the
// last segment, then parent resolution with the same rules on its real path.
// It returns the normalised path and the real path for os.Root.
func (s *Server) newEntryTarget(reqPath string) (rel, target string, e *saveError) {
	rel, e = normRel(reqPath)
	if e != nil {
		return "", "", e
	}
	if hasGitSegment(rel) {
		return "", "", errGitPath()
	}
	if isReservedRel(rel) {
		return "", "", errReservedPath()
	}
	if e := checkName(path.Base(rel)); e != nil || rel == "" {
		if e == nil {
			e = checkName("")
		}
		return "", "", e
	}
	target, e = s.parentOf(rel)
	if e != nil {
		return "", "", e
	}
	return rel, target, nil
}

type pathReq struct {
	Path *string `json:"path"`
	Type *string `json:"type"`
	Name *string `json:"name"`
	Conf *string `json:"confirm"`
}

func (s *Server) handleCreate(w http.ResponseWriter, r *http.Request) {
	if !s.fsReady(w) || !requireMethod(w, r, http.MethodPost) {
		return
	}
	var req pathReq
	if e := readJSONBody(w, r, &req); e != nil {
		e.write(w)
		return
	}
	if req.Path == nil || req.Type == nil || req.Name != nil || req.Conf != nil || (*req.Type != "file" && *req.Type != "folder") {
		fsErr(errKindBadRequest, `body must be {"path": ..., "type": "file" or "folder"}`, http.StatusBadRequest).write(w)
		return
	}
	rel, target, e := s.newEntryTarget(*req.Path)
	if e != nil {
		e.write(w)
		return
	}

	afterCheck()
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	if _, err := s.fsRoot.Lstat(target); err == nil {
		mapFsError(fs.ErrExist).write(w)
		return
	} else if !errors.Is(err, fs.ErrNotExist) {
		mapFsError(err).write(w)
		return
	}
	var err error
	if *req.Type == "file" {
		var f *os.File
		f, err = s.fsRoot.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
		if err == nil {
			err = f.Close()
		}
	} else {
		err = s.fsRoot.Mkdir(target, 0o755)
	}
	if err != nil {
		mapFsError(err).write(w)
		return
	}
	writeJSONStatus(w, http.StatusCreated, struct {
		Path string `json:"path"`
	}{rel})
}

func (s *Server) handleRename(w http.ResponseWriter, r *http.Request) {
	if !s.fsReady(w) || !requireMethod(w, r, http.MethodPost) {
		return
	}
	var req pathReq
	if e := readJSONBody(w, r, &req); e != nil {
		e.write(w)
		return
	}
	if req.Path == nil || req.Name == nil || req.Type != nil || req.Conf != nil {
		fsErr(errKindBadRequest, `body must be {"path": ..., "name": ...}`, http.StatusBadRequest).write(w)
		return
	}
	rel, e := normRel(*req.Path)
	if e != nil {
		e.write(w)
		return
	}
	if rel == "" {
		fsErr(errKindForbiddenPath, "the served folder cannot be renamed", http.StatusForbidden).write(w)
		return
	}
	if hasGitSegment(rel) {
		errGitPath().write(w)
		return
	}
	if isReservedRel(rel) {
		errReservedPath().write(w)
		return
	}
	name := *req.Name
	if e := checkName(name); e != nil {
		e.write(w)
		return
	}
	src, e := s.parentOf(rel)
	if e != nil {
		e.write(w)
		return
	}
	newRel := path.Join(path.Dir(rel), name)
	if path.Dir(rel) == "." {
		newRel = name
	}
	dst := filepath.Join(filepath.Dir(src), name)
	if isReservedRel(dst) {
		errReservedPath().write(w)
		return
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	srcInfo, err := s.fsRoot.Lstat(src)
	if err != nil {
		mapFsError(err).write(w)
		return
	}
	if name != path.Base(rel) {
		dstInfo, err := s.fsRoot.Lstat(dst)
		switch {
		case err == nil:
			// A change of letter case on a case-insensitive filesystem finds
			// the source itself; anything else is a clash.
			if !(strings.EqualFold(name, path.Base(rel)) && os.SameFile(srcInfo, dstInfo)) {
				mapFsError(fs.ErrExist).write(w)
				return
			}
		case !errors.Is(err, fs.ErrNotExist):
			mapFsError(err).write(w)
			return
		}
		if err := s.fsRoot.Rename(src, dst); err != nil {
			mapFsError(err).write(w)
			return
		}
	}
	writeJSONStatus(w, http.StatusOK, struct {
		Path string `json:"path"`
	}{newRel})
}

func (s *Server) handleDelete(w http.ResponseWriter, r *http.Request) {
	if !s.fsReady(w) || !requireMethod(w, r, http.MethodPost) {
		return
	}
	var req pathReq
	if e := readJSONBody(w, r, &req); e != nil {
		e.write(w)
		return
	}
	if req.Path == nil || req.Conf == nil || req.Type != nil || req.Name != nil {
		fsErr(errKindBadRequest, `body must be {"path": ..., "confirm": ...}`, http.StatusBadRequest).write(w)
		return
	}
	rel, e := normRel(*req.Path)
	if e != nil {
		e.write(w)
		return
	}
	if rel == "" {
		fsErr(errKindForbiddenPath, "the served folder cannot be deleted", http.StatusForbidden).write(w)
		return
	}
	if hasGitSegment(rel) {
		errGitPath().write(w)
		return
	}
	if isReservedRel(rel) {
		errReservedPath().write(w)
		return
	}
	target, e := s.parentOf(rel)
	if e != nil {
		e.write(w)
		return
	}
	if strings.Trim(*req.Conf, "/") != rel {
		fsErr(errKindBadRequest, "confirm does not match the path", http.StatusBadRequest).write(w)
		return
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	info, err := s.fsRoot.Lstat(target)
	if err != nil {
		mapFsError(err).write(w)
		return
	}
	// A symlink is removed as a link, whatever it points to.
	if info.IsDir() {
		err = s.fsRoot.RemoveAll(target)
	} else {
		err = s.fsRoot.Remove(target)
	}
	if err != nil {
		mapFsError(err).write(w)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleCount(w http.ResponseWriter, r *http.Request) {
	if !s.fsReady(w) || !requireMethod(w, r, http.MethodGet) {
		return
	}
	rel, e := normRel(r.URL.Query().Get("path"))
	if e != nil {
		e.write(w)
		return
	}
	if isReservedRel(rel) {
		errReservedPath().write(w)
		return
	}
	res, err := s.resolver.Resolve(rel)
	if err != nil {
		mapFsError(err).write(w)
		return
	}
	if s.isReservedAbs(res.AbsPath) {
		errReservedPath().write(w)
		return
	}
	if !res.Info.IsDir() {
		fsErr(errKindNotRegular, "path is not a directory", http.StatusBadRequest).write(w)
		return
	}
	start, err := filepath.Rel(s.root, res.AbsPath)
	if err != nil {
		mapFsError(err).write(w)
		return
	}
	n, capped := 0, false
	werr := fs.WalkDir(s.fsRoot.FS(), filepath.ToSlash(start), func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			if p == filepath.ToSlash(start) {
				return err
			}
			return nil // an unreadable subfolder is skipped
		}
		if start == "." && isReservedSegment(p) {
			// explorer's own folder is not the user's content
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			return nil
		}
		if n == countCap {
			capped = true
			return fs.SkipAll
		}
		n++
		return nil
	})
	if werr != nil {
		mapFsError(werr).write(w)
		return
	}
	writeJSONStatus(w, http.StatusOK, struct {
		Files  int  `json:"files"`
		Capped bool `json:"capped"`
	}{n, capped})
}

// fsReady guards the handlers when write mode is off. ServeHTTP has already
// answered read_only; this keeps a handler safe if it is ever reached anyway.
func (s *Server) fsReady(w http.ResponseWriter) bool {
	if s.write && s.fsRoot != nil {
		return true
	}
	writeError(w, errKindReadOnly, "the server is read-only; start it with --write to change files", http.StatusForbidden)
	return false
}

func writeJSONStatus(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}
