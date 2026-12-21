package server_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/anantadwi13/explorer/internal/server"
)

const testPassword = "s3cret-long-phrase"

func newAuthServer(t *testing.T) (*server.Server, string) {
	t.Helper()
	root := makeTestRoot(t)
	return server.New(root, server.WithPassword(testPassword), server.WithFailDelay(0)), root
}

func do(srv http.Handler, method, target string, body string, hdr map[string]string, cookies ...*http.Cookie) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	for k, v := range hdr {
		if strings.EqualFold(k, "Host") {
			req.Host = v
			continue
		}
		req.Header.Set(k, v)
	}
	for _, c := range cookies {
		req.AddCookie(c)
	}
	w := httptest.NewRecorder()
	srv.ServeHTTP(w, req)
	return w
}

func login(t *testing.T, srv http.Handler, pw string) *http.Cookie {
	t.Helper()
	w := do(srv, http.MethodPost, "/api/login", `{"password":"`+pw+`"}`, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("login: %d %s", w.Code, w.Body.String())
	}
	for _, c := range w.Result().Cookies() {
		if c.Name == "explorer_session" {
			return c
		}
	}
	t.Fatal("no session cookie")
	return nil
}

func TestNoPasswordNoGate(t *testing.T) {
	srv, _ := newTestServer(t)
	if w := do(srv, http.MethodGet, "/api/tree?path=", "", nil); w.Code != 200 {
		t.Errorf("tree: %d", w.Code)
	}
	w := do(srv, http.MethodPost, "/api/login", `{"password":"x"}`, nil)
	if w.Code != 404 {
		t.Errorf("login without password: %d", w.Code)
	}
	assertErrorKind(t, w.Body.String(), "not_found")
}

func TestEmptyPasswordCountsAsUnset(t *testing.T) {
	srv := server.New(makeTestRoot(t), server.WithPassword(""))
	if w := do(srv, http.MethodGet, "/api/tree?path=", "", nil); w.Code != 200 {
		t.Errorf("tree: %d", w.Code)
	}
}

func TestPasswordGatesAPIAndRaw(t *testing.T) {
	srv, _ := newAuthServer(t)
	for _, p := range []string{
		"/api/tree?path=", "/api/meta?path=readme.md", "/api/git/commits",
		"/api/does-not-exist", "/api/", "/raw/readme.md", "/raw/readme.md?ref=main",
		"/api/../api/tree", "//api/tree",
	} {
		w := do(srv, http.MethodGet, p, "", nil)
		if w.Code != http.StatusUnauthorized {
			t.Errorf("%s: want 401, got %d", p, w.Code)
			continue
		}
		assertErrorKind(t, w.Body.String(), "unauthorized")
		if strings.Contains(w.Body.String(), "# Hello") {
			t.Errorf("%s leaked file bytes", p)
		}
	}
	// Other methods on gated paths are gated too.
	if w := do(srv, http.MethodPost, "/api/tree", "", nil); w.Code != 401 {
		t.Errorf("POST /api/tree: %d", w.Code)
	}
}

func TestPasswordSPAShellPublic(t *testing.T) {
	srv, _ := newAuthServer(t)
	for _, p := range []string{"/", "/view/notes/todo.md", "/git/commits", "/login"} {
		w := do(srv, http.MethodGet, p, "", nil)
		if w.Code != 200 {
			t.Errorf("%s: want 200, got %d", p, w.Code)
		}
	}
}

func TestSessionGrantsAccess(t *testing.T) {
	srv, _ := newAuthServer(t)
	c := login(t, srv, testPassword)
	for _, p := range []string{"/api/tree?path=", "/raw/readme.md"} {
		if w := do(srv, http.MethodGet, p, "", nil, c); w.Code != 200 {
			t.Errorf("%s with session: %d", p, w.Code)
		}
	}
	if w := do(srv, http.MethodGet, "/api/does-not-exist", "", nil, c); w.Code == 401 {
		t.Error("valid session must pass the gate on unknown API paths")
	}
}

func TestLoginCookieAttributes(t *testing.T) {
	srv, _ := newAuthServer(t)
	w := do(srv, http.MethodPost, "/api/login", `{"password":"`+testPassword+`"}`, nil)
	if w.Code != 204 {
		t.Fatalf("status %d", w.Code)
	}
	sc := w.Header().Get("Set-Cookie")
	for _, want := range []string{"explorer_session=", "Path=/", "HttpOnly", "SameSite=Strict", "Max-Age=2592000"} {
		if !strings.Contains(sc, want) {
			t.Errorf("Set-Cookie %q missing %q", sc, want)
		}
	}
	if strings.Contains(sc, "Secure") {
		t.Errorf("Set-Cookie must not be Secure: %q", sc)
	}
	c := w.Result().Cookies()[0]
	if len(c.Value) < 43 {
		t.Errorf("token too short: %d chars", len(c.Value))
	}
}

