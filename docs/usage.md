# Using explorer

- [Examples](#examples)
- [Configuration](#configuration)
- [Password login](#password-login)
- [Serving on the network](#serving-on-the-network)

## Examples

```bash
# Serve the current directory on the default loopback port
explorer .

# Serve /home/alice/docs on port 9000
explorer /home/alice/docs --port 9000

# Expose on all interfaces (LAN-accessible — read the warning below)
explorer . --host 0.0.0.0

# Require a password (log in once per browser; sessions last 30 days)
EXPLORER_PASSWORD='a-long-passphrase' explorer . --host 0.0.0.0

# Allow editing text files (always needs a login; a password is generated if none is set)
explorer . --write
```

The directory can come before or after the flags (`explorer . --port 9000` and `explorer --port 9000 .` both work).

## Configuration

| Flag | Default | Description |
|------|---------|-------------|
| `--port` | `8080` | TCP port to listen on |
| `--host` | `127.0.0.1` | Address to bind to |
| `--write` | off | Allow editing text files and managing files. Always requires a login: a password is generated when `EXPLORER_PASSWORD` is unset or empty. See [write-mode.md](write-mode.md) |
| `--version`, `-v` | — | Print `<version> (commit <short-sha>, built <yyyy-mm-dd>)` and exit |

| Environment variable | Description |
|----------------------|-------------|
| `EXPLORER_PASSWORD` | When non-empty, require this password to log in before any file or API request is served; at least 10 characters. Unset or empty means no login. |

## Password login

With `EXPLORER_PASSWORD` set, every API and `/raw/` request needs a login session; the page shell itself stays public because it contains no file data. An empty value counts as unset (no login); any other value must be at least 10 characters, or `explorer` refuses to start.

- **Prefer a long password.** Wrong guesses are slowed to about one per second per client address (an IPv4 address or an IPv6 /64), which makes guessing slow but not impossible. A flood of wrong guesses from one address does not delay logins from others.
- **It stays out of sight.** The password is read from the environment (never a flag, so it stays out of the process list) and is never printed.
- **Sessions live in memory** and end when the server restarts.

With a password, the startup output looks like this:

```
explorer (playground build — password login, no audit; do not expose publicly)
explorer serving /home/alice/docs
  → http://0.0.0.0:8080
  🔒 password required (EXPLORER_PASSWORD)
  ⚠ the password is sent over plain HTTP — fine on a trusted network, not on public Wi-Fi.
  ⚠ host is not loopback — anyone on this network can reach the login page.
```

## Serving on the network

When `--host` is not a loopback address, the startup banner prints a warning:

```
explorer (playground build — no auth, no audit; do not expose publicly)
explorer serving /home/alice/docs
  → http://0.0.0.0:8080
  ⚠ host is not loopback — anyone on this network can read these files.
```

Without a password, **`--host 0.0.0.0` exposes every file under the served root to anyone who can reach your machine on the network.** Only do this on a network you trust, and read the [security model](security.md) first.
