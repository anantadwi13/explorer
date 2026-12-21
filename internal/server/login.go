package server

import (
	"encoding/json"
	"net"
	"net/http"
	"net/netip"
	"net/url"

	"github.com/anantadwi13/explorer/internal/server/auth"
)

const maxLoginBody = 4 << 10

func parseOriginHost(origin string) (string, error) {
	u, err := url.Parse(origin)
	if err != nil {
		return "", err
	}
	return u.Host, nil
}

// loginClient is the key failed logins are slowed down by: the peer's IPv4
// address, or its IPv6 /64 (one host usually holds a whole /64, so a finer
// key would let it skip the delay by changing address). Forwarding headers
// are ignored: they are whatever the client says.
func loginClient(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}
	addr = addr.Unmap().WithZone("")
	if addr.Is4() {
		return addr.String()
	}
	return netip.PrefixFrom(addr, 64).Masked().String()
}

// handleLogin implements POST /api/login.
func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	if s.auth == nil {
		writeError(w, errKindNotFound, "not found", http.StatusNotFound)
		return
	}
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		writeError(w, errKindBadRequest, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		Password *string `json:"password"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxLoginBody))
	if err := dec.Decode(&body); err != nil || body.Password == nil {
		writeError(w, errKindBadRequest, "expected JSON body {\"password\": \"...\"}", http.StatusBadRequest)
		return
	}
	token, ok := s.auth.Login(loginClient(r), *body.Password)
	if !ok {
		writeError(w, errKindUnauthorized, "wrong password", http.StatusUnauthorized)
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     auth.CookieName,
		Value:    token,
		Path:     "/",
		MaxAge:   int(auth.SessionTTL.Seconds()),
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
	})
	w.WriteHeader(http.StatusNoContent)
}