func TestLoginWrongPassword(t *testing.T) {
	srv, _ := newAuthServer(t)
	w := do(srv, http.MethodPost, "/api/login", `{"password":"nope"}`, nil)
	if w.Code != 401 {
		t.Fatalf("status %d", w.Code)
	}
	assertErrorKind(t, w.Body.String(), "unauthorized")
	if w.Header().Get("Set-Cookie") != "" {
		t.Error("no cookie on failure")
	}
}

func TestLoginMalformedBody(t *testing.T) {
	srv, _ := newAuthServer(t)
	for _, b := range []string{"", "not json", `{}`, `{"password": 5}`, `[]`} {
		w := do(srv, http.MethodPost, "/api/login", b, nil)
		if w.Code != 400 {
			t.Errorf("body %q: want 400, got %d", b, w.Code)
			continue
		}
		assertErrorKind(t, w.Body.String(), "bad_request")
	}
}

func TestForgedCookie(t *testing.T) {
	srv, _ := newAuthServer(t)
	w := do(srv, http.MethodGet, "/api/tree?path=", "", nil, &http.Cookie{Name: "explorer_session", Value: "forged-value"})
	if w.Code != 401 {
		t.Fatalf("status %d", w.Code)
	}
	assertErrorKind(t, w.Body.String(), "unauthorized")
}

func TestSessionsEndOnRestart(t *testing.T) {
	root := makeTestRoot(t)
	a := server.New(root, server.WithPassword(testPassword), server.WithFailDelay(0))
	c := login(t, a, testPassword)
	b := server.New(root, server.WithPassword(testPassword), server.WithFailDelay(0))
	if w := do(b, http.MethodGet, "/api/tree?path=", "", nil, c); w.Code != 401 {
		t.Errorf("old cookie on restarted server: %d", w.Code)
	}
}

func TestSessionExpiresAfter30DaysIdle(t *testing.T) {
	now := time.Unix(2_000_000_000, 0)
	srv := server.New(makeTestRoot(t), server.WithPassword(testPassword), server.WithFailDelay(0),
		server.WithClock(func() time.Time { return now }))
	c := login(t, srv, testPassword)
	now = now.Add(29 * 24 * time.Hour)
	if w := do(srv, http.MethodGet, "/api/tree?path=", "", nil, c); w.Code != 200 {
		t.Fatalf("day 29: %d", w.Code)
	}
	now = now.Add(29 * 24 * time.Hour) // sliding: still valid
	if w := do(srv, http.MethodGet, "/api/tree?path=", "", nil, c); w.Code != 200 {
		t.Fatalf("sliding expiry: %d", w.Code)
	}
	now = now.Add(31 * 24 * time.Hour)
	if w := do(srv, http.MethodGet, "/api/tree?path=", "", nil, c); w.Code != 401 {
		t.Fatalf("after idle: %d", w.Code)
	}
}

func TestFailedLoginDelayReal(t *testing.T) {
	srv := server.New(makeTestRoot(t), server.WithPassword(testPassword)) // default 1 s delay
	start := time.Now()
	w := do(srv, http.MethodPost, "/api/login", `{"password":"nope"}`, nil)
	if w.Code != 401 {
		t.Fatalf("status %d", w.Code)
	}
	if d := time.Since(start); d < time.Second {
		t.Errorf("failed login answered after %v, want >= 1s", d)
	}
	start = time.Now()
	login(t, srv, testPassword)
	if d := time.Since(start); d > 500*time.Millisecond {
		t.Errorf("successful login delayed %v", d)
	}
}

func TestParallelFailedLoginsSerialised(t *testing.T) {
	const delay = 80 * time.Millisecond
	srv := server.New(makeTestRoot(t), server.WithPassword(testPassword), server.WithFailDelay(delay))
	start := time.Now()
	var wg sync.WaitGroup
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			do(srv, http.MethodPost, "/api/login", `{"password":"nope"}`, nil)
		}()
	}
	wg.Wait()
	if d := time.Since(start); d < 5*delay {
		t.Errorf("5 parallel failures finished in %v, want >= %v", d, 5*delay)
	}
}

