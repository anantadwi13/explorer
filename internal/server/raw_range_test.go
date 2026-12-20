package server_test

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/anantadwi13/explorer/internal/server"
)

func TestRawByteRanges(t *testing.T) {
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(root, "data.bin")
	if err := os.WriteFile(file, []byte("0123456789"), 0o644); err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(server.New(root))
	defer ts.Close()

	get := func(headers map[string]string) (*http.Response, string) {
		t.Helper()
		req, err := http.NewRequest(http.MethodGet, ts.URL+"/raw/data.bin", nil)
		if err != nil {
			t.Fatal(err)
		}
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		body, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return res, string(body)
	}

	full, _ := get(nil)
	etag := full.Header.Get("ETag")
	if etag == "" || full.Header.Get("Accept-Ranges") != "bytes" || full.ContentLength != 10 {
		t.Fatalf("full response headers: %v, length %d", full.Header, full.ContentLength)
	}

	tests := []struct {
		name    string
		headers map[string]string
		status  int
		body    string
	}{
		{"resume", map[string]string{"Range": "bytes=4-", "If-Range": etag}, 206, "456789"},
		{"bounded", map[string]string{"Range": "bytes=2-4"}, 206, "234"},
		{"stale validator", map[string]string{"Range": "bytes=4-", "If-Range": `"old"`}, 200, "0123456789"},
		{"not modified", map[string]string{"If-None-Match": etag}, 304, ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			res, body := get(tc.headers)
			if res.StatusCode != tc.status || body != tc.body {
				t.Fatalf("got %d %q, want %d %q", res.StatusCode, body, tc.status, tc.body)
			}
		})
	}
}
