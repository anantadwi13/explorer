package server

import (
	"github.com/anantadwi13/explorer/internal/server/resolver"
)

func (s *Server) registerRoutes() {
	s.resolver = resolver.New(s.root)

	s.mux.HandleFunc("/api/tree", s.handleTree)
	s.mux.HandleFunc("/api/meta", s.handleMeta)
	s.mux.HandleFunc("/api/login", s.handleLogin)
	s.mux.HandleFunc("/api/capabilities", s.handleCapabilities)

	// file management (write mode only; ServeHTTP answers read_only otherwise).
	s.mux.HandleFunc("/api/create", s.handleCreate)
	s.mux.HandleFunc("/api/rename", s.handleRename)
	s.mux.HandleFunc("/api/delete", s.handleDelete)
	s.mux.HandleFunc("/api/count", s.handleCount)

	// resumable upload (write mode only, like the routes above).
	s.mux.HandleFunc("/api/upload", s.handleUpload)
	s.mux.HandleFunc("/api/upload/", s.handleUploadID)

	// git-reader endpoints — all exact-match, all JSON, all read-only.
	s.mux.HandleFunc("/api/git/info", s.handleGitInfo)
	s.mux.HandleFunc("/api/git/refs", s.handleGitRefs)
	s.mux.HandleFunc("/api/git/commits", s.handleGitCommits)
	s.mux.HandleFunc("/api/git/commit", s.handleGitCommit)
	s.mux.HandleFunc("/api/git/status", s.handleGitStatus)
	s.mux.HandleFunc("/api/git/patch", s.handleGitPatch)
	s.mux.HandleFunc("/api/git/blame", s.handleGitBlame)

	s.mux.HandleFunc("/raw/", s.handleRaw)
	s.mux.HandleFunc("/", s.handleStatic)
}
