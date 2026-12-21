package server

import (
	"net/http"
	"os"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/anantadwi13/explorer/internal/server/auth"
	"github.com/anantadwi13/explorer/internal/server/resolver"
)

// Server is the HTTP handler for the explorer application.
type Server struct {
	root     string
	resolver *resolver.Resolver
	mux      *http.ServeMux
	auth     *auth.Auth   // nil when no password is configured
	write    bool         // write mode: files can be changed
	writeMu  sync.Mutex   // one change (save, create, rename, delete, upload finish) at a time
	fsRoot   *os.Root     // the served root, opened for changes; nil without write mode
	uploads  *uploadStore // unfinished-upload bookkeeping; nil without write mode
}

type config struct {
	write     bool
	password  string
	failDelay time.Duration
	hasDelay  bool
	clock     func() time.Time

	uploadClock func() time.Time // expiry clock of unfinished uploads
	sweepEvery  time.Duration    // interval of the expiry sweep
}

// Option configures a Server.
type Option func(*config)

// WithPassword turns on login. An empty password means no login.
func WithPassword(password string) Option {
	return func(c *config) { c.password = password }
}

// WithWrite turns on write mode: files can be saved with PUT /raw/<path>.
// It requires a password: New panics when write mode has none.
func WithWrite() Option {
	return func(c *config) { c.write = true }
}

// WithFailDelay overrides the one-second delay on a failed login (for tests).
func WithFailDelay(d time.Duration) Option {
	return func(c *config) { c.failDelay, c.hasDelay = d, true }
}

// WithClock overrides the clock used for session expiry (for tests).
func WithClock(now func() time.Time) Option {
	return func(c *config) { c.clock = now }
}

// WithUploadClock overrides the clock the expiry of unfinished uploads is
// measured against (for tests).
func WithUploadClock(now func() time.Time) Option {
	return func(c *config) { c.uploadClock = now }
}

// WithSweepInterval overrides the hour between expiry checks (for tests).
func WithSweepInterval(d time.Duration) Option {
	return func(c *config) { c.sweepEvery = d }
}

// New creates a Server that serves the directory at root. Without options
// it has no login.
func New(root string, opts ...Option) *Server {
	var cfg config
	for _, o := range opts {
		o(&cfg)
	}
	// Write mode without a login would let anyone who can reach the port
	// change files; refuse to build such a server.
	if cfg.write && cfg.password == "" {
		panic("server: write mode requires a password")
	}
	s := &Server{root: root, write: cfg.write}
	if cfg.write {
		// Every create, rename and delete goes through this handle, so no
		// path, symlink or race can reach outside the served folder.
		fsRoot, err := os.OpenRoot(root)
		if err != nil {
			panic("server: cannot open the served folder for writing: " + err.Error())
		}
		s.fsRoot = fsRoot
	}
	if cfg.password != "" {
		var aopts []auth.Option
		if cfg.hasDelay {
			aopts = append(aopts, auth.WithFailDelay(cfg.failDelay))
		}
		if cfg.clock != nil {
			aopts = append(aopts, auth.WithClock(cfg.clock))
		}
		s.auth = auth.New(cfg.password, aopts...)
	}
	s.mux = http.NewServeMux()
	s.registerRoutes()
	if s.write {
		s.uploads = newUploadStore(&cfg)
		s.startUploadSweeper()
	}
	return s
}

// Close releases the handle on the served folder that write mode keeps open.
func (s *Server) Close() error {
	s.stopUploadSweeper()
	if s.fsRoot == nil {
		return nil
	}
	return s.fsRoot.Close()
}

// ServeHTTP is the gate in front of the whole mux: /raw/ hardening headers,
// the Origin check, then the session check for gated paths.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p := path.Clean("/" + r.URL.Path)
	if isRawPath(p) || isRawPath(r.URL.Path) {
		setRawSecurityHeaders(w)
	}

	// Without write mode a save is refused before anything else about the
	// request is looked at.
	if r.Method == http.MethodPut && (isRawPath(p) || isRawPath(r.URL.Path)) && !s.write {
		writeError(w, errKindReadOnly, "the server is read-only; start it with --write to edit files", http.StatusForbidden)
		return
	}

	// The same for the file-management and upload routes.
	if !s.write && (isFsopsPath(p) || isUploadPath(p)) {
		writeError(w, errKindReadOnly, "the server is read-only; start it with --write to change files", http.StatusForbidden)
		return
	}

	if !originAllowed(r) {
		writeError(w, errKindForbiddenOrigin, "cross-origin request refused", http.StatusForbidden)
		return
	}

	if s.auth != nil && (isGatedPath(p) || isGatedPath(r.URL.Path)) && !isLoginRequest(r) {
		c, err := r.Cookie(auth.CookieName)
		if err != nil || !s.auth.Valid(c.Value) {
			writeError(w, errKindUnauthorized, "login required", http.StatusUnauthorized)
			return
		}
	}

	s.mux.ServeHTTP(w, r)
}

func isRawPath(p string) bool {
	return p == "/raw" || strings.HasPrefix(p, "/raw/")
}

func isGatedPath(p string) bool {
	return p == "/api" || strings.HasPrefix(p, "/api/") || isRawPath(p)
}

func isLoginRequest(r *http.Request) bool {
	return r.Method == http.MethodPost && r.URL.Path == "/api/login"
}

// originAllowed implements the cross-origin write refusal: for methods other
// than GET/HEAD/OPTIONS, a present Origin must name the request's Host.
func originAllowed(r *http.Request) bool {
	switch r.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return true
	}
	vals, present := r.Header["Origin"]
	if !present {
		return true
	}
	origin := ""
	if len(vals) == 1 {
		origin = strings.TrimSpace(vals[0])
	}
	if origin == "" || origin == "null" {
		return false
	}
	u, err := parseOriginHost(origin)
	if err != nil || u == "" {
		return false
	}
	return strings.EqualFold(u, r.Host)
}
