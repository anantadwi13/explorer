package server

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Resumable upload (write mode). An upload is a data file `<id>.part` and a
// record `<id>.json` under <served root>/.explorer/uploads/. Chunks are
// written at an offset; finishing renames the data file onto the target.
// Everything on disk goes through s.fsRoot. Appending a chunk holds only the
// upload's own lock; finishing holds it and then writeMu.

const (
	uploadMaxSize       = 100 * 1024 * 1024
	uploadChunkMax      = 8 * 1024 * 1024
	uploadMaxUnfinished = 10
	uploadExpiry        = 24 * time.Hour
	uploadSweepEvery    = time.Hour
)

var (
	storeDirRel   = reservedName
	uploadsDirRel = filepath.Join(reservedName, "uploads")
)

// uploadRename moves a finished data file onto its target; tests replace it
// to simulate a target on another file system.
var uploadRename = func(root *os.Root, oldpath, newpath string) error { return root.Rename(oldpath, newpath) }

// isUploadPath reports whether p (already cleaned) is an upload route.
func isUploadPath(p string) bool {
	return p == "/api/upload" || strings.HasPrefix(p, "/api/upload/")
}

type uploadRecord struct {
	Path    string    `json:"path"`
	Size    int64     `json:"size"`
	Created time.Time `json:"created"`
}

// uploadStore holds what is shared between requests: the store lock (starts,
// listing and the expiry sweep), the per-upload locks and the sweeper.
type uploadStore struct {
	mu       sync.Mutex
	lockMu   sync.Mutex
	locks    map[string]chan struct{}
	now      func() time.Time
	every    time.Duration
	stop     chan struct{}
	done     chan struct{}
	stopOnce sync.Once
}

func newUploadStore(cfg *config) *uploadStore {
	st := &uploadStore{
		locks: map[string]chan struct{}{},
		now:   cfg.uploadClock,
		every: cfg.sweepEvery,
		stop:  make(chan struct{}),
		done:  make(chan struct{}),
	}
	if st.now == nil {
		st.now = time.Now
	}
	if st.every <= 0 {
		st.every = uploadSweepEvery
	}
	return st
}

// lockFor returns the lock of one upload. It is a one-slot channel so that a
// waiting request can give up when its client goes away.
func (st *uploadStore) lockFor(id string) chan struct{} {
	st.lockMu.Lock()
	defer st.lockMu.Unlock()
	l, ok := st.locks[id]
	if !ok {
		l = make(chan struct{}, 1)
		st.locks[id] = l
	}
	return l
}

func (st *uploadStore) forget(id string) {
	st.lockMu.Lock()
	delete(st.locks, id)
	st.lockMu.Unlock()
}

func acquire(ctx context.Context, l chan struct{}) bool {
	select {
	case l <- struct{}{}:
		return true
	case <-ctx.Done():
		return false
	}
}

func tryAcquire(l chan struct{}) bool {
	select {
	case l <- struct{}{}:
		return true
	default:
		return false
	}
}

func release(l chan struct{}) { <-l }

// startUploadSweeper removes expired uploads once now and then every hour
// until Close.
func (s *Server) startUploadSweeper() {
	s.sweepUploads()
	st := s.uploads
	go func() {
		defer close(st.done)
		t := time.NewTicker(st.every)
		defer t.Stop()
		for {
			select {
			case <-t.C:
				s.sweepUploads()
			case <-st.stop:
				return
			}
		}
	}()
}

func (s *Server) stopUploadSweeper() {
	st := s.uploads
	if st == nil {
		return
	}
	st.stopOnce.Do(func() { close(st.stop) })
	<-st.done
}

func validUploadID(id string) bool {
	if len(id) != 32 {
		return false
	}
	for i := 0; i < len(id); i++ {
		c := id[i]
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return false
		}
	}
	return true
}

func partPath(id string) string { return filepath.Join(uploadsDirRel, id+".part") }
func recPath(id string) string  { return filepath.Join(uploadsDirRel, id+".json") }

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic("server: no randomness: " + err.Error())
	}
	return hex.EncodeToString(b)
}

