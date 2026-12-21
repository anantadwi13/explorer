package server

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/anantadwi13/explorer/internal/server/mime"
	"github.com/anantadwi13/explorer/internal/server/resolver"
)

// rename is os.Rename; tests replace it to simulate a failing save.
var rename = os.Rename

func (s *Server) handleCapabilities(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(struct {
		Write bool `json:"write"`
	}{Write: s.write})
}

// saveError is a failed check, ready to be written as an error envelope.
type saveError struct {
	kind    string
	message string
	status  int
}

func (e *saveError) write(w http.ResponseWriter) {
	writeError(w, e.kind, e.message, e.status)
}

// hasGitSegment reports whether a slash-separated path has a segment that
// names `.git` (see isGitSegment).
func hasGitSegment(p string) bool {
	for _, seg := range strings.Split(filepath.ToSlash(p), "/") {
		if isGitSegment(seg) {
			return true
		}
	}
	return false
}

// checkSave runs the checks of a save that come before the body: the path,
// `.git`, the file's kind and If-Match. It runs again under the save lock,
// after the body has been read.
func (s *Server) checkSave(reqPath, ifMatch string) (*resolver.Result, *saveError) {
	if isReservedRel(reqPath) {
		return nil, errReservedPath()
	}
	res, err := s.resolver.Resolve(reqPath)
	if err != nil {
		var re *resolver.ResolveError
		// A name like .GIT that does not exist here (case-sensitive disk) is
		// still a path that can never be written.
		if resolver.IsResolveError(err, resolver.ErrNotFound) && hasGitSegment(reqPath) {
			return nil, &saveError{errKindForbiddenPath, "files inside .git cannot be changed", http.StatusForbidden}
		}
		if errors.As(err, &re) {
			return nil, &saveError{string(re.Kind), re.Message, resolveErrorStatus(re.Kind)}
		}
		return nil, &saveError{errKindInternal, err.Error(), http.StatusInternalServerError}
	}
	if res.Info.IsDir() {
		return nil, &saveError{"not_regular", "path is a directory", http.StatusBadRequest}
	}

	rel, err := filepath.Rel(s.root, res.AbsPath)
	if err != nil {
		return nil, &saveError{errKindInternal, err.Error(), http.StatusInternalServerError}
	}
	if hasGitSegment(reqPath) || hasGitSegment(rel) {
		return nil, &saveError{errKindForbiddenPath, "files inside .git cannot be changed", http.StatusForbidden}
	}
	if isReservedRel(rel) {
		return nil, errReservedPath()
	}

	if k := fileKind(mime.Detect(res.AbsPath)); k != "text" && k != "markdown" {
		return nil, &saveError{errKindBadRequest, "only text and markdown files can be saved", http.StatusBadRequest}
	}

	if ifMatch == "" {
		return nil, &saveError{errKindBadRequest, "If-Match header required (use * to overwrite)", http.StatusBadRequest}
	}
	if ifMatch != "*" && ifMatch != etagFor(res.Info) {
		return nil, &saveError{errKindConflict, "the file changed since it was opened", http.StatusPreconditionFailed}
	}
	return res, nil
}

// handlePut saves a text file: PUT /raw/<path>. The read-only refusal, the
// Origin check and the session check have already happened in ServeHTTP.
func (s *Server) handlePut(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Has("ref") {
		writeError(w, errKindBadRequest, "ref is not accepted when saving", http.StatusBadRequest)
		return
	}
	reqPath := strings.TrimPrefix(strings.TrimPrefix(r.URL.Path, "/raw/"), "/")
	ifMatch := strings.TrimSpace(r.Header.Get("If-Match"))

	if _, serr := s.checkSave(reqPath, ifMatch); serr != nil {
		serr.write(w)
		return
	}

	body, serr := readSaveBody(w, r)
	if serr != nil {
		serr.write(w)
		return
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	// The file may have changed while the body was arriving.
	res, serr := s.checkSave(reqPath, ifMatch)
	if serr != nil {
		serr.write(w)
		return
	}

	info, err := replaceFile(res.AbsPath, res.Info.Mode().Perm(), body)
	if err != nil {
		if os.IsPermission(err) {
			writeError(w, errKindPermission, "permission denied", http.StatusForbidden)
		} else {
			writeError(w, errKindInternal, err.Error(), http.StatusInternalServerError)
		}
		return
	}

	w.Header().Set("ETag", etagFor(info))
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(struct {
		Size  int64     `json:"size"`
		Mtime time.Time `json:"mtime"`
	}{info.Size(), info.ModTime()})
}

func readSaveBody(w http.ResponseWriter, r *http.Request) (*[]byte, *saveError) {
	tooLarge := &saveError{errKindTooLarge, "file is larger than 5 MB", http.StatusRequestEntityTooLarge}
	if r.ContentLength > inlineSizeCap {
		return nil, tooLarge
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, inlineSizeCap+1))
	if err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			return nil, tooLarge
		}
		return nil, &saveError{errKindBadRequest, "could not read the request body", http.StatusBadRequest}
	}
	if len(body) > inlineSizeCap {
		return nil, tooLarge
	}
	if !utf8.Valid(body) {
		return nil, &saveError{errKindNotUTF8, "content is not valid UTF-8", http.StatusBadRequest}
	}
	return &body, nil
}

// replaceFile atomically replaces the file at path: the content goes to a
// temporary file in the same directory, is flushed, takes the original
// permission bits and is renamed over the target. The temporary file is
// removed on any failure. It returns the new file's info.
func replaceFile(path string, perm os.FileMode, body *[]byte) (os.FileInfo, error) {
	tmp, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".explorer-*.tmp")
	if err != nil {
		return nil, err
	}
	tmpName := tmp.Name()
	done := false
	defer func() {
		if !done {
			tmp.Close()
			os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(*body); err != nil {
		return nil, err
	}
	if err := tmp.Sync(); err != nil {
		return nil, err
	}
	if err := tmp.Chmod(perm); err != nil {
		return nil, err
	}
	if err := tmp.Close(); err != nil {
		return nil, err
	}
	if err := rename(tmpName, path); err != nil {
		return nil, err
	}
	done = true
	return os.Stat(path)
}
