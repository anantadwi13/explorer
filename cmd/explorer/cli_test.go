package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

var (
	testBinPath string
	testBinErr  error
	testBinOnce sync.Once
)

func buildTestBinary(t *testing.T) string {
	t.Helper()
	testBinOnce.Do(func() {
		dir, err := os.MkdirTemp("", "explorer-cli-test-")
		if err != nil {
			testBinErr = err
			return
		}
		bin := filepath.Join(dir, "explorer")
		cmd := exec.Command("go", "build", "-o", bin, ".")
		var stderr bytes.Buffer
		cmd.Stderr = &stderr
		if err := cmd.Run(); err != nil {
			testBinErr = errors.New("go build failed: " + err.Error() + "\n" + stderr.String())
			return
		}
		testBinPath = bin
	})
	if testBinErr != nil {
		t.Fatalf("build binary: %v", testBinErr)
	}
	return testBinPath
}

type syncBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *syncBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}

func (s *syncBuffer) String() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.String()
}

// runServerUntilURL spawns the binary, waits until stdout contains "http://" (or
// times out), sends SIGINT for graceful shutdown, waits, and returns stdout/stderr.
func runServerUntilURL(t *testing.T, args ...string) (stdout, stderr string) {
	t.Helper()
	return runServerUntilURLEnv(t, nil, args...)
}

// runServerUntilURLEnv is runServerUntilURL with extra environment entries.
// EXPLORER_PASSWORD is always cleared first so the caller's shell cannot leak in.
func runServerUntilURLEnv(t *testing.T, env []string, args ...string) (stdout, stderr string) {
	t.Helper()
	bin := buildTestBinary(t)
	cmd := exec.Command(bin, args...)
	cmd.Env = append(envWithout(passwordEnv), env...)
	var sout, serr syncBuffer
	cmd.Stdout = &sout
	cmd.Stderr = &serr
	if err := cmd.Start(); err != nil {
		t.Fatalf("start: %v", err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if strings.Contains(sout.String(), "http://") {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if !strings.Contains(sout.String(), "http://") {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		t.Fatalf("server never printed URL within 5s\nstdout: %s\nstderr: %s", sout.String(), serr.String())
	}
	if err := cmd.Process.Signal(syscall.SIGINT); err != nil {
		t.Fatalf("sigint: %v", err)
	}
	waitDone := make(chan error, 1)
	go func() { waitDone <- cmd.Wait() }()
	select {
	case err := <-waitDone:
		if err != nil {
			t.Fatalf("expected graceful exit, got %v\nstdout: %s\nstderr: %s", err, sout.String(), serr.String())
		}
	case <-time.After(5 * time.Second):
		_ = cmd.Process.Kill()
		t.Fatalf("server did not shut down within 5s after SIGINT\nstdout: %s", sout.String())
	}
	return sout.String(), serr.String()
}

// runOnce runs the binary, captures output, and returns exit code + stdout + stderr.
func runOnce(t *testing.T, args ...string) (exit int, stdout, stderr string) {
	t.Helper()
	bin := buildTestBinary(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, args...)
	var sout, serr bytes.Buffer
	cmd.Stdout = &sout
	cmd.Stderr = &serr
	err := cmd.Run()
	if err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			return exitErr.ExitCode(), sout.String(), serr.String()
		}
		t.Fatalf("run: %v", err)
	}
	return 0, sout.String(), serr.String()
}

func firstLine(s string) string {
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		return s[:i]
	}
	return s
}

func TestPlaygroundBannerLoopback(t *testing.T) {
	dir := t.TempDir()
	stdout, _ := runServerUntilURL(t, dir, "--host", "127.0.0.1", "--port", "0")
	if got := firstLine(stdout); got != playgroundBanner {
		t.Fatalf("first stdout line = %q, want %q\nfull stdout:\n%s", got, playgroundBanner, stdout)
	}
	if !strings.Contains(stdout, "explorer serving") {
		t.Errorf("expected stdout to contain \"explorer serving\", got:\n%s", stdout)
	}
	if !strings.Contains(stdout, "http://127.0.0.1:") {
		t.Errorf("expected stdout to contain \"http://127.0.0.1:\", got:\n%s", stdout)
	}
	if strings.Contains(stdout, "host is not loopback") {
		t.Errorf("expected no non-loopback warning on loopback host, got:\n%s", stdout)
	}
}