// dirState reports whether rel exists as a real folder; a symlink or any
// other kind of entry is an error naming it.
func (s *Server) dirState(rel string) (bool, *saveError) {
	info, err := s.fsRoot.Lstat(rel)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, mapFsError(err)
	}
	if !info.IsDir() {
		return false, fsErr(errKindInternal, filepath.ToSlash(rel)+" exists but is not a folder (or is a symlink); explorer cannot keep uploads there", http.StatusInternalServerError)
	}
	return true, nil
}

// storeExists reports whether .explorer/uploads exists as real folders.
func (s *Server) storeExists() (bool, *saveError) {
	ok, e := s.dirState(storeDirRel)
	if !ok || e != nil {
		return false, e
	}
	return s.dirState(uploadsDirRel)
}

// ensureStore creates .explorer/, .explorer/uploads/ and .explorer/.gitignore
// where missing. It only runs for an upload start.
func (s *Server) ensureStore() *saveError {
	for _, d := range []string{storeDirRel, uploadsDirRel} {
		ok, e := s.dirState(d)
		if e != nil {
			return e
		}
		if !ok {
			if err := s.fsRoot.Mkdir(d, 0o700); err != nil && !errors.Is(err, fs.ErrExist) {
				return mapFsError(err)
			}
		}
	}
	gi := filepath.Join(storeDirRel, ".gitignore")
	if _, err := s.fsRoot.Lstat(gi); errors.Is(err, fs.ErrNotExist) {
		f, err := s.fsRoot.OpenFile(gi, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
		if err == nil {
			_, err = f.WriteString("*\n")
			if cerr := f.Close(); err == nil {
				err = cerr
			}
		}
		if err != nil && !errors.Is(err, fs.ErrExist) {
			return mapFsError(err)
		}
	}
	return nil
}

type uploadInfo struct {
	ID       string    `json:"id"`
	Path     string    `json:"path"`
	Size     int64     `json:"size"`
	Received int64     `json:"received"`
	Updated  time.Time `json:"updated"`
}

// readUploadsDir lists the names in .explorer/uploads.
func (s *Server) readUploadsDir() ([]fs.DirEntry, error) {
	d, err := s.fsRoot.Open(uploadsDirRel)
	if err != nil {
		return nil, err
	}
	defer d.Close()
	return d.ReadDir(-1)
}

var errBadRecord = errors.New("invalid upload record")

func (s *Server) loadRecord(id string) (*uploadRecord, error) {
	data, err := s.fsRoot.ReadFile(recPath(id))
	if err != nil {
		return nil, err
	}
	var rec uploadRecord
	if err := json.Unmarshal(data, &rec); err != nil {
		return nil, errBadRecord
	}
	if rec.Path == "" || rec.Size < 0 || rec.Size > uploadMaxSize {
		return nil, errBadRecord
	}
	return &rec, nil
}

// scanLocked lists the complete, valid uploads. It never reads their data.
// The caller holds the store lock.
func (s *Server) scanLocked() ([]uploadInfo, error) {
	ents, err := s.readUploadsDir()
	if err != nil {
		return nil, err
	}
	var out []uploadInfo
	for _, e := range ents {
		id, ok := strings.CutSuffix(e.Name(), ".json")
		if !ok || !validUploadID(id) {
			continue
		}
		rec, err := s.loadRecord(id)
		if err != nil {
			continue
		}
		st, err := s.fsRoot.Stat(partPath(id))
		if err != nil || !st.Mode().IsRegular() {
			continue
		}
		out = append(out, uploadInfo{id, rec.Path, rec.Size, st.Size(), st.ModTime()})
	}
	return out, nil
}

// sweepUploads removes uploads whose data file has not changed for 24 hours,
// and stray files that are not part of a complete pair by the same rule. It
// does nothing when the store does not exist.
func (s *Server) sweepUploads() {
	st := s.uploads
	st.mu.Lock()
	defer st.mu.Unlock()
	s.sweepLocked()
}

func (s *Server) sweepLocked() {
	if ok, e := s.storeExists(); !ok || e != nil {
		return
	}
	ents, err := s.readUploadsDir()
	if err != nil {
		return
	}
	st := s.uploads
	cutoff := st.now().Add(-uploadExpiry)
	expired := func(info fs.FileInfo) bool { return !info.ModTime().After(cutoff) }

	names := map[string]bool{}
	for _, e := range ents {
		names[e.Name()] = true
	}
	for _, e := range ents {
		name := e.Name()
		id, ext := strings.TrimSuffix(name, filepath.Ext(name)), filepath.Ext(name)
		if validUploadID(id) && (ext == ".part" || ext == ".json") && names[id+".part"] && names[id+".json"] {
			if ext == ".json" {
				s.sweepPair(id, expired)
			}
			continue
		}
		// not part of a complete pair
		if info, err := e.Info(); err == nil && expired(info) {
			s.fsRoot.RemoveAll(filepath.Join(uploadsDirRel, name))
		}
	}
}

// sweepPair removes one upload when it is expired, unless a request is
// working on it right now (then it is not idle).
func (s *Server) sweepPair(id string, expired func(fs.FileInfo) bool) {
	l := s.uploads.lockFor(id)
	if !tryAcquire(l) {
		return
	}
	defer release(l)
	info, err := s.fsRoot.Stat(partPath(id))
	if err != nil || !expired(info) {
		return
	}
	s.removeUpload(id)
}

// removeUpload deletes an upload's files. The caller holds its lock.
func (s *Server) removeUpload(id string) {
	s.fsRoot.Remove(partPath(id))
	s.fsRoot.Remove(recPath(id))
	s.uploads.forget(id)
}

// --- routes ---

func (s *Server) handleUpload(w http.ResponseWriter, r *http.Request) {
	if !s.fsReady(w) {
		return
	}
	switch r.Method {
	case http.MethodGet:
		s.handleUploadList(w)
	case http.MethodPost:
		s.handleUploadStart(w, r)
	default:
		w.Header().Set("Allow", "GET, POST")
		writeError(w, errKindBadRequest, "method not allowed", http.StatusMethodNotAllowed)
	}
}

func (s *Server) handleUploadID(w http.ResponseWriter, r *http.Request) {
	if !s.fsReady(w) {
		return
	}
	rest := strings.TrimPrefix(r.URL.Path, "/api/upload/")
	id, action, _ := strings.Cut(rest, "/")
	if !validUploadID(id) {
		writeError(w, errKindNotFound, "no such upload", http.StatusNotFound)
		return
	}
	switch action {
	case "":
		switch r.Method {
		case http.MethodGet:
			s.handleUploadStatus(w, id)
		case http.MethodPut:
			s.handleUploadChunk(w, r, id)
		default:
			w.Header().Set("Allow", "GET, PUT")
			writeError(w, errKindBadRequest, "method not allowed", http.StatusMethodNotAllowed)
		}
	case "finish":
		if requireMethod(w, r, http.MethodPost) {
			s.handleUploadFinish(w, r, id)
		}
	case "cancel":
		if requireMethod(w, r, http.MethodPost) {
			s.handleUploadCancel(w, r, id)
		}
	default:
		writeError(w, errKindNotFound, "no such upload", http.StatusNotFound)
	}
}

var errNoUpload = func() *saveError { return fsErr(errKindNotFound, "no such upload", http.StatusNotFound) }

// loadUpload returns the record of an existing upload, or not_found.
func (s *Server) loadUpload(id string) (*uploadRecord, *saveError) {
	rec, err := s.loadRecord(id)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) || errors.Is(err, errBadRecord) {
			return nil, errNoUpload()
		}
		return nil, mapFsError(err)
	}
	return rec, nil
}

