// Package auth implements the optional password login: a constant-time
// password check, a failed-login slow-down serialised per client, and an
// in-memory session store. See the access-control capability.
package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"sync"
	"time"
)

const (
	// CookieName is the name of the session cookie.
	CookieName = "explorer_session"
	// SessionTTL is how long a session stays valid after its last use.
	SessionTTL = 30 * 24 * time.Hour
	// DefaultFailDelay is how long a failed login holds the login lane.
	DefaultFailDelay = time.Second

	sweepEvery = time.Hour
	tokenBytes = 32
)

// Auth holds the configured password and the live sessions.
type Auth struct {
	hash      [sha256.Size]byte
	failDelay time.Duration
	now       func() time.Time
	sleep     func(time.Duration)

	lanesMu sync.Mutex
	lanes   map[string]*lane // client -> its login lane, while in use

	mu        sync.Mutex
	sessions  map[string]time.Time // token -> expiry
	lastSweep time.Time
}

// Option customises an Auth; used by tests.
type Option func(*Auth)

// WithFailDelay overrides the delay applied to a failed login.
func WithFailDelay(d time.Duration) Option { return func(a *Auth) { a.failDelay = d } }

// WithClock overrides the clock used for session expiry.
func WithClock(now func() time.Time) Option { return func(a *Auth) { a.now = now } }

// New creates an Auth for a non-empty password.
func New(password string, opts ...Option) *Auth {
	a := &Auth{
		hash:      sha256.Sum256([]byte(password)),
		failDelay: DefaultFailDelay,
		now:       time.Now,
		sleep:     time.Sleep,
		sessions:  map[string]time.Time{},
		lanes:     map[string]*lane{},
	}
	for _, o := range opts {
		o(a)
	}
	a.lastSweep = a.now()
	return a
}

// lane serialises the login attempts of one client. It lives in Auth.lanes
// only while some attempt holds or waits for it.
type lane struct {
	mu    sync.Mutex
	users int
}

func (a *Auth) enterLane(client string) *lane {
	a.lanesMu.Lock()
	defer a.lanesMu.Unlock()
	l, ok := a.lanes[client]
	if !ok {
		l = &lane{}
		a.lanes[client] = l
	}
	l.users++
	return l
}

func (a *Auth) leaveLane(client string, l *lane) {
	a.lanesMu.Lock()
	defer a.lanesMu.Unlock()
	l.users--
	if l.users == 0 {
		delete(a.lanes, client)
	}
}

// Login checks an attempt from client (a key for the caller's network
// address) and, on a match, returns a new session token. Attempts from the
// same client are checked one at a time; a failure holds that client's lane
// for the fail delay before returning. Other clients are not held up.
func (a *Auth) Login(client, password string) (token string, ok bool) {
	l := a.enterLane(client)
	defer a.leaveLane(client, l)
	l.mu.Lock()
	defer l.mu.Unlock()

	got := sha256.Sum256([]byte(password))
	if subtle.ConstantTimeCompare(got[:], a.hash[:]) != 1 {
		a.sleep(a.failDelay)
		return "", false
	}
	return a.newSession(), true
}

func (a *Auth) newSession() string {
	b := make([]byte, tokenBytes)
	if _, err := rand.Read(b); err != nil {
		panic("auth: crypto/rand failed: " + err.Error())
	}
	token := base64.RawURLEncoding.EncodeToString(b)
	now := a.now()
	a.mu.Lock()
	defer a.mu.Unlock()
	a.sweepLocked(now)
	a.sessions[token] = now.Add(SessionTTL)
	return token
}

// Valid reports whether token names a live session, and slides its expiry.
func (a *Auth) Valid(token string) bool {
	if token == "" {
		return false
	}
	now := a.now()
	a.mu.Lock()
	defer a.mu.Unlock()
	a.sweepLocked(now)
	exp, ok := a.sessions[token]
	if !ok {
		return false
	}
	if !now.Before(exp) {
		delete(a.sessions, token)
		return false
	}
	a.sessions[token] = now.Add(SessionTTL)
	return true
}

func (a *Auth) sweepLocked(now time.Time) {
	if now.Sub(a.lastSweep) < sweepEvery {
		return
	}
	a.lastSweep = now
	for t, exp := range a.sessions {
		if !now.Before(exp) {
			delete(a.sessions, t)
		}
	}
}