func TestPlaygroundBannerNonLoopback(t *testing.T) {
	dir := t.TempDir()
	stdout, _ := runServerUntilURL(t, dir, "--host", "0.0.0.0", "--port", "0")
	if got := firstLine(stdout); got != playgroundBanner {
		t.Fatalf("first stdout line = %q, want %q\nfull stdout:\n%s", got, playgroundBanner, stdout)
	}
	bannerIdx := strings.Index(stdout, playgroundBanner)
	warnIdx := strings.Index(stdout, "host is not loopback")
	if warnIdx < 0 {
		t.Fatalf("expected non-loopback warning, got:\n%s", stdout)
	}
	if bannerIdx >= warnIdx {
		t.Errorf("playground banner must appear strictly before non-loopback warning\nstdout:\n%s", stdout)
	}
}

func TestMissingDirArgPrintsFooter(t *testing.T) {
	exit, _, stderr := runOnce(t)
	if exit == 0 {
		t.Fatalf("expected non-zero exit on missing dir arg, got 0\nstderr:\n%s", stderr)
	}
	footer := "Playground tool — no auth, no security audit. Bind to loopback unless you trust your network."
	collapsed := strings.Join(strings.Fields(stderr), " ")
	if c := strings.Count(collapsed, footer); c != 1 {
		t.Errorf("expected footer text exactly once in stderr, got %d occurrences\ncollapsed stderr: %s\nraw stderr:\n%s", c, collapsed, stderr)
	}
}

func TestHelpFlagPrintsFooter(t *testing.T) {
	_, _, stderr := runOnce(t, "--help")
	const usagePrefix = "Usage: explorer <dir> [--port PORT] [--host HOST]"
	if !strings.Contains(stderr, usagePrefix) {
		t.Fatalf("expected Usage line in stderr, got:\n%s", stderr)
	}
	lines := strings.Split(stderr, "\n")
	usageIdx := -1
	for i, ln := range lines {
		if strings.HasPrefix(ln, "Usage: explorer") {
			usageIdx = i
			break
		}
	}
	if usageIdx == -1 || usageIdx+2 >= len(lines) {
		t.Fatalf("could not locate Usage line followed by two footer lines in stderr:\n%s", stderr)
	}
	if !strings.HasPrefix(lines[usageIdx+1], "  Playground tool — no auth, no security audit.") {
		t.Errorf("expected line after Usage to begin with playground footer, got %q\nstderr:\n%s", lines[usageIdx+1], stderr)
	}
	if !strings.HasPrefix(lines[usageIdx+2], "  unless you trust your network.") {
		t.Errorf("expected second footer line, got %q\nstderr:\n%s", lines[usageIdx+2], stderr)
	}
	afterFooter := strings.Join(lines[usageIdx+3:], "\n")
	if !strings.Contains(afterFooter, "-port") {
		t.Errorf("expected flag defaults (e.g. -port) below the footer, got:\n%s", afterFooter)
	}
	if !strings.Contains(afterFooter, "-version") {
		t.Errorf("expected --version listed in flag defaults, got:\n%s", afterFooter)
	}
	if !strings.Contains(afterFooter, "-v\t") && !strings.Contains(afterFooter, "-v ") {
		t.Errorf("expected -v alias listed in flag defaults, got:\n%s", afterFooter)
	}
}

const localVersionLine = "dev (commit unknown, built unknown)\n"

func TestVersionFlag(t *testing.T) {
	exit, stdout, stderr := runOnce(t, "--version")
	if exit != 0 {
		t.Fatalf("expected exit 0, got %d\nstderr:\n%s", exit, stderr)
	}
	if stdout != localVersionLine {
		t.Errorf("stdout = %q, want %q", stdout, localVersionLine)
	}
	if stderr != "" {
		t.Errorf("expected empty stderr, got %q", stderr)
	}
}