// --- start ---

type startReq struct {
	Path      *string         `json:"path"`
	Size      json.RawMessage `json:"size"`
	Overwrite *bool           `json:"overwrite"`
}

// checkUploadTarget applies the rules for what is at the target now. A
// folder, a link or anything but a regular file is not_regular whatever
// overwrite says; a regular file is exists unless overwrite. It returns the
// permission bits of a file that will be replaced.
func (s *Server) checkUploadTarget(target string, overwrite bool) (perm os.FileMode, replacing bool, e *saveError) {
	info, err := s.fsRoot.Lstat(target)
	if errors.Is(err, fs.ErrNotExist) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, mapFsError(err)
	}
	if !info.Mode().IsRegular() {
		return 0, false, fsErr(errKindNotRegular, "a folder or link is at that path; only a regular file can be replaced", http.StatusBadRequest)
	}
	if !overwrite {
		return 0, false, mapFsError(fs.ErrExist)
	}
	return info.Mode().Perm(), true, nil
}

func (s *Server) handleUploadStart(w http.ResponseWriter, r *http.Request) {
	var req startReq
	if e := readJSONBody(w, r, &req); e != nil {
		e.write(w)
		return
	}
	bad := func(msg string) { fsErr(errKindBadRequest, msg, http.StatusBadRequest).write(w) }
	if req.Path == nil || len(req.Size) == 0 || string(req.Size) == "null" {
		bad(`body must be {"path": ..., "size": ..., "overwrite": optional}`)
		return
	}
	size, perr := strconv.ParseInt(string(req.Size), 10, 64)
	if perr != nil {
		if errors.Is(perr, strconv.ErrRange) && !strings.HasPrefix(string(req.Size), "-") {
			fsErr(errKindTooLarge, "files up to 100 MB can be uploaded", http.StatusRequestEntityTooLarge).write(w)
			return
		}
		bad("size must be a whole number of bytes")
		return
	}
	if size < 0 {
		bad("size cannot be negative")
		return
	}
	if size > uploadMaxSize {
		fsErr(errKindTooLarge, "files up to 100 MB can be uploaded", http.StatusRequestEntityTooLarge).write(w)
		return
	}
	overwrite := req.Overwrite != nil && *req.Overwrite

	rel, target, e := s.newEntryTarget(*req.Path)
	if e != nil {
		e.write(w)
		return
	}
	if _, _, e := s.checkUploadTarget(target, overwrite); e != nil {
		e.write(w)
		return
	}

	st := s.uploads
	st.mu.Lock()
	defer st.mu.Unlock()
	if e := s.ensureStore(); e != nil {
		e.write(w)
		return
	}
	s.sweepLocked()
	list, err := s.scanLocked()
	if err != nil {
		mapFsError(err).write(w)
		return
	}
	if len(list) >= uploadMaxUnfinished {
		fsErr(errKindConflict, "too many unfinished uploads ("+strconv.Itoa(uploadMaxUnfinished)+"); finish or cancel one", http.StatusConflict).write(w)
		return
	}

	id := randomHex(16)
	f, err := s.fsRoot.OpenFile(partPath(id), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		mapFsError(err).write(w)
		return
	}
	f.Close()
	data, _ := json.Marshal(uploadRecord{Path: rel, Size: size, Created: st.now().UTC()})
	if err := s.fsRoot.WriteFile(recPath(id), data, 0o600); err != nil {
		s.fsRoot.Remove(partPath(id))
		s.fsRoot.Remove(recPath(id))
		mapFsError(err).write(w)
		return
	}
	writeJSONStatus(w, http.StatusCreated, struct {
		ID       string `json:"id"`
		Received int64  `json:"received"`
	}{id, 0})
}

