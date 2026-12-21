package server_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/anantadwi13/explorer/internal/server"
)

// newUploadServer is a write-mode server on a fresh test root.
func newUploadServer(t *testing.T, opts ...server.Option) (*server.Server, string, *http.Cookie) {
	t.Helper()
	root := makeTestRoot(t)
	return newUploadServerAt(t, root, opts...)
}

func newUploadServerAt(t *testing.T, root string, opts ...server.Option) (*server.Server, string, *http.Cookie) {
	t.Helper()
	all := append([]server.Option{server.WithPassword(testPassword), server.WithFailDelay(0), server.WithWrite()}, opts...)
	srv := server.New(root, all...)
	t.Cleanup(func() { srv.Close() })
	return srv, root, login(t, srv, testPassword)
}

func startBody(path string, size int, overwrite bool) string {
	return fmt.Sprintf(`{"path":%q,"size":%d,"overwrite":%v}`, path, size, overwrite)
}

// startUp starts an upload and returns its id.
func startUp(t *testing.T, srv http.Handler, c *http.Cookie, path string, size int) string {
	t.Helper()
	w := post(srv, c, "/api/upload", startBody(path, size, false))
	if w.Code != 201 {
		t.Fatalf("start %s: %d %s", path, w.Code, w.Body.String())
	}
	var resp struct {
		ID       string `json:"id"`
		Received int64  `json:"received"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if !regexp.MustCompile(`^[0-9a-f]{32}$`).MatchString(resp.ID) || resp.Received != 0 {
		t.Fatalf("bad start answer: %s", w.Body.String())
	}
	return resp.ID
}

func chunk(srv http.Handler, c *http.Cookie, id string, offset int, data string) *httptest.ResponseRecorder {
	return do(srv, "PUT", fmt.Sprintf("/api/upload/%s?offset=%d", id, offset), data, nil, c)
}

func assertReceived(t *testing.T, w *httptest.ResponseRecorder, want int) {
	t.Helper()
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != fmt.Sprintf(`{"received":%d}`, want) {
		t.Fatalf("got %d %s, want received %d", w.Code, w.Body.String(), want)
	}
}

func statusOf(srv http.Handler, c *http.Cookie, id string) *httptest.ResponseRecorder {
	return do(srv, "GET", "/api/upload/"+id, "", nil, c)
}

func finish(srv http.Handler, c *http.Cookie, id, body string) *httptest.ResponseRecorder {
	return post(srv, c, "/api/upload/"+id+"/finish", body)
}

// uploadFull starts and completes an upload of data to path.
func uploadFull(t *testing.T, srv http.Handler, c *http.Cookie, path, data string) string {
	t.Helper()
	id := startUp(t, srv, c, path, len(data))
	assertReceived(t, chunk(srv, c, id, 0, data), len(data))
	return id
}

func uploadsPath(root string) string { return filepath.Join(root, ".explorer", "uploads") }

func listUploads(t *testing.T, srv http.Handler, c *http.Cookie) []map[string]any {
	t.Helper()
	w := do(srv, "GET", "/api/upload", "", nil, c)
	if w.Code != 200 {
		t.Fatalf("list: %d %s", w.Code, w.Body.String())
	}
	var resp struct {
		Uploads []map[string]any `json:"uploads"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.Uploads == nil {
		t.Fatalf("uploads is null: %s", w.Body.String())
	}
	return resp.Uploads
}

func ageUpload(t *testing.T, root, id string, age time.Duration) {
	t.Helper()
	when := time.Now().Add(-age)
	if err := os.Chtimes(filepath.Join(uploadsPath(root), id+".part"), when, when); err != nil {
		t.Fatal(err)
	}
}

// --- opt-in, session, origin ---

func TestUploadRefusedWithoutWrite(t *testing.T) {
	srv, root := newTestServer(t)
	id := strings.Repeat("a", 32)
	for _, tc := range []struct{ method, route, body string }{
		{"POST", "/api/upload", `{"path":"a.bin","size":10}`},
		{"GET", "/api/upload", ""},
		{"PUT", "/api/upload/" + id + "?offset=0", "x"},
		{"GET", "/api/upload/" + id, ""},
		{"POST", "/api/upload/" + id + "/finish", `{}`},
		{"POST", "/api/upload/" + id + "/cancel", ""},
		{"DELETE", "/api/upload", ""}, // wrong method: still read_only first
		{"POST", "/api/upload/nonsense", ""},
	} {
		assertStatusKind(t, do(srv, tc.method, tc.route, tc.body, nil), 403, "read_only")
	}
	// before the Origin check
	w := do(srv, "PUT", "/api/upload/"+id+"?offset=0", "x", map[string]string{"Origin": "http://evil.example"})
	assertStatusKind(t, w, 403, "read_only")
	if exists(filepath.Join(root, ".explorer")) {
		t.Error(".explorer was created")
	}
}

func TestUploadNeedsSession(t *testing.T) {
	srv, root, _ := newUploadServer(t)
	id := strings.Repeat("a", 32)
	assertStatusKind(t, do(srv, "PUT", "/api/upload/"+id+"?offset=0", "x", nil), 401, "unauthorized")
	assertStatusKind(t, post(srv, nil, "/api/upload", `{"path":"a.bin","size":1}`), 401, "unauthorized")
	assertStatusKind(t, do(srv, "GET", "/api/upload", "", nil), 401, "unauthorized")
	if exists(filepath.Join(root, ".explorer")) {
		t.Error(".explorer was created")
	}
}

func TestUploadForbiddenOrigin(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 4)
	evil := map[string]string{"Origin": "http://evil.example"}
	assertStatusKind(t, do(srv, "PUT", "/api/upload/"+id+"?offset=0", "abcd", evil, c), 403, "forbidden_origin")
	assertStatusKind(t, do(srv, "POST", "/api/upload", startBody("b.bin", 1, false), evil, c), 403, "forbidden_origin")
	assertStatusKind(t, do(srv, "POST", "/api/upload/"+id+"/cancel", "", evil, c), 403, "forbidden_origin")
	assertReceived(t, statusReceived(t, srv, c, id), 0)
	_ = root
}