func TestVersionShortAlias(t *testing.T) {
	exit, stdout, _ := runOnce(t, "-v")
	if exit != 0 {
		t.Fatalf("expected exit 0, got %d", exit)
	}
	if stdout != localVersionLine {
		t.Errorf("stdout = %q, want %q", stdout, localVersionLine)
	}
}

func TestVersionShortCircuitsMissingDir(t *testing.T) {
	exit, stdout, stderr := runOnce(t, "--version")
	if exit != 0 {
		t.Fatalf("--version with no positional must exit 0, got %d\nstderr:\n%s", exit, stderr)
	}
	if stdout != localVersionLine {
		t.Errorf("stdout = %q, want %q", stdout, localVersionLine)
	}
}

func TestVersionCombinedWithFlagsAndDir(t *testing.T) {
	dir := t.TempDir()
	exit, stdout, stderr := runOnce(t, dir, "--port", "0", "--version")
	if exit != 0 {
		t.Fatalf("expected exit 0, got %d\nstderr:\n%s", exit, stderr)
	}
	if stdout != localVersionLine {
		t.Errorf("stdout = %q, want %q", stdout, localVersionLine)
	}
	if strings.Contains(stdout, playgroundBanner) {
		t.Errorf("stdout must NOT contain playground banner with --version, got:\n%s", stdout)
	}
	if strings.Contains(stdout, "http://") {
		t.Errorf("stdout must NOT contain server URL with --version, got:\n%s", stdout)
	}
}