// --- list and status ---

func (s *Server) handleUploadList(w http.ResponseWriter) {
	st := s.uploads
	st.mu.Lock()
	defer st.mu.Unlock()
	list := []uploadInfo{}
	ok, e := s.storeExists()
	if e != nil {
		e.write(w)
		return
	}
	if ok {
		s.sweepLocked()
		var err error
		if list, err = s.scanLocked(); err != nil {
			mapFsError(err).write(w)
			return
		}
		sort.Slice(list, func(i, j int) bool { return list[i].Updated.After(list[j].Updated) })
	}
	if list == nil {
		list = []uploadInfo{}
	}
	writeJSONStatus(w, http.StatusOK, struct {
		Uploads []uploadInfo `json:"uploads"`
	}{list})
}

func (s *Server) handleUploadStatus(w http.ResponseWriter, id string) {
	rec, e := s.loadUpload(id)
	if e != nil {
		e.write(w)
		return
	}
	info, err := s.fsRoot.Stat(partPath(id))
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			errNoUpload().write(w)
		} else {
			mapFsError(err).write(w)
		}
		return
	}
	writeJSONStatus(w, http.StatusOK, struct {
		Path     string `json:"path"`
		Size     int64  `json:"size"`
		Received int64  `json:"received"`
	}{rec.Path, rec.Size, info.Size()})
}

