package server

import (
	"encoding/json"
	"net/http"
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
	token, ok := s.auth.Login(*body.Password)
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