// statusReceived turns a status answer into the {"received":n} form.
func statusReceived(t *testing.T, srv http.Handler, c *http.Cookie, id string) *httptest.ResponseRecorder {
	t.Helper()
	w := statusOf(srv, c, id)
	var st struct{ Received int }
	if err := json.Unmarshal(w.Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	out := httptest.NewRecorder()
	out.WriteString(fmt.Sprintf(`{"received":%d}`, st.Received))
	out.Code = w.Code
	return out
}

// --- routes, ids, bodies ---

func TestUploadIDShapeAndMethods(t *testing.T) {
	srv, _, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 4)
	for _, bad := range []string{"short", strings.Repeat("A", 32), strings.Repeat("g", 32), strings.Repeat("a", 33)} {
		assertStatusKind(t, do(srv, "GET", "/api/upload/"+bad, "", nil, c), 404, "not_found")
		assertStatusKind(t, do(srv, "PUT", "/api/upload/"+bad+"?offset=0", "x", nil, c), 404, "not_found")
		assertStatusKind(t, post(srv, c, "/api/upload/"+bad+"/finish", `{}`), 404, "not_found")
		assertStatusKind(t, post(srv, c, "/api/upload/"+bad+"/cancel", ""), 404, "not_found")
	}
	assertStatusKind(t, statusOf(srv, c, strings.Repeat("a", 32)), 404, "not_found")
	assertStatusKind(t, do(srv, "GET", "/api/upload/"+id+"/nonsense", "", nil, c), 404, "not_found")
	for _, tc := range []struct{ method, route string }{
		{"DELETE", "/api/upload"}, {"PUT", "/api/upload"},
		{"POST", "/api/upload/" + id}, {"DELETE", "/api/upload/" + id},
		{"GET", "/api/upload/" + id + "/finish"}, {"PUT", "/api/upload/" + id + "/finish"},
		{"GET", "/api/upload/" + id + "/cancel"}, {"DELETE", "/api/upload/" + id + "/cancel"},
	} {
		assertStatusKind(t, do(srv, tc.method, tc.route, "", nil, c), 405, "bad_request")
	}
}

func TestUploadBodiesRefused(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := uploadFull(t, srv, c, "a.bin", "abcd")
	big := `{"path":"` + strings.Repeat("a", 5000) + `","size":1}`
	for name, tc := range map[string]struct{ route, body string }{
		"start empty":       {"/api/upload", ""},
		"start not json":    {"/api/upload", "path=x"},
		"start no size":     {"/api/upload", `{"path":"x.bin"}`},
		"start null size":   {"/api/upload", `{"path":"x.bin","size":null}`},
		"start no path":     {"/api/upload", `{"size":1}`},
		"start string size": {"/api/upload", `{"path":"x.bin","size":"10"}`},
		"start float size":  {"/api/upload", `{"path":"x.bin","size":1.5}`},
		"start negative":    {"/api/upload", `{"path":"x.bin","size":-1}`},
		"start unknown":     {"/api/upload", `{"path":"x.bin","size":1,"extra":1}`},
		"start oversized":   {"/api/upload", big},
		"start trailing":    {"/api/upload", `{"path":"x.bin","size":1} {}`},
		"finish empty":      {"/api/upload/" + id + "/finish", ""},
		"finish not json":   {"/api/upload/" + id + "/finish", "x"},
		"finish unknown":    {"/api/upload/" + id + "/finish", `{"force":true}`},
		"finish oversized":  {"/api/upload/" + id + "/finish", `{"overwrite":false,"pad":"` + strings.Repeat("a", 5000) + `"}`},
	} {
		t.Run(name, func(t *testing.T) {
			assertStatusKind(t, post(srv, c, tc.route, tc.body), 400, "bad_request")
		})
	}
	if exists(filepath.Join(root, "x.bin")) {
		t.Error("x.bin was created")
	}
	if n := len(listUploads(t, srv, c)); n != 1 {
		t.Errorf("%d uploads, want 1", n)
	}
}

// --- start ---

