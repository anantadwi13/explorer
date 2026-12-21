package main

import (
	"context"
	"flag"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"

	"github.com/anantadwi13/explorer/internal/server"
	"github.com/anantadwi13/explorer/internal/server/auth"
)

const (
	playgroundBanner         = "explorer (playground build — no auth, no audit; do not expose publicly)"
	playgroundBannerPassword = "explorer (playground build — password login, no audit; do not expose publicly)"

	passwordEnv = "EXPLORER_PASSWORD"

	// minPasswordLen is the fewest characters EXPLORER_PASSWORD may have.
	minPasswordLen = 10

	// A client gets this long to send a request's headers, and an idle
	// keep-alive connection is closed after idleTimeout. There is no limit on
	// reading a body or writing a response: uploads and downloads of large
	// files on slow links must be able to take their time.
	readHeaderTimeout = 10 * time.Second
	idleTimeout       = 2 * time.Minute
)

// Overridden at link time by the release pipeline via -ldflags "-X main.<name>=...".
var (
	version   = "dev"
	commit    = "unknown"
	buildDate = "unknown"
)

func main() {
	fs := flag.NewFlagSet("explorer", flag.ContinueOnError)
	fs.Usage = func() {
		fmt.Fprintln(os.Stderr, "Usage: explorer <dir> [--port PORT] [--host HOST] [--write] [--version]")
		fmt.Fprintln(os.Stderr, "  Playground tool — no auth, no security audit. Bind to loopback")
		fmt.Fprintln(os.Stderr, "  unless you trust your network.")
		fs.PrintDefaults()
		fmt.Fprintln(os.Stderr, "")
		fmt.Fprintln(os.Stderr, "Environment:")
		fmt.Fprintln(os.Stderr, "  "+passwordEnv+"  Require this password to log in before any file or API request")
		fmt.Fprintln(os.Stderr, "                      is served. An empty value counts as unset (no login); any other")
		fmt.Fprintf(os.Stderr, "                      value must be at least %d characters.\n", minPasswordLen)
	}

	port := fs.Int("port", 8080, "TCP port to listen on")
	host := fs.String("host", "127.0.0.1", "Host address to bind to")
	var showVersion bool
	var write bool
	fs.BoolVar(&write, "write", false, "Allow editing files; always requires a login (a password is generated unless "+passwordEnv+" is set)")
	fs.BoolVar(&showVersion, "version", false, "Print version information and exit")
	fs.BoolVar(&showVersion, "v", false, "Print version information and exit (alias for --version)")

	flagArgs, posArgs := splitArgs(os.Args[1:])

	if err := fs.Parse(flagArgs); err != nil {
		os.Exit(2)
	}

	if showVersion {
		fmt.Printf("%s (commit %s, built %s)\n", version, commit, buildDate)
		os.Exit(0)
	}

	if len(posArgs) < 1 {
		fmt.Fprintln(os.Stderr, "error: missing required argument <dir>")
		fs.Usage()
		os.Exit(1)
	}

	dir := posArgs[0]

	info, err := os.Stat(dir)
	if err != nil {
		fmt.Fprintf(os.Stderr, "error: %s: %v\n", dir, err)
		os.Exit(1)
	}
	if !info.IsDir() {
		fmt.Fprintf(os.Stderr, "error: %s is not a directory\n", dir)
		os.Exit(1)
	}

	absRoot, err := filepath.EvalSymlinks(dir)
	if err != nil {
		fmt.Fprintf(os.Stderr, "error resolving path %s: %v\n", dir, err)
		os.Exit(1)
	}
	absRoot, err = filepath.Abs(absRoot)
	if err != nil {
		fmt.Fprintf(os.Stderr, "error computing absolute path: %v\n", err)
		os.Exit(1)
	}

	addr := fmt.Sprintf("%s:%d", *host, *port)
	url := fmt.Sprintf("http://%s:%d", *host, *port)

	// Handle signals from here on, so an interrupt during startup output
	// still shuts down gracefully.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	password := os.Getenv(passwordEnv)
	if password != "" && utf8.RuneCountInString(password) < minPasswordLen {
		fmt.Fprintf(os.Stderr, "error: %s must be at least %d characters\n", passwordEnv, minPasswordLen)
		os.Exit(1)
	}
	generated := false
	if write && password == "" {
		password = auth.GeneratePassword()
		generated = true
	}
	hasPassword := password != ""

	if hasPassword {
		fmt.Println(playgroundBannerPassword)
	} else {
		fmt.Println(playgroundBanner)
	}
	fmt.Printf("explorer serving %s\n", absRoot)
	fmt.Printf("  → %s\n", url)
	if hasPassword {
		if generated {
			fmt.Printf("  🔒 password: %s (generated; set %s to keep one)\n", password, passwordEnv)
		} else {
			fmt.Printf("  🔒 password required (%s)\n", passwordEnv)
		}
		if write {
			fmt.Printf("  ✎ write mode: files can be changed after login\n")
		}
		fmt.Printf("  ⚠ the password is sent over plain HTTP — fine on a trusted network, not on public Wi-Fi.\n")
	}
	if !isLoopback(*host) {
		if hasPassword {
			fmt.Printf("  ⚠ host is not loopback — anyone on this network can reach the login page.\n")
		} else {
			fmt.Printf("  ⚠ host is not loopback — anyone on this network can read these files.\n")
		}
	}

	opts := []server.Option{server.WithPassword(password)}
	if write {
		opts = append(opts, server.WithWrite())
	}
	srv := server.New(absRoot, opts...)
	defer srv.Close()
	httpServer := newHTTPServer(addr, srv)

	go func() {
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			fmt.Fprintf(os.Stderr, "server error: %v\n", err)
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	stop()

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		fmt.Fprintf(os.Stderr, "shutdown error: %v\n", err)
		os.Exit(1)
	}
}

// newHTTPServer builds the listener's server with its connection timeouts.
func newHTTPServer(addr string, h http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           h,
		ReadHeaderTimeout: readHeaderTimeout,
		IdleTimeout:       idleTimeout,
	}
}

func isLoopback(host string) bool {
	return host == "127.0.0.1" || host == "::1" || host == "localhost"
}

// boolFlags never take the next argument as their value.
var boolFlags = map[string]bool{
	"write": true, "version": true, "v": true, "help": true, "h": true,
}

// splitArgs partitions argv into flag arguments and positional arguments, so
// flags can follow the directory. A flag without `=` that is not boolean takes
// the next non-dash argument as its value.
func splitArgs(args []string) (flagArgs, posArgs []string) {
	for i := 0; i < len(args); i++ {
		a := args[i]
		if len(a) == 0 || a[0] != '-' {
			posArgs = append(posArgs, a)
			continue
		}
		flagArgs = append(flagArgs, a)
		name := strings.TrimLeft(a, "-")
		if strings.Contains(name, "=") || boolFlags[name] {
			continue
		}
		if i+1 < len(args) && len(args[i+1]) > 0 && args[i+1][0] != '-' {
			i++
			flagArgs = append(flagArgs, args[i])
		}
	}
	return flagArgs, posArgs
}
