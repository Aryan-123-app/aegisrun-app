package sandbox

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"aegisrun/internal/models"
)

func TestJudge0RunnerExecuteBatch(t *testing.T) {
	b64 := func(s string) string { return base64.StdEncoding.EncodeToString([]byte(s)) }

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/languages":
			_ = json.NewEncoder(w).Encode([]judge0Language{
				{ID: 71, Name: "Python (3.8.1)"},
				{ID: 109, Name: "Python (3.13.2)"},
			})
		case "/submissions":
			var req judge0Request
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				t.Errorf("decode request: %v", err)
			}
			out := b64("5\n")
			tm := "0.021"
			mem := uint64(4096)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"stdout": out,
				"time":   tm,
				"memory": mem,
				"status": map[string]any{"id": 3, "description": "Accepted"},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	runner := NewJudge0Runner(Judge0Config{BaseURL: srv.URL})
	batch, err := runner.ExecuteBatch(context.Background(), models.LanguagePython, "print(5)", []string{""}, BatchOptions{})
	if err != nil {
		t.Fatalf("ExecuteBatch error: %v", err)
	}
	if len(batch.Results) != 1 {
		t.Fatalf("len(results) = %d, want 1", len(batch.Results))
	}
	res := batch.Results[0]
	if res.Stdout != "5\n" || res.ExitCode != 0 || res.DurationMs != 21 || res.MemoryBytes != 4096*1024 {
		t.Errorf("unexpected execution result: %+v", res)
	}
}

