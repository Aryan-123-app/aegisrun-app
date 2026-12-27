package sandbox

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"aegisrun/internal/models"
)

func TestVercelRunnerLifecycleAndGuaranteedStop(t *testing.T) {
	var stopped atomic.Bool
	var cmdCount atomic.Int32

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-token" {
			t.Errorf("missing bearer auth header: %q", r.Header.Get("Authorization"))
		}
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/v2/sandboxes/sessions":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"session": map[string]any{"id": "sbx_test_123"},
			})
		case r.Method == http.MethodPost && r.URL.Path == "/v2/sandboxes/sessions/sbx_test_123/cmd":
			n := cmdCount.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"command": map[string]any{"id": "cmd_" + string(rune('0'+n))},
			})
		case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/v2/sandboxes/sessions/sbx_test_123/cmd/") && !strings.HasSuffix(r.URL.Path, "/logs"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"command": map[string]any{"id": "cmd_1", "exitCode": "0", "durationMs": "34"},
			})
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/logs"):
			w.Header().Set("Content-Type", "application/x-ndjson")
			if strings.Contains(r.URL.Path, "cmd_2") {
				_, _ = w.Write([]byte("{\"streamType\":\"stdout\",\"data\":\"hello\\n\"}\n{\"streamType\":\"stderr\",\"data\":\"warn\\n\"}\n"))
			}
		case r.Method == http.MethodPost && r.URL.Path == "/v2/sandboxes/sessions/sbx_test_123/stop":
			stopped.Store(true)
			_ = json.NewEncoder(w).Encode(map[string]any{"session": map[string]any{"status": "stopped"}})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	runner, err := NewVercelRunner(VercelConfig{
		BaseURL: srv.URL,
		Token:   "test-token",
	})
	if err != nil {
		t.Fatalf("NewVercelRunner: %v", err)
	}

	res, err := runner.Execute(context.Background(), models.ExecutionRequest{
		Language:   models.LanguagePython,
		SourceCode: "print('hello')",
		Stdin:      "",
	})
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if !stopped.Load() {
		t.Error("expected defer stopSession to terminate the Vercel microVM")
	}
	if res.ExitCode != 0 || res.Stdout != "hello\n" || res.Stderr != "warn\n" || res.DurationMs != 34 {
		t.Errorf("unexpected result: %+v", res)
	}
}

func TestVercelRunnerRequiresToken(t *testing.T) {
	if _, err := NewVercelRunner(VercelConfig{}); err == nil {
		t.Error("expected error when VERCEL_TOKEN is missing")
	}
}