func TestUploadStart(t *testing.T) {
	srv, root, c := newUploadServer(t)
	os.Mkdir(filepath.Join(root, "photos"), 0o755)
	id := startUp(t, srv, c, "photos/cat.jpg", 3000000)
	if exists(filepath.Join(root, "photos", "cat.jpg")) {
		t.Error("the target exists before the finish")
	}
	if !exists(filepath.Join(uploadsPath(root), id+".part")) || !exists(filepath.Join(uploadsPath(root), id+".json")) {
		t.Error("data file or record missing")
	}
	w := statusOf(srv, c, id)
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"path":"photos/cat.jpg","size":3000000,"received":0}` {
		t.Errorf("%d %s", w.Code, w.Body.String())
	}
}

func TestUploadStartPathIsNormalised(t *testing.T) {
	srv, root, c := newUploadServer(t)
	os.Mkdir(filepath.Join(root, "photos"), 0o755)
	id := startUp(t, srv, c, "/photos/cat.jpg/", 1)
	w := statusOf(srv, c, id)
	if !strings.Contains(w.Body.String(), `"path":"photos/cat.jpg"`) {
		t.Errorf("%s", w.Body.String())
	}
}

func TestUploadTooLarge(t *testing.T) {
	srv, root, c := newUploadServer(t)
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("big.bin", 104857601, false)), 413, "too_large")
	assertStatusKind(t, post(srv, c, "/api/upload", `{"path":"big.bin","size":99999999999999999999999}`), 413, "too_large")
	if exists(filepath.Join(root, ".explorer")) {
		t.Error("an upload store was created")
	}
	// exactly 100 MB is fine
	startUp(t, srv, c, "big.bin", 104857600)
	startUp(t, srv, c, "empty.bin", 0)
}

func TestUploadNameTakenAskedAtStart(t *testing.T) {
	srv, _, c := newUploadServer(t)
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("notes.txt", 5, false)), 409, "exists")
	assertStatusKind(t, post(srv, c, "/api/upload", `{"path":"notes.txt","size":5}`), 409, "exists")
	w := post(srv, c, "/api/upload", startBody("notes.txt", 5, true))
	if w.Code != 201 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
}

func TestUploadNeverOverFolderOrLink(t *testing.T) {
	srv, root, c := newUploadServer(t)
	os.Symlink("notes.txt", filepath.Join(root, "ln.txt"))
	os.Symlink("nowhere", filepath.Join(root, "dangling"))
	for _, p := range []string{"docs", "ln.txt", "link_in.txt", "dangling"} {
		for _, ow := range []bool{true, false} {
			assertStatusKind(t, post(srv, c, "/api/upload", startBody(p, 1, ow)), 400, "not_regular")
		}
	}
	if readFile(t, filepath.Join(root, "notes.txt")) != "plain text" {
		t.Error("notes.txt changed")
	}
	if exists(filepath.Join(root, ".explorer")) {
		t.Error("an upload store was created")
	}
}

func TestUploadTargetRules(t *testing.T) {
	srv, root, c := newUploadServer(t)
	outside := t.TempDir()
	os.Symlink(outside, filepath.Join(root, "outlink"))
	os.Symlink(".git", filepath.Join(root, "gitlink"))
	os.Mkdir(filepath.Join(root, ".git"), 0o755)
	for name, tc := range map[string]struct {
		path   string
		status int
		kind   string
	}{
		".git file":        {".git/hooks/pre-commit", 403, "forbidden_path"},
		".GIT upper":       {".GIT/x", 403, "forbidden_path"},
		"via link to .git": {"gitlink/x", 403, "forbidden_path"},
		"traversal":        {"../x", 400, "outside_root"},
		"absolute":         {"/../x", 400, "outside_root"},
		"parent missing":   {"nodir/x.bin", 404, "not_found"},
		"parent is file":   {"notes.txt/x.bin", 400, "not_regular"},
		"outside link":     {"outlink/x.bin", 400, "outside_root"},
		"empty":            {"", 400, "invalid_name"},
		"dot name":         {"docs/..", 400, "outside_root"},
		"backslash":        {`docs/a\b`, 400, "invalid_name"},
		"long name":        {strings.Repeat("a", 256), 400, "invalid_name"},
		".explorer":        {".explorer/uploads/x", 403, "forbidden_path"},
		".EXPLORER":        {".EXPLORER/x", 403, "forbidden_path"},
		".explorer file":   {".explorer", 403, "forbidden_path"},
	} {
		t.Run(name, func(t *testing.T) {
			assertStatusKind(t, post(srv, c, "/api/upload", startBody(tc.path, 1, false)), tc.status, tc.kind)
		})
	}
	if exists(filepath.Join(root, ".explorer")) {
		t.Error("an upload store was created")
	}
	ents, _ := os.ReadDir(outside)
	if len(ents) != 0 {
		t.Error("something was written outside the root")
	}
	// a deeper .explorer is an ordinary name
	os.MkdirAll(filepath.Join(root, "docs", ".explorer"), 0o755)
	startUp(t, srv, c, "docs/.explorer/a.bin", 1)
}

func TestUploadEleventhRefused(t *testing.T) {
	srv, _, c := newUploadServer(t)
	var ids []string
	for i := 0; i < 10; i++ {
		ids = append(ids, startUp(t, srv, c, fmt.Sprintf("f%d.bin", i), 5))
	}
	w := post(srv, c, "/api/upload", startBody("eleven.bin", 5, false))
	assertStatusKind(t, w, 409, "conflict")
	if !strings.Contains(w.Body.String(), "finish or cancel") {
		t.Errorf("message: %s", w.Body.String())
	}
	if w := post(srv, c, "/api/upload/"+ids[3]+"/cancel", ""); w.Code != 204 {
		t.Fatalf("cancel: %d", w.Code)
	}
	startUp(t, srv, c, "eleven.bin", 5)
	// a finished upload frees its place too
	assertReceived(t, chunk(srv, c, ids[4], 0, "12345"), 5)
	if w := finish(srv, c, ids[4], `{}`); w.Code != 200 {
		t.Fatalf("finish: %d %s", w.Code, w.Body.String())
	}
	startUp(t, srv, c, "twelve.bin", 5)
}

func TestUploadConcurrentStartsRespectTheCap(t *testing.T) {
	srv, _, c := newUploadServer(t)
	var wg sync.WaitGroup
	codes := make(chan int, 25)
	for i := 0; i < 25; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			codes <- post(srv, c, "/api/upload", startBody(fmt.Sprintf("c%d.bin", i), 5, false)).Code
		}()
	}
	wg.Wait()
	close(codes)
	ok := 0
	for code := range codes {
		if code == 201 {
			ok++
		} else if code != 409 {
			t.Errorf("unexpected %d", code)
		}
	}
	if ok != 10 {
		t.Errorf("%d starts succeeded, want 10", ok)
	}
}

// --- chunks ---

func TestUploadChunksInOrder(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 10)
	assertReceived(t, chunk(srv, c, id, 0, "012345"), 6)
	assertReceived(t, chunk(srv, c, id, 6, "6789"), 10)
	if got := readFile(t, filepath.Join(uploadsPath(root), id+".part")); got != "0123456789" {
		t.Errorf("data = %q", got)
	}
}

func TestUploadRepeatedChunkIsHarmless(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 20)
	assertReceived(t, chunk(srv, c, id, 0, "012345"), 6)
	assertReceived(t, chunk(srv, c, id, 0, "012345"), 6)
	// an overlapping chunk extends it
	assertReceived(t, chunk(srv, c, id, 4, "4567"), 8)
	// a shorter repeat does not shrink it
	assertReceived(t, chunk(srv, c, id, 0, "012"), 8)
	if got := readFile(t, filepath.Join(uploadsPath(root), id+".part")); got != "01234567" {
		t.Errorf("data = %q", got)
	}
}

func TestUploadGapRefused(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 20)
	assertReceived(t, chunk(srv, c, id, 0, "012345"), 6)
	assertStatusKind(t, chunk(srv, c, id, 10, "abcd"), 409, "conflict")
	assertReceived(t, statusReceived(t, srv, c, id), 6)
	if got := readFile(t, filepath.Join(uploadsPath(root), id+".part")); got != "012345" {
		t.Errorf("data = %q", got)
	}
}

func TestUploadPastDeclaredSize(t *testing.T) {
	srv, _, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 10)
	assertReceived(t, chunk(srv, c, id, 0, "012345"), 6)
	assertStatusKind(t, chunk(srv, c, id, 6, "abcde"), 400, "bad_request")
	assertReceived(t, statusReceived(t, srv, c, id), 6)
	// an unknown-length body is checked before it is written, too
	req := httptest.NewRequest("PUT", "/api/upload/"+id+"?offset=6", strings.NewReader("abcde"))
	req.ContentLength = -1
	req.AddCookie(c)
	w := httptest.NewRecorder()
	srv.ServeHTTP(w, req)
	assertStatusKind(t, w, 400, "bad_request")
	assertReceived(t, statusReceived(t, srv, c, id), 6)
}

func TestUploadChunkTooLarge(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 20*1024*1024)
	over := strings.Repeat("x", 8*1024*1024+1)
	assertStatusKind(t, chunk(srv, c, id, 0, over), 413, "too_large")
	// without a Content-Length the limit applies as the body is read
	req := httptest.NewRequest("PUT", "/api/upload/"+id+"?offset=0", strings.NewReader(over))
	req.ContentLength = -1
	req.AddCookie(c)
	w := httptest.NewRecorder()
	srv.ServeHTTP(w, req)
	assertStatusKind(t, w, 413, "too_large")
	if fi, _ := os.Stat(filepath.Join(uploadsPath(root), id+".part")); fi.Size() != 0 {
		t.Errorf("%d bytes were appended", fi.Size())
	}
	// exactly 8 MiB is fine
	assertReceived(t, chunk(srv, c, id, 0, over[:8*1024*1024]), 8*1024*1024)
}

func TestUploadChunkOffsetErrors(t *testing.T) {
	srv, _, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 10)
	for _, q := range []string{"", "?offset=", "?offset=-1", "?offset=abc", "?offset=1.5", "?offset=99999999999999999999"} {
		assertStatusKind(t, do(srv, "PUT", "/api/upload/"+id+q, "x", nil, c), 400, "bad_request")
	}
}

func TestUploadChunkUnknownLengthBody(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 10)
	req := httptest.NewRequest("PUT", "/api/upload/"+id+"?offset=0", strings.NewReader("abcdef"))
	req.ContentLength = -1
	req.AddCookie(c)
	w := httptest.NewRecorder()
	srv.ServeHTTP(w, req)
	assertReceived(t, w, 6)
	if got := readFile(t, filepath.Join(uploadsPath(root), id+".part")); got != "abcdef" {
		t.Errorf("data = %q", got)
	}
}

// droppedBody delivers some bytes and then fails, like a lost connection.
type droppedBody struct {
	data []byte
	err  error
}

func (d *droppedBody) Read(p []byte) (int, error) {
	if len(d.data) == 0 {
		return 0, d.err
	}
	n := copy(p, d.data)
	d.data = d.data[n:]
	return n, nil
}

func TestUploadDroppedChunkKeepsBytes(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 20)
	assertReceived(t, chunk(srv, c, id, 0, "0123"), 4)
	req := httptest.NewRequest("PUT", "/api/upload/"+id+"?offset=4", &droppedBody{[]byte("45678"), io.ErrUnexpectedEOF})
	req.ContentLength = 12 // 5 arrived
	req.AddCookie(c)
	w := httptest.NewRecorder()
	srv.ServeHTTP(w, req)
	if w.Code < 400 {
		t.Errorf("a dropped chunk answered %d", w.Code)
	}
	assertReceived(t, statusReceived(t, srv, c, id), 9)
	if got := readFile(t, filepath.Join(uploadsPath(root), id+".part")); got != "012345678" {
		t.Errorf("data = %q", got)
	}
	// the client continues at the offset the server reports
	assertReceived(t, chunk(srv, c, id, 9, "9abcdefghij"), 20)
}

func TestUploadChunkOfUnknownIDOrAfterFinish(t *testing.T) {
	srv, _, c := newUploadServer(t)
	assertStatusKind(t, chunk(srv, c, strings.Repeat("a", 32), 0, "x"), 404, "not_found")
	id := uploadFull(t, srv, c, "a.bin", "abc")
	if w := finish(srv, c, id, `{}`); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	assertStatusKind(t, chunk(srv, c, id, 0, "abc"), 404, "not_found")
	assertStatusKind(t, statusOf(srv, c, id), 404, "not_found")
}

func TestUploadConcurrentChunksOfOneUpload(t *testing.T) {
	srv, root, c := newUploadServer(t)
	data := strings.Repeat("0123456789", 1000)
	id := startUp(t, srv, c, "a.bin", len(data))
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() { // the same chunk, sent again and again
			defer wg.Done()
			if w := chunk(srv, c, id, 0, data); w.Code != 200 {
				t.Errorf("%d %s", w.Code, w.Body.String())
			}
		}()
	}
	wg.Wait()
	if got := readFile(t, filepath.Join(uploadsPath(root), id+".part")); got != data {
		t.Error("data differs")
	}
}

func TestUploadResumeAfterRestart(t *testing.T) {
	root := makeTestRoot(t)
	srv, _, c := newUploadServerAt(t, root)
	data := strings.Repeat("x", 4*1024*1024)
	id := startUp(t, srv, c, "a.bin", len(data)+10)
	assertReceived(t, chunk(srv, c, id, 0, data), 4194304)
	srv.Close()

	srv2, _, c2 := newUploadServerAt(t, root)
	w := statusOf(srv2, c2, id)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"received":4194304`) {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	assertReceived(t, chunk(srv2, c2, id, 4194304, "0123456789"), 4194314)
	if w := finish(srv2, c2, id, `{}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if got := readFile(t, filepath.Join(root, "a.bin")); got != data+"0123456789" {
		t.Error("content differs")
	}
}

// --- finish and cancel ---

func TestUploadFinish(t *testing.T) {
	srv, root, c := newUploadServer(t)
	os.Mkdir(filepath.Join(root, "notes"), 0o755)
	id := uploadFull(t, srv, c, "notes/a.bin", "0123456789")
	w := finish(srv, c, id, `{}`)
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"path":"notes/a.bin"}` {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if got := readFile(t, filepath.Join(root, "notes", "a.bin")); got != "0123456789" {
		t.Errorf("content = %q", got)
	}
	assertStatusKind(t, statusOf(srv, c, id), 404, "not_found")
	for _, ext := range []string{".part", ".json"} {
		if exists(filepath.Join(uploadsPath(root), id+ext)) {
			t.Errorf("%s left behind", ext)
		}
	}
	// the new file has mode 0644 subject to the umask
	probe := filepath.Join(t.TempDir(), "probe")
	os.WriteFile(probe, nil, 0o644)
	pi, _ := os.Stat(probe)
	fi, _ := os.Stat(filepath.Join(root, "notes", "a.bin"))
	if fi.Mode().Perm() != pi.Mode().Perm() {
		t.Errorf("mode = %v, want %v", fi.Mode().Perm(), pi.Mode().Perm())
	}
	assertNoTempFiles(t, root)
}

func TestUploadFinishEmptyFile(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := startUp(t, srv, c, "empty.bin", 0)
	if w := finish(srv, c, id, `{}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	fi, err := os.Stat(filepath.Join(root, "empty.bin"))
	if err != nil || fi.Size() != 0 {
		t.Errorf("%v %v", fi, err)
	}
}

func TestUploadFinishTooEarly(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := startUp(t, srv, c, "a.bin", 10)
	assertReceived(t, chunk(srv, c, id, 0, "012345"), 6)
	assertStatusKind(t, finish(srv, c, id, `{}`), 409, "conflict")
	if exists(filepath.Join(root, "a.bin")) {
		t.Error("the target exists")
	}
	assertReceived(t, statusReceived(t, srv, c, id), 6)
}

func TestUploadNameTakenDuringUpload(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := uploadFull(t, srv, c, "a.bin", "uploaded")
	os.WriteFile(filepath.Join(root, "a.bin"), []byte("someone else"), 0o644)
	assertStatusKind(t, finish(srv, c, id, `{"overwrite":false}`), 409, "exists")
	assertStatusKind(t, finish(srv, c, id, `{}`), 409, "exists")
	if readFile(t, filepath.Join(root, "a.bin")) != "someone else" {
		t.Error("the file was replaced")
	}
	// the start's overwrite is only a promise for the start
	assertStatusKind(t, finish(srv, c, id, `{}`), 409, "exists")
	if w := finish(srv, c, id, `{"overwrite":true}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if readFile(t, filepath.Join(root, "a.bin")) != "uploaded" {
		t.Error("the file was not replaced")
	}
}

func TestUploadStartOverwriteDoesNotCarryToFinish(t *testing.T) {
	srv, root, c := newUploadServer(t)
	w := post(srv, c, "/api/upload", startBody("notes.txt", 3, true))
	var r struct{ ID string }
	json.Unmarshal(w.Body.Bytes(), &r)
	assertReceived(t, chunk(srv, c, r.ID, 0, "new"), 3)
	assertStatusKind(t, finish(srv, c, r.ID, `{}`), 409, "exists")
	if readFile(t, filepath.Join(root, "notes.txt")) != "plain text" {
		t.Error("notes.txt changed")
	}
}

func TestUploadReplaceKeepsPermissions(t *testing.T) {
	srv, root, c := newUploadServer(t)
	run := filepath.Join(root, "run.sh")
	os.WriteFile(run, []byte("#!/bin/sh\n"), 0o755)
	os.Chmod(run, 0o755)
	w := post(srv, c, "/api/upload", startBody("run.sh", 8, true))
	var r struct{ ID string }
	json.Unmarshal(w.Body.Bytes(), &r)
	assertReceived(t, chunk(srv, c, r.ID, 0, "echo hi\n"), 8)
	if w := finish(srv, c, r.ID, `{"overwrite":true}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	fi, _ := os.Stat(run)
	if readFile(t, run) != "echo hi\n" || fi.Mode().Perm() != 0o755 {
		t.Errorf("content %q mode %v", readFile(t, run), fi.Mode().Perm())
	}
}

func TestUploadFinishRechecksTarget(t *testing.T) {
	srv, root, c := newUploadServer(t)
	// a folder appears at the target during the upload
	id := uploadFull(t, srv, c, "later", "abc")
	os.Mkdir(filepath.Join(root, "later"), 0o755)
	assertStatusKind(t, finish(srv, c, id, `{"overwrite":true}`), 400, "not_regular")
	assertStatusKind(t, finish(srv, c, id, `{}`), 400, "not_regular")
	// a symlink appears
	os.Remove(filepath.Join(root, "later"))
	os.Symlink("notes.txt", filepath.Join(root, "later"))
	assertStatusKind(t, finish(srv, c, id, `{"overwrite":true}`), 400, "not_regular")
	if readFile(t, filepath.Join(root, "notes.txt")) != "plain text" {
		t.Error("notes.txt changed through the link")
	}
	// the upload is kept; once the way is clear the retry works
	assertReceived(t, statusReceived(t, srv, c, id), 3)
	os.Remove(filepath.Join(root, "later"))
	if w := finish(srv, c, id, `{}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	// the parent disappears
	os.Mkdir(filepath.Join(root, "gone"), 0o755)
	id = uploadFull(t, srv, c, "gone/x.bin", "abc")
	os.Remove(filepath.Join(root, "gone"))
	assertStatusKind(t, finish(srv, c, id, `{}`), 404, "not_found")
	assertReceived(t, statusReceived(t, srv, c, id), 3)
}

func TestUploadFinishAcrossFileSystems(t *testing.T) {
	srv, root, c := newUploadServer(t)
	run := filepath.Join(root, "run.sh")
	os.WriteFile(run, []byte("old"), 0o755)
	os.Chmod(run, 0o755)
	restore := server.SetUploadRename(func(r *os.Root, o, n string) error {
		return &os.LinkError{Op: "rename", Old: o, New: n, Err: syscall.EXDEV}
	})
	defer restore()

	id := uploadFull(t, srv, c, "fresh.bin", "0123456789")
	if w := finish(srv, c, id, `{}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if readFile(t, filepath.Join(root, "fresh.bin")) != "0123456789" {
		t.Error("content differs")
	}
	w := post(srv, c, "/api/upload", startBody("run.sh", 3, true))
	var r struct{ ID string }
	json.Unmarshal(w.Body.Bytes(), &r)
	assertReceived(t, chunk(srv, c, r.ID, 0, "new"), 3)
	if w := finish(srv, c, r.ID, `{"overwrite":true}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	fi, _ := os.Stat(run)
	if readFile(t, run) != "new" || fi.Mode().Perm() != 0o755 {
		t.Errorf("content %q mode %v", readFile(t, run), fi.Mode().Perm())
	}
	for _, id := range []string{id, r.ID} {
		for _, ext := range []string{".part", ".json"} {
			if exists(filepath.Join(uploadsPath(root), id+ext)) {
				t.Errorf("%s%s left behind", id, ext)
			}
		}
	}
	assertNoTempFiles(t, root)
}

func TestUploadFinishFailureKeepsUpload(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := uploadFull(t, srv, c, "a.bin", "abc")
	restore := server.SetUploadRename(func(r *os.Root, o, n string) error { return errors.New("disk on fire") })
	assertStatusKind(t, finish(srv, c, id, `{}`), 500, "internal_error")
	restore()
	if exists(filepath.Join(root, "a.bin")) {
		t.Error("a.bin exists")
	}
	if w := finish(srv, c, id, `{}`); w.Code != 200 {
		t.Fatalf("retry: %d %s", w.Code, w.Body.String())
	}
}

func TestUploadFinishAndCreateRace(t *testing.T) {
	srv, root, c := newUploadServer(t)
	for i := 0; i < 15; i++ {
		name := fmt.Sprintf("same%d.txt", i)
		id := uploadFull(t, srv, c, name, "uploaded")
		var wg sync.WaitGroup
		var fin, cre *httptest.ResponseRecorder
		wg.Add(2)
		go func() { defer wg.Done(); fin = finish(srv, c, id, `{"overwrite":false}`) }()
		go func() { defer wg.Done(); cre = post(srv, c, "/api/create", jsonBody("path", name, "type", "file")) }()
		wg.Wait()
		switch {
		case fin.Code == 200 && cre.Code == 409:
			assertStatusKind(t, cre, 409, "exists")
			if readFile(t, filepath.Join(root, name)) != "uploaded" {
				t.Errorf("%s: wrong content", name)
			}
		case cre.Code == 201 && fin.Code == 409:
			assertStatusKind(t, fin, 409, "exists")
			if readFile(t, filepath.Join(root, name)) != "" {
				t.Errorf("%s: wrong content", name)
			}
			assertReceived(t, statusReceived(t, srv, c, id), 8)
			post(srv, c, "/api/upload/"+id+"/cancel", "")
		default:
			t.Fatalf("%s: finish %d create %d", name, fin.Code, cre.Code)
		}
	}
}

func TestUploadCancel(t *testing.T) {
	srv, root, c := newUploadServer(t)
	id := uploadFull(t, srv, c, "a.bin", "abc")
	w := post(srv, c, "/api/upload/"+id+"/cancel", "")
	if w.Code != 204 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	for _, ext := range []string{".part", ".json"} {
		if exists(filepath.Join(uploadsPath(root), id+ext)) {
			t.Errorf("%s left behind", ext)
		}
	}
	assertStatusKind(t, post(srv, c, "/api/upload/"+id+"/cancel", ""), 404, "not_found")
	assertStatusKind(t, finish(srv, c, id, `{}`), 404, "not_found")
	if exists(filepath.Join(root, "a.bin")) {
		t.Error("a.bin exists")
	}
}

// --- listing ---

func TestUploadListOrderedByProgress(t *testing.T) {
	srv, root, c := newUploadServer(t)
	os.Mkdir(filepath.Join(root, "photos"), 0o755)
	a := startUp(t, srv, c, "photos/trip.mp4", 100)
	b := startUp(t, srv, c, "docs/scan.pdf", 50)
	assertReceived(t, chunk(srv, c, a, 0, "0123456789"), 10)
	assertReceived(t, chunk(srv, c, b, 0, "01234"), 5)
	ageUpload(t, root, a, 3*time.Hour)
	ageUpload(t, root, b, 20*time.Hour)
	list := listUploads(t, srv, c)
	if len(list) != 2 {
		t.Fatalf("%v", list)
	}
	if list[0]["path"] != "photos/trip.mp4" || list[0]["size"] != float64(100) || list[0]["received"] != float64(10) || list[0]["id"] != a {
		t.Errorf("first: %v", list[0])
	}
	if list[1]["path"] != "docs/scan.pdf" || list[1]["received"] != float64(5) {
		t.Errorf("second: %v", list[1])
	}
	for _, e := range list {
		if _, err := time.Parse(time.RFC3339, e["updated"].(string)); err != nil {
			t.Errorf("updated: %v", e["updated"])
		}
	}
	// more progress moves one to the front
	assertReceived(t, chunk(srv, c, b, 5, "56789"), 10)
	if list = listUploads(t, srv, c); list[0]["id"] != b {
		t.Errorf("order after progress: %v", list)
	}
}

func TestUploadListNoStore(t *testing.T) {
	srv, root, c := newUploadServer(t)
	w := do(srv, "GET", "/api/upload", "", nil, c)
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"uploads":[]}` {
		t.Errorf("%d %s", w.Code, w.Body.String())
	}
	if exists(filepath.Join(root, ".explorer")) {
		t.Error(".explorer was created")
	}
}

func TestUploadListIgnoresStrayFilesAndFinished(t *testing.T) {
	srv, root, c := newUploadServer(t)
	startUp(t, srv, c, "a.bin", 5)
	os.WriteFile(filepath.Join(uploadsPath(root), "stray.txt"), []byte("x"), 0o600)
	os.WriteFile(filepath.Join(uploadsPath(root), strings.Repeat("b", 32)+".part"), []byte("x"), 0o600)
	os.WriteFile(filepath.Join(uploadsPath(root), strings.Repeat("c", 32)+".json"), []byte("{broken"), 0o600)
	if n := len(listUploads(t, srv, c)); n != 1 {
		t.Errorf("%d uploads", n)
	}
}

// --- store ---

func TestUploadStoreCreatedOnFirstUpload(t *testing.T) {
	srv, root, c := newUploadServer(t)
	if exists(filepath.Join(root, ".explorer")) {
		t.Fatal(".explorer exists before an upload")
	}
	id := startUp(t, srv, c, "a.bin", 3)
	assertReceived(t, chunk(srv, c, id, 0, "abc"), 3)
	for _, d := range []string{filepath.Join(root, ".explorer"), uploadsPath(root)} {
		fi, err := os.Stat(d)
		if err != nil || !fi.IsDir() || fi.Mode().Perm() != 0o700 {
			t.Errorf("%s: %v %v", d, fi, err)
		}
	}
	if got := readFile(t, filepath.Join(root, ".explorer", ".gitignore")); got != "*\n" {
		t.Errorf(".gitignore = %q", got)
	}
	for _, ext := range []string{".part", ".json"} {
		fi, err := os.Stat(filepath.Join(uploadsPath(root), id+ext))
		if err != nil || fi.Mode().Perm() != 0o600 {
			t.Errorf("%s: %v %v", ext, fi, err)
		}
	}
	// the folder and .gitignore stay when no upload is left
	post(srv, c, "/api/upload/"+id+"/cancel", "")
	if !exists(filepath.Join(root, ".explorer", ".gitignore")) || !exists(uploadsPath(root)) {
		t.Error("the store was removed")
	}
	// an existing .gitignore is not rewritten
	os.WriteFile(filepath.Join(root, ".explorer", ".gitignore"), []byte("custom\n"), 0o644)
	startUp(t, srv, c, "b.bin", 3)
	if got := readFile(t, filepath.Join(root, ".explorer", ".gitignore")); got != "custom\n" {
		t.Errorf(".gitignore = %q", got)
	}
}

func TestUploadStoreIgnoredByGit(t *testing.T) {
	if _, err := os.Stat("/usr/bin/git"); err != nil {
		t.Skip("git not installed")
	}
	srv, root, c := newUploadServer(t)
	startUp(t, srv, c, "a.bin", 3)
	run := func(args ...string) string {
		cmd := exec.Command("git", args...)
		cmd.Dir = root
		out, _ := cmd.CombinedOutput()
		return string(out)
	}
	run("init", "-q")
	if out := run("status", "--porcelain"); strings.Contains(out, ".explorer") {
		t.Errorf("git sees .explorer:\n%s", out)
	}
}

func TestUploadSymlinkedStoreRefused(t *testing.T) {
	srv, root, c := newUploadServer(t)
	other := t.TempDir()
	os.Symlink(other, filepath.Join(root, ".explorer"))
	w := post(srv, c, "/api/upload", startBody("a.bin", 3, false))
	assertStatusKind(t, w, 500, "internal_error")
	if !strings.Contains(w.Body.String(), ".explorer") {
		t.Errorf("message does not name the folder: %s", w.Body.String())
	}
	if ents, _ := os.ReadDir(other); len(ents) != 0 {
		t.Errorf("wrote into the symlink target: %v", ents)
	}
	// the list says the same instead of pretending there is nothing
	assertStatusKind(t, do(srv, "GET", "/api/upload", "", nil, c), 500, "internal_error")
}

func TestUploadSymlinkedUploadsFolderAndFileRefused(t *testing.T) {
	srv, root, c := newUploadServer(t)
	other := t.TempDir()
	os.Mkdir(filepath.Join(root, ".explorer"), 0o700)
	os.Symlink(other, filepath.Join(root, ".explorer", "uploads"))
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("a.bin", 3, false)), 500, "internal_error")
	if ents, _ := os.ReadDir(other); len(ents) != 0 {
		t.Errorf("wrote into the symlink target: %v", ents)
	}
	os.Remove(filepath.Join(root, ".explorer", "uploads"))
	os.WriteFile(filepath.Join(root, ".explorer", "uploads"), []byte("x"), 0o600)
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("a.bin", 3, false)), 500, "internal_error")
	os.RemoveAll(filepath.Join(root, ".explorer"))
	os.WriteFile(filepath.Join(root, ".explorer"), []byte("x"), 0o600)
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("a.bin", 3, false)), 500, "internal_error")
}

// --- expiry ---

func TestUploadAbandonedRemovedOnStart(t *testing.T) {
	root := makeTestRoot(t)
	srv, _, c := newUploadServerAt(t, root)
	old := startUp(t, srv, c, "old.bin", 5)
	fresh := startUp(t, srv, c, "fresh.bin", 5)
	slow := startUp(t, srv, c, "slow.bin", 5)
	assertReceived(t, chunk(srv, c, slow, 0, "abc"), 3)
	ageUpload(t, root, old, 25*time.Hour)
	ageUpload(t, root, slow, time.Hour)
	// the record of the slow one is older than a day; the data file counts
	long := time.Now().Add(-30 * time.Hour)
	os.Chtimes(filepath.Join(uploadsPath(root), slow+".json"), long, long)
	stray := filepath.Join(uploadsPath(root), "stray.txt")
	os.WriteFile(stray, []byte("x"), 0o600)
	os.Chtimes(stray, long, long)
	freshStray := filepath.Join(uploadsPath(root), "fresh-stray.txt")
	os.WriteFile(freshStray, []byte("x"), 0o600)
	srv.Close()

	srv2, _, c2 := newUploadServerAt(t, root)
	assertStatusKind(t, statusOf(srv2, c2, old), 404, "not_found")
	for _, id := range []string{fresh, slow} {
		if w := statusOf(srv2, c2, id); w.Code != 200 {
			t.Errorf("%s: %d", id, w.Code)
		}
	}
	if exists(filepath.Join(uploadsPath(root), old+".json")) || exists(stray) {
		t.Error("expired files are still there")
	}
	if !exists(freshStray) {
		t.Error("a recent stray file was removed")
	}
	if !exists(filepath.Join(root, ".explorer", ".gitignore")) {
		t.Error(".gitignore was removed")
	}
}

func TestUploadExpiryDoesNotCreateStore(t *testing.T) {
	root := makeTestRoot(t)
	srv, _, c := newUploadServerAt(t, root, server.WithSweepInterval(5*time.Millisecond))
	time.Sleep(40 * time.Millisecond)
	listUploads(t, srv, c)
	if exists(filepath.Join(root, ".explorer")) {
		t.Error(".explorer was created")
	}
}

func TestUploadHourlySweepWithInjectedClock(t *testing.T) {
	var mu sync.Mutex
	now := time.Now()
	clock := func() time.Time { mu.Lock(); defer mu.Unlock(); return now }
	root := makeTestRoot(t)
	srv, _, c := newUploadServerAt(t, root, server.WithUploadClock(clock), server.WithSweepInterval(10*time.Millisecond))
	id := startUp(t, srv, c, "a.bin", 5)
	time.Sleep(60 * time.Millisecond)
	if w := statusOf(srv, c, id); w.Code != 200 {
		t.Fatalf("removed too early: %d", w.Code)
	}
	mu.Lock()
	now = now.Add(25 * time.Hour)
	mu.Unlock()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if statusOf(srv, c, id).Code == 404 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Error("the periodic sweep did not remove the upload")
}

func TestUploadSweepStopsOnClose(t *testing.T) {
	root := makeTestRoot(t)
	srv := server.New(root, server.WithPassword(testPassword), server.WithWrite(), server.WithSweepInterval(time.Millisecond))
	done := make(chan struct{})
	go func() { srv.Close(); close(done) }()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("Close did not return")
	}
	srv.Close() // twice is fine
}

func TestUploadNotExpiredWhileAChunkIsBeingAppended(t *testing.T) {
	// The clock says everything is a day old, and the sweep runs constantly;
	// an upload with a chunk in flight must survive.
	clock := func() time.Time { return time.Now().Add(48 * time.Hour) }
	root := makeTestRoot(t)
	srv, _, c := newUploadServerAt(t, root, server.WithUploadClock(clock), server.WithSweepInterval(2*time.Millisecond))
	id := startUp(t, srv, c, "a.bin", 10)

	pr, pw := io.Pipe()
	req := httptest.NewRequest("PUT", "/api/upload/"+id+"?offset=0", pr)
	req.ContentLength = 10
	req.AddCookie(c)
	w := httptest.NewRecorder()
	done := make(chan struct{})
	go func() { srv.ServeHTTP(w, req); close(done) }()
	pw.Write([]byte("01234"))
	time.Sleep(100 * time.Millisecond) // many sweeps
	if !exists(filepath.Join(uploadsPath(root), id+".part")) {
		t.Fatal("the upload was removed while a chunk was arriving")
	}
	pw.Write([]byte("56789"))
	pw.Close()
	<-done
	assertReceived(t, w, 10)
}

// --- check order (design decision 8) ---

func TestUploadCheckOrder(t *testing.T) {
	srv, root, c := newUploadServer(t)
	// Origin before session
	w := do(srv, "POST", "/api/upload", "garbage", map[string]string{"Origin": "http://evil.example"})
	assertStatusKind(t, w, 403, "forbidden_origin")
	// session before the body
	assertStatusKind(t, post(srv, nil, "/api/upload", "garbage"), 401, "unauthorized")
	// body shape before size and path
	assertStatusKind(t, post(srv, c, "/api/upload", `{"path":"../x"}`), 400, "bad_request")
	// size before the path
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("../x", 104857601, false)), 413, "too_large")
	// path syntax before .git and .explorer
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("../.git/x", 1, false)), 400, "outside_root")
	// .git and .explorer on the request path before name rules and parents
	assertStatusKind(t, post(srv, c, "/api/upload", startBody(".git/nodir/a\\b", 1, false)), 403, "forbidden_path")
	assertStatusKind(t, post(srv, c, "/api/upload", startBody(".explorer/nodir/a\\b", 1, false)), 403, "forbidden_path")
	// name rules before parent resolution
	assertStatusKind(t, post(srv, c, "/api/upload", startBody(`nodir/a\b`, 1, false)), 400, "invalid_name")
	// parent resolution before the existence of the target
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("nodir/x", 1, false)), 404, "not_found")
	// existence before the cap
	for i := 0; i < 10; i++ {
		startUp(t, srv, c, fmt.Sprintf("f%d.bin", i), 3)
	}
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("notes.txt", 1, false)), 409, "exists")
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("docs", 1, true)), 400, "not_regular")
	assertStatusKind(t, post(srv, c, "/api/upload", startBody("new.bin", 1, false)), 409, "conflict")

	list := listUploads(t, srv, c)
	id := list[0]["id"].(string)
	// chunks: unknown id before the size limit, size limit before the offset
	big := strings.Repeat("x", 8*1024*1024+1)
	assertStatusKind(t, chunk(srv, c, strings.Repeat("a", 32), -1, big), 404, "not_found")
	assertStatusKind(t, do(srv, "PUT", "/api/upload/"+id+"?offset=bad", big, nil, c), 413, "too_large")
	// offset syntax before the gap check; the gap before the declared size
	assertStatusKind(t, do(srv, "PUT", "/api/upload/"+id+"?offset=x", "ab", nil, c), 400, "bad_request")
	assertStatusKind(t, chunk(srv, c, id, 50, "ab"), 409, "conflict")
	assertStatusKind(t, chunk(srv, c, id, 0, "abcdef"), 400, "bad_request")
	// finish: unknown id before the body is judged complete; incomplete before the target
	assertStatusKind(t, finish(srv, c, strings.Repeat("a", 32), `{}`), 404, "not_found")
	assertStatusKind(t, finish(srv, c, id, `{}`), 409, "conflict")
	_ = root
}
