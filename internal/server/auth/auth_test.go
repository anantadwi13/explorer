package auth

import (
	"regexp"
	"sync"
	"testing"
	"time"
)

func TestLoginSuccessAndSession(t *testing.T) {
	a := New("pw", WithFailDelay(0))
	tok, ok := a.Login("pw")
	if !ok || len(tok) < 43 { // 32 bytes base64url
		t.Fatalf("login failed or token too short: %q %v", tok, ok)
	}
	if !a.Valid(tok) {
		t.Error("fresh token should be valid")
	}
	if a.Valid("forged") || a.Valid("") {
		t.Error("forged/empty token must be invalid")
	}
}

func TestLoginWrong(t *testing.T) {
	a := New("pw", WithFailDelay(0))
	if tok, ok := a.Login("nope"); ok || tok != "" {
		t.Error("wrong password must fail")
	}
	if _, ok := a.Login(""); ok {
		t.Error("empty attempt must fail")
	}
}

func TestSessionSlidingExpiry(t *testing.T) {
	now := time.Unix(1_000_000, 0)
	a := New("pw", WithFailDelay(0), WithClock(func() time.Time { return now }))
	tok, _ := a.Login("pw")
	now = now.Add(SessionTTL - time.Hour)
	if !a.Valid(tok) {
		t.Fatal("should still be valid just before expiry")
	}
	now = now.Add(SessionTTL - time.Hour) // would be past original expiry; use slid it
	if !a.Valid(tok) {
		t.Fatal("use should have slid the expiry")
	}
	now = now.Add(SessionTTL + time.Second)
	if a.Valid(tok) {
		t.Fatal("should be expired after 30 days idle")
	}
}

func TestSweepDropsExpired(t *testing.T) {
	now := time.Unix(1_000_000, 0)
	a := New("pw", WithFailDelay(0), WithClock(func() time.Time { return now }))
	a.Login("pw")
	now = now.Add(SessionTTL + 2*time.Hour)
	a.Login("pw") // triggers sweep
	if n := len(a.sessions); n != 1 {
		t.Errorf("expected 1 live session after sweep, got %d", n)
	}
}

func TestFailuresAreSerialised(t *testing.T) {
	var mu sync.Mutex
	active, maxActive := 0, 0
	a := New("pw")
	a.sleep = func(time.Duration) {
		mu.Lock()
		active++
		if active > maxActive {
			maxActive = active
		}
		mu.Unlock()
		time.Sleep(5 * time.Millisecond)
		mu.Lock()
		active--
		mu.Unlock()
	}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); a.Login("bad") }()
	}
	wg.Wait()
	if maxActive != 1 {
		t.Errorf("failed logins overlapped: max concurrent delays = %d", maxActive)
	}
}

func TestGeneratePasswordFormat(t *testing.T) {
	re := regexp.MustCompile(`^[2-9a-kmnp-z]{4}-[2-9a-kmnp-z]{4}-[2-9a-kmnp-z]{4}$`)
	seen := map[string]bool{}
	for i := 0; i < 500; i++ {
		p := GeneratePassword()
		if !re.MatchString(p) {
			t.Fatalf("bad format: %q", p)
		}
		if seen[p] {
			t.Fatalf("duplicate password %q", p)
		}
		seen[p] = true
	}
}

func TestGeneratePasswordUsesWholeAlphabet(t *testing.T) {
	used := map[rune]bool{}
	for i := 0; i < 2000; i++ {
		for _, c := range GeneratePassword() {
			used[c] = true
		}
	}
	delete(used, '-')
	if len(used) != 32 {
		t.Errorf("saw %d distinct symbols, want 32", len(used))
	}
	for _, bad := range "01lo" {
		if used[bad] {
			t.Errorf("ambiguous symbol %q generated", bad)
		}
	}
}

func TestGeneratedPasswordLogsIn(t *testing.T) {
	p := GeneratePassword()
	a := New(p, WithFailDelay(0))
	if _, ok := a.Login(p); !ok {
		t.Error("generated password must log in")
	}
}