// --- chunks ---

func (s *Server) handleUploadChunk(w http.ResponseWriter, r *http.Request, id string) {
	rec, e := s.loadUpload(id)
	if e != nil {
		e.write(w)
		return
	}
	tooLarge := fsErr(errKindTooLarge, "a chunk can be at most 8 MiB", http.StatusRequestEntityTooLarge)
	if r.ContentLength > uploadChunkMax {
		tooLarge.write(w)
		return
	}
	offset, perr := strconv.ParseInt(r.URL.Query().Get("offset"), 10, 64)
	if perr != nil || offset < 0 {
		fsErr(errKindBadRequest, "offset must be a non-negative whole number", http.StatusBadRequest).write(w)
		return
	}

	// A body of unknown length is read first, so its size can be checked
	// before anything is written.
	var body io.Reader = r.Body
	length := r.ContentLength
	var readErr error
	if length < 0 {
		var buf []byte
		buf, readErr = io.ReadAll(io.LimitReader(r.Body, uploadChunkMax+1))
		if len(buf) > uploadChunkMax {
			tooLarge.write(w)
			return
		}
		body, length = bytes.NewReader(buf), int64(len(buf))
	}

	l := s.uploads.lockFor(id)
	if !acquire(r.Context(), l) {
		return // the client is gone
	}
	defer release(l)

	f, err := s.fsRoot.OpenFile(partPath(id), os.O_WRONLY, 0)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			errNoUpload().write(w)
		} else {
			mapFsError(err).write(w)
		}
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		mapFsError(err).write(w)
		return
	}
	received := info.Size()
	if offset > received {
		fsErr(errKindConflict, "offset is past the bytes received ("+strconv.FormatInt(received, 10)+")", http.StatusConflict).write(w)
		return
	}
	if offset+length > rec.Size {
		fsErr(errKindBadRequest, "the chunk runs past the size of the upload", http.StatusBadRequest).write(w)
		return
	}

	// The bytes that arrive are kept even when the connection drops.
	n, copyErr := io.Copy(io.NewOffsetWriter(f, offset), io.LimitReader(body, length))
	if copyErr == nil {
		copyErr = readErr
	}
	if copyErr == nil && n < length {
		copyErr = io.ErrUnexpectedEOF
	}
	if err := f.Sync(); err != nil {
		mapFsError(err).write(w)
		return
	}
	if copyErr != nil {
		var pe *fs.PathError
		if errors.As(copyErr, &pe) { // a write failure, not a dropped body
			mapFsError(copyErr).write(w)
			return
		}
		fsErr(errKindBadRequest, "the request body ended early; the bytes that arrived were kept", http.StatusBadRequest).write(w)
		return
	}
	info, err = f.Stat()
	if err != nil {
		mapFsError(err).write(w)
		return
	}
	writeJSONStatus(w, http.StatusOK, struct {
		Received int64 `json:"received"`
	}{info.Size()})
}

// --- finish and cancel ---