func TestVersionLdflagsInjection(t *testing.T) {
	dir, err := os.MkdirTemp("", "explorer-ldflags-test-")
	if err != nil {
		t.Fatalf("mkdir temp: %v", err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	bin := filepath.Join(dir, "explorer")
	build := exec.Command(
		"go", "build",
		"-ldflags", "-X main.version=v9.9.9-test -X main.commit=deadbee -X main.buildDate=2026-05-15",
		"-o", bin, ".",
	)
	var berr bytes.Buffer
	build.Stderr = &berr
	if err := build.Run(); err != nil {
		t.Fatalf("go build with ldflags: %v\n%s", err, berr.String())
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, "--version")
	var sout, serr bytes.Buffer
	cmd.Stdout = &sout
	cmd.Stderr = &serr
	if err := cmd.Run(); err != nil {
		t.Fatalf("run injected binary: %v\nstderr: %s", err, serr.String())
	}
	want := "v9.9.9-test (commit deadbee, built 2026-05-15)\n"
	if got := sout.String(); got != want {
		t.Errorf("ldflags-injected stdout = %q, want %q", got, want)
	}
}

func envWithout(key string) []string {
	var out []string
	for _, kv := range os.Environ() {
		if !strings.HasPrefix(kv, key+"=") {
			out = append(out, kv)
		}
	}
	return out
}

const passwordBanner = "explorer (playground build — password login, no audit; do not expose publicly)"
const secret = "s3cret-long-phrase"

func TestStartupWithoutPasswordIsUnchanged(t *testing.T) {
	// Even with the variable set in the parent shell, runServerUntilURL clears it.
	stdout, _ := runServerUntilURL(t, t.TempDir(), "--port", "0")
	if strings.Contains(stdout, "password") || strings.Contains(stdout, "🔒") {
		t.Errorf("no-password output mentions a password:\n%s", stdout)
	}
	lines := strings.Split(strings.TrimRight(stdout, "\n"), "\n")
	if len(lines) != 3 || lines[0] != playgroundBanner {
		t.Errorf("unexpected startup output:\n%s", stdout)
	}
}

func TestStartupWithEmptyPasswordCountsAsUnset(t *testing.T) {
	stdout, _ := runServerUntilURLEnv(t, []string{passwordEnv + "="}, t.TempDir(), "--port", "0")
	if got := firstLine(stdout); got != playgroundBanner {
		t.Errorf("first line = %q, want no-password banner\n%s", got, stdout)
	}
	if strings.Contains(stdout, "🔒") {
		t.Errorf("empty password must not print the lock line:\n%s", stdout)
	}
}

func TestStartupWithPassword(t *testing.T) {
	stdout, stderr := runServerUntilURLEnv(t, []string{passwordEnv + "=" + secret}, t.TempDir(), "--port", "0")
	if got := firstLine(stdout); got != passwordBanner {
		t.Fatalf("first line = %q, want %q", got, passwordBanner)
	}
	urlIdx := strings.Index(stdout, "→ http://")
	lockIdx := strings.Index(stdout, "  🔒 password required (EXPLORER_PASSWORD)\n")
	httpIdx := strings.Index(stdout, "  ⚠ the password is sent over plain HTTP — fine on a trusted network, not on public Wi-Fi.\n")
	if urlIdx < 0 || lockIdx < urlIdx || httpIdx < lockIdx {
		t.Errorf("expected URL line, lock line, plain-HTTP warning in order:\n%s", stdout)
	}
	if strings.Contains(stdout, secret) || strings.Contains(stderr, secret) {
		t.Errorf("password must never be printed:\n%s\n%s", stdout, stderr)
	}
	if strings.Contains(stdout, "host is not loopback") {
		t.Errorf("no non-loopback warning on loopback host:\n%s", stdout)
	}
}

func TestStartupWithPasswordNonLoopback(t *testing.T) {
	stdout, _ := runServerUntilURLEnv(t, []string{passwordEnv + "=" + secret}, t.TempDir(), "--host", "0.0.0.0", "--port", "0")
	const warn = "  ⚠ host is not loopback — anyone on this network can reach the login page.\n"
	warnIdx := strings.Index(stdout, warn)
	httpIdx := strings.Index(stdout, "the password is sent over plain HTTP")
	if warnIdx < 0 || httpIdx < 0 || warnIdx < httpIdx {
		t.Errorf("expected plain-HTTP warning then login-page warning:\n%s", stdout)
	}
	if strings.Contains(stdout, "read these files") {
		t.Errorf("old wording must not appear with a password:\n%s", stdout)
	}
}

func TestHelpDocumentsPasswordVariable(t *testing.T) {
	_, _, stderr := runOnce(t, "--help")
	envIdx := strings.Index(stderr, "Environment:")
	portIdx := strings.Index(stderr, "-port")
	if envIdx < 0 || portIdx < 0 || envIdx < portIdx {
		t.Fatalf("expected Environment: section after the flag defaults:\n%s", stderr)
	}
	section := stderr[envIdx:]
	if !strings.Contains(section, "EXPLORER_PASSWORD") || !strings.Contains(section, "empty") {
		t.Errorf("Environment section should name EXPLORER_PASSWORD and the empty rule:\n%s", section)
	}
}

// --- write mode ---

const writeLine = "  ✎ write mode: files can be changed after login\n"

var generatedLockRE = regexp.MustCompile(`(?m)^  🔒 password: ([2-9a-kmnp-z]{4}-[2-9a-kmnp-z]{4}-[2-9a-kmnp-z]{4}) \(generated; set EXPLORER_PASSWORD to keep one\)$`)

func TestSplitArgs(t *testing.T) {
	tests := []struct {
		in         []string
		flags, pos []string
	}{
		{[]string{"--write", "."}, []string{"--write"}, []string{"."}},
		{[]string{"--write", ".", "--port", "9000"}, []string{"--write", "--port", "9000"}, []string{"."}},
		{[]string{".", "--port", "9000", "--write"}, []string{"--port", "9000", "--write"}, []string{"."}},
		{[]string{"-v", "dir"}, []string{"-v"}, []string{"dir"}},
		{[]string{"--version", "dir"}, []string{"--version"}, []string{"dir"}},
		{[]string{"--help", "dir"}, []string{"--help"}, []string{"dir"}},
		{[]string{"--port=9000", "dir"}, []string{"--port=9000"}, []string{"dir"}},
		{[]string{"--write=true", "dir"}, []string{"--write=true"}, []string{"dir"}},
		{[]string{"-write", "dir"}, []string{"-write"}, []string{"dir"}},
		{[]string{"--host", "0.0.0.0", "dir"}, []string{"--host", "0.0.0.0"}, []string{"dir"}},
	}
	for _, tc := range tests {
		f, p := splitArgs(tc.in)
		if !reflect.DeepEqual(f, tc.flags) || !reflect.DeepEqual(p, tc.pos) {
			t.Errorf("splitArgs(%q) = %q, %q; want %q, %q", tc.in, f, p, tc.flags, tc.pos)
		}
	}
}

func TestWriteModeGeneratedPassword(t *testing.T) {
	stdout, _ := runServerUntilURL(t, "--write", t.TempDir(), "--port", "0")
	if got := firstLine(stdout); got != passwordBanner {
		t.Fatalf("first line = %q, want %q", got, passwordBanner)
	}
	if !generatedLockRE.MatchString(stdout) {
		t.Fatalf("no generated-password line:\n%s", stdout)
	}
	lock := strings.Index(stdout, "  🔒 password:")
	wl := strings.Index(stdout, writeLine)
	http := strings.Index(stdout, "  ⚠ the password is sent over plain HTTP")
	url := strings.Index(stdout, "→ http://")
	if !(url < lock && lock < wl && wl < http) {
		t.Errorf("expected URL, lock, write-mode, plain-HTTP in order:\n%s", stdout)
	}
	// The write-mode line directly follows the lock line.
	lockEnd := lock + strings.Index(stdout[lock:], "\n") + 1
	if wl != lockEnd {
		t.Errorf("write-mode line must directly follow the lock line:\n%s", stdout)
	}
}

func TestWriteModeGeneratedPasswordsDiffer(t *testing.T) {
	a, _ := runServerUntilURL(t, "--write", t.TempDir(), "--port", "0")
	b, _ := runServerUntilURL(t, "--write", t.TempDir(), "--port", "0")
	ma, mb := generatedLockRE.FindStringSubmatch(a), generatedLockRE.FindStringSubmatch(b)
	if ma == nil || mb == nil {
		t.Fatalf("missing generated passwords:\n%s\n%s", a, b)
	}
	if ma[1] == mb[1] {
		t.Errorf("two starts printed the same password %q", ma[1])
	}
}

func TestWriteModeWithOwnPassword(t *testing.T) {
	stdout, stderr := runServerUntilURLEnv(t, []string{passwordEnv + "=" + secret}, t.TempDir(), "--port", "0", "--write")
	if !strings.Contains(stdout, "  🔒 password required (EXPLORER_PASSWORD)\n") || !strings.Contains(stdout, writeLine) {
		t.Errorf("expected lock line and write-mode line:\n%s", stdout)
	}
	if strings.Contains(stdout, "generated") || strings.Contains(stdout, secret) || strings.Contains(stderr, secret) {
		t.Errorf("must not print a password:\n%s\n%s", stdout, stderr)
	}
}

func TestWriteModeEmptyPasswordGenerates(t *testing.T) {
	stdout, _ := runServerUntilURLEnv(t, []string{passwordEnv + "="}, "--write", t.TempDir(), "--port", "0")
	if !generatedLockRE.MatchString(stdout) {
		t.Errorf("empty variable with --write must generate a password:\n%s", stdout)
	}
}

func TestNoGeneratedPasswordWithoutWrite(t *testing.T) {
	stdout, _ := runServerUntilURL(t, t.TempDir(), "--port", "0")
	if strings.Contains(stdout, "generated") || strings.Contains(stdout, "write mode") {
		t.Errorf("no write output without --write:\n%s", stdout)
	}
}

func TestPasswordWithoutWriteHasNoWriteLine(t *testing.T) {
	stdout, _ := runServerUntilURLEnv(t, []string{passwordEnv + "=" + secret}, t.TempDir(), "--port", "0")
	if strings.Contains(stdout, "write mode") {
		t.Errorf("write line without --write:\n%s", stdout)
	}
}

func TestBooleanFlagBeforeDirectory(t *testing.T) {
	dir := t.TempDir()
	stdout, _ := runServerUntilURL(t, "--write", dir, "--port", "0")
	if !strings.Contains(stdout, "explorer serving "+evalDir(t, dir)) {
		t.Errorf("--write must not swallow the directory:\n%s", stdout)
	}
	if !strings.Contains(stdout, writeLine) {
		t.Errorf("write mode expected:\n%s", stdout)
	}
}

func TestBooleanFlagThenDirThenPort(t *testing.T) {
	// Mirrors `explorer --write . --port 9000`: port from the flag, dir kept.
	port := freePort(t)
	dir := t.TempDir()
	out, _, stop := startServer(t, nil, "--write", dir, "--port", strconv.Itoa(port))
	defer stop()
	if !strings.Contains(out, "http://127.0.0.1:"+strconv.Itoa(port)) {
		t.Errorf("port not applied:\n%s", out)
	}
}

func TestFlagEqualsValueDoesNotSwallowDirectory(t *testing.T) {
	dir := t.TempDir()
	stdout, _ := runServerUntilURL(t, "--port=0", dir)
	if !strings.Contains(stdout, "explorer serving "+evalDir(t, dir)) {
		t.Errorf("--port=0 must not swallow the directory:\n%s", stdout)
	}
}

func TestHelpDocumentsWrite(t *testing.T) {
	_, _, stderr := runOnce(t, "--help")
	if !strings.Contains(stderr, "\n  -write") || !strings.Contains(stderr, "login") {
		t.Errorf("help must list --write and mention the login:\n%s", stderr)
	}
	if strings.Index(stderr, "\n  -write") < strings.Index(stderr, "unless you trust your network.") {
		t.Errorf("--write must be in the flag defaults, after the footer:\n%s", stderr)
	}
}

func TestVersionAfterBooleanFlag(t *testing.T) {
	exit, stdout, _ := runOnce(t, "--write", "--version")
	if exit != 0 || stdout != localVersionLine {
		t.Errorf("exit %d stdout %q", exit, stdout)
	}
}

func TestWriteModeLoginWithGeneratedPassword(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "a.txt"), []byte("hi"), 0o644); err != nil {
		t.Fatal(err)
	}
	port := freePort(t)
	out, base, stop := startServer(t, nil, "--write", root, "--port", strconv.Itoa(port))
	defer stop()
	m := generatedLockRE.FindStringSubmatch(out)
	if m == nil {
		t.Fatalf("no generated password:\n%s", out)
	}

	resp, err := http.Get(base + "/api/capabilities")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Errorf("gated path without cookie: %d, want 401", resp.StatusCode)
	}

	bad, _ := http.Post(base+"/api/login", "application/json", strings.NewReader(`{"password":"wrong"}`))
	bad.Body.Close()
	if bad.StatusCode != http.StatusUnauthorized {
		t.Errorf("wrong password: %d", bad.StatusCode)
	}

	good, err := http.Post(base+"/api/login", "application/json", strings.NewReader(`{"password":"`+m[1]+`"}`))
	if err != nil {
		t.Fatal(err)
	}
	good.Body.Close()
	if good.StatusCode != http.StatusNoContent {
		t.Fatalf("login with generated password: %d", good.StatusCode)
	}
	req, _ := http.NewRequest(http.MethodGet, base+"/api/capabilities", nil)
	for _, c := range good.Cookies() {
		req.AddCookie(c)
	}
	r2, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer r2.Body.Close()
	body, _ := io.ReadAll(r2.Body)
	if r2.StatusCode != 200 || !strings.Contains(string(body), `"write":true`) {
		t.Errorf("capabilities: %d %s", r2.StatusCode, body)
	}
}