func TestFailedLoginsDoNotHoldUpOtherClients(t *testing.T) {
	const delay = 300 * time.Millisecond
	srv := server.New(makeTestRoot(t), server.WithPassword(testPassword), server.WithFailDelay(delay))
	loginFrom := func(addr, pw string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/login", strings.NewReader(`{"password":"`+pw+`"}`))
		req.RemoteAddr = addr
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, req)
		return w
	}
	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); loginFrom("203.0.113.7:4000", "nope") }()
	}
	time.Sleep(20 * time.Millisecond) // let the flood take its lane
	start := time.Now()
	if w := loginFrom("198.51.100.2:5000", testPassword); w.Code != http.StatusNoContent {
		t.Fatalf("owner login: %d %s", w.Code, w.Body.String())
	}
	if d := time.Since(start); d > delay {
		t.Errorf("owner login waited %v behind another client's failures", d)
	}
	wg.Wait()
}

func TestLoginClientKey(t *testing.T) {
	tests := []struct{ remote, want string }{
		{"192.0.2.1:1234", "192.0.2.1"},
		{"[::ffff:192.0.2.1]:1234", "192.0.2.1"},
		{"[2001:db8:1:2:aaaa::1]:1234", "2001:db8:1:2::/64"},
		{"[2001:db8:1:2:bbbb::9]:80", "2001:db8:1:2::/64"},
		{"[fe80::1%eth0]:80", "fe80::/64"},
		{"not-an-addr", "not-an-addr"},
	}
	for _, tt := range tests {
		req := httptest.NewRequest(http.MethodPost, "/api/login", nil)
		req.RemoteAddr = tt.remote
		req.Header.Set("X-Forwarded-For", "10.9.9.9")
		if got := server.LoginClient(req); got != tt.want {
			t.Errorf("%s: key %q, want %q", tt.remote, got, tt.want)
		}
	}
}

func TestOriginCheck(t *testing.T) {
	srv, _ := newAuthServer(t)
	body := `{"password":"` + testPassword + `"}`
	tests := []struct {
		name         string
		host, origin string
		setOrigin    bool
		want         int
	}{
		{"same origin local name", "my-explorer.local:8080", "http://my-explorer.local:8080", true, 204},
		{"case insensitive", "My-Explorer.local:8080", "http://my-explorer.LOCAL:8080", true, 204},
		{"ip", "192.168.1.10:8080", "http://192.168.1.10:8080", true, 204},
		{"scheme ignored", "192.168.1.10:8080", "https://192.168.1.10:8080", true, 204},
		{"other site", "192.168.1.10:8080", "https://evil.example", true, 403},
		{"other port", "192.168.1.10:8080", "http://192.168.1.10:9999", true, 403},
		{"null", "192.168.1.10:8080", "null", true, 403},
		{"empty", "192.168.1.10:8080", "", true, 403},
		{"no origin", "192.168.1.10:8080", "", false, 204},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			hdr := map[string]string{"Host": tc.host}
			if tc.setOrigin {
				hdr["Origin"] = tc.origin
			}
			w := do(srv, http.MethodPost, "/api/login", body, hdr)
			if w.Code != tc.want {
				t.Fatalf("want %d, got %d: %s", tc.want, w.Code, w.Body.String())
			}
			if tc.want == 403 {
				assertErrorKind(t, w.Body.String(), "forbidden_origin")
				if w.Header().Get("Set-Cookie") != "" {
					t.Error("handler must not run")
				}
			}
		})
	}
}

func TestOriginCheckRunsBeforeSessionCheckAndWithoutPassword(t *testing.T) {
	srv, _ := newAuthServer(t)
	w := do(srv, http.MethodPost, "/api/tree", "", map[string]string{"Origin": "https://evil.example"})
	if w.Code != 403 {
		t.Errorf("with password, no session: want 403, got %d", w.Code)
	}
	open, _ := newTestServer(t)
	w = do(open, http.MethodPost, "/api/login", "{}", map[string]string{"Origin": "https://evil.example"})
	if w.Code != 403 {
		t.Errorf("without password: want 403, got %d", w.Code)
	}
	// GET is never subject to the check.
	if w := do(open, http.MethodGet, "/api/tree?path=", "", map[string]string{"Origin": "https://evil.example"}); w.Code != 200 {
		t.Errorf("GET with foreign origin: %d", w.Code)
	}
}

func TestRawHeadersOnUnauthorized(t *testing.T) {
	srv, _ := newAuthServer(t)
	w := do(srv, http.MethodGet, "/raw/readme.md", "", nil)
	if w.Header().Get("Content-Security-Policy") != "sandbox" || w.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("headers missing on 401: %v", w.Header())
	}
}

func TestRawGitRepoGated(t *testing.T) {
	root, _ := makeRepoTestRoot(t)
	srv := server.New(root, server.WithPassword(testPassword), server.WithFailDelay(0))
	if w := do(srv, http.MethodGet, "/api/git/commits", "", nil); w.Code != 401 {
		t.Errorf("git commits: %d", w.Code)
	}
}