type finishReq struct {
	Overwrite *bool `json:"overwrite"`
}

// newFileMode is 0644 with the process umask applied, found by creating and
// removing an empty file (there is no portable way to read the umask).
func (s *Server) newFileMode(id string) os.FileMode {
	name := filepath.Join(uploadsDirRel, id+".mode")
	f, err := s.fsRoot.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return 0o644
	}
	defer s.fsRoot.Remove(name)
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return 0o644
	}
	return info.Mode().Perm()
}

func (s *Server) handleUploadFinish(w http.ResponseWriter, r *http.Request, id string) {
	var req finishReq
	if e := readJSONBody(w, r, &req); e != nil {
		e.write(w)
		return
	}
	overwrite := req.Overwrite != nil && *req.Overwrite
	rec, e := s.loadUpload(id)
	if e != nil {
		e.write(w)
		return
	}
	l := s.uploads.lockFor(id)
	if !acquire(r.Context(), l) {
		return
	}
	defer release(l)

	info, err := s.fsRoot.Stat(partPath(id))
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			errNoUpload().write(w)
		} else {
			mapFsError(err).write(w)
		}
		return
	}
	if info.Size() != rec.Size {
		fsErr(errKindConflict, "the upload is not complete ("+strconv.FormatInt(info.Size(), 10)+" of "+strconv.FormatInt(rec.Size, 10)+" bytes)", http.StatusConflict).write(w)
		return
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	rel, target, e := s.newEntryTarget(rec.Path)
	if e != nil {
		e.write(w)
		return
	}
	perm, replacing, e := s.checkUploadTarget(target, overwrite)
	if e != nil {
		e.write(w)
		return
	}
	if !replacing {
		perm = s.newFileMode(id)
	}
	if err := s.fsRoot.Chmod(partPath(id), perm); err != nil {
		mapFsError(err).write(w)
		return
	}
	err = uploadRename(s.fsRoot, partPath(id), target)
	if errors.Is(err, syscall.EXDEV) {
		err = s.copyIntoPlace(id, target, perm)
	}
	if err != nil {
		mapFsError(err).write(w) // the upload is kept so the client can retry
		return
	}
	s.fsRoot.Remove(recPath(id))
	s.uploads.forget(id)
	writeJSONStatus(w, http.StatusOK, struct {
		Path string `json:"path"`
	}{rel})
}

// copyIntoPlace is the finish for a target on another file system: copy into
// a temporary file next to the target, sync, rename it into place.
func (s *Server) copyIntoPlace(id, target string, perm os.FileMode) error {
	src, err := s.fsRoot.Open(partPath(id))
	if err != nil {
		return err
	}
	defer src.Close()
	dir, base := filepath.Split(target)
	tmp := filepath.Join(dir, "."+base+".explorer-"+randomHex(4)+".tmp")
	dst, err := s.fsRoot.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	done := false
	defer func() {
		if !done {
			dst.Close()
			s.fsRoot.Remove(tmp)
		}
	}()
	if _, err := io.Copy(dst, src); err != nil {
		return err
	}
	if err := dst.Sync(); err != nil {
		return err
	}
	if err := dst.Chmod(perm); err != nil {
		return err
	}
	if err := dst.Close(); err != nil {
		return err
	}
	if err := s.fsRoot.Rename(tmp, target); err != nil {
		return err
	}
	done = true
	s.fsRoot.Remove(partPath(id))
	return nil
}

func (s *Server) handleUploadCancel(w http.ResponseWriter, r *http.Request, id string) {
	_, errPart := s.fsRoot.Lstat(partPath(id))
	_, errRec := s.fsRoot.Lstat(recPath(id))
	if errPart != nil && errRec != nil {
		errNoUpload().write(w)
		return
	}
	l := s.uploads.lockFor(id)
	if !acquire(r.Context(), l) {
		return
	}
	defer release(l)
	s.removeUpload(id)
	w.WriteHeader(http.StatusNoContent)
}