func TestWriteModeOwnPasswordLogsIn(t *testing.T) {
	port := freePort(t)
	_, base, stop := startServer(t, []string{passwordEnv + "=" + secret}, "--write", t.TempDir(), "--port", strconv.Itoa(port))
	defer stop()
	resp, err := http.Post(base+"/api/login", "application/json", strings.NewReader(`{"password":"`+secret+`"}`))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Errorf("own password login: %d", resp.StatusCode)
	}
}

func evalDir(t *testing.T, dir string) string {
	t.Helper()
	d, err := filepath.EvalSymlinks(dir)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func freePort(t *testing.T) int {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}

// startServer runs the binary until stop is called; it returns the stdout
// seen once the URL line is printed and the base URL.
func startServer(t *testing.T, env []string, args ...string) (stdout, base string, stop func()) {
	t.Helper()
	bin := buildTestBinary(t)
	cmd := exec.Command(bin, args...)
	cmd.Env = append(envWithout(passwordEnv), env...)
	var sout, serr syncBuffer
	cmd.Stdout = &sout
	cmd.Stderr = &serr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	stop = func() {
		_ = cmd.Process.Signal(syscall.SIGINT)
		_ = cmd.Wait()
	}
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if strings.Contains(sout.String(), "→ http://") && strings.Contains(sout.String(), "\n  ⚠") {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	out := sout.String()
	i := strings.Index(out, "→ http://")
	if i < 0 {
		stop()
		t.Fatalf("no URL printed\nstdout: %s\nstderr: %s", out, serr.String())
	}
	base = strings.TrimSpace(strings.SplitN(out[i+len("→ "):], "\n", 2)[0])
	// Wait until the port accepts connections.
	hostport := strings.TrimPrefix(base, "http://")
	for time.Now().Before(deadline) {
		c, err := net.DialTimeout("tcp", hostport, 100*time.Millisecond)
		if err == nil {
			c.Close()
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	return sout.String(), base, stop
}

// --- password length and connection timeouts ---

func TestShortPasswordRefused(t *testing.T) {
	bin := buildTestBinary(t)
	for _, pw := range []string{"Qz7", "123456789", "pässwörd9"} { // 9 characters at most
		cmd := exec.Command(bin, t.TempDir(), "--port", "0")
		cmd.Env = append(envWithout(passwordEnv), passwordEnv+"="+pw)
		var sout, serr bytes.Buffer
		cmd.Stdout, cmd.Stderr = &sout, &serr
		done := make(chan error, 1)
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		go func() { done <- cmd.Wait() }()
		select {
		case err := <-done:
			var exitErr *exec.ExitError
			if !errors.As(err, &exitErr) || exitErr.ExitCode() != 1 {
				t.Errorf("%q: want exit 1, got %v", pw, err)
			}
		case <-time.After(5 * time.Second):
			_ = cmd.Process.Kill()
			t.Fatalf("%q: server started with a short password\n%s", pw, sout.String())
		}
		if !strings.Contains(serr.String(), "EXPLORER_PASSWORD must be at least 10 characters") {
			t.Errorf("%q: stderr = %q", pw, serr.String())
		}
		if strings.Contains(sout.String()+serr.String(), pw) {
			t.Errorf("%q: the password was printed", pw)
		}
	}
}

func TestTenCharacterPasswordAccepted(t *testing.T) {
	// 10 characters, 14 bytes: the minimum counts characters, not bytes.
	stdout, _ := runServerUntilURLEnv(t, []string{passwordEnv + "=pässwörd10"}, t.TempDir(), "--port", "0")
	if !strings.Contains(stdout, "🔒 password required") {
		t.Errorf("a 10-character password must be accepted:\n%s", stdout)
	}
}

func TestHelpStatesPasswordMinimum(t *testing.T) {
	_, _, stderr := runOnce(t, "--help")
	if !strings.Contains(stderr, "at least 10 characters") {
		t.Errorf("help must state the password minimum:\n%s", stderr)
	}
}

func TestHTTPServerTimeouts(t *testing.T) {
	s := newHTTPServer(":0", http.NotFoundHandler())
	if s.ReadHeaderTimeout != 10*time.Second || s.IdleTimeout != 2*time.Minute {
		t.Errorf("ReadHeaderTimeout %v IdleTimeout %v", s.ReadHeaderTimeout, s.IdleTimeout)
	}
	if s.ReadTimeout != 0 || s.WriteTimeout != 0 {
		t.Errorf("body/response timeouts would cut off large uploads and downloads: %v %v", s.ReadTimeout, s.WriteTimeout)
	}
}
