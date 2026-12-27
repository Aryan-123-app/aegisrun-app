package sandbox

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"aegisrun/internal/models"
)

func TestWandboxRunnerJavaRewriteAndExecution(t *testing.T) {
	var seenCode string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req wandboxRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Errorf("decode request: %v", err)
		}
		seenCode = req.Code
		_ = json.NewEncoder(w).Encode(wandboxResponse{
			Status:        "0",
			ProgramOutput: "42\n",
		})
	}))
	defer srv.Close()

	runner := NewWandboxRunner(srv.URL)
	batch, err := runner.ExecuteBatch(
		context.Background(),
		models.LanguageJava,
		"public class Main { public static void main(String[] args) {} }",
		[]string{""},
		BatchOptions{},
	)
	if err != nil {
		t.Fatalf("ExecuteBatch error: %v", err)
	}
	if strings.Contains(seenCode, "public class Main") {
		t.Errorf("expected public class Main to be rewritten for prog.java, got: %s", seenCode)
	}
	if len(batch.Results) != 1 || batch.Results[0].Stdout != "42\n" || batch.Results[0].ExitCode != 0 {
		t.Errorf("unexpected result: %+v", batch.Results)
	}
}

func TestWandboxRunnerCompileErrorAndTimeout(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req wandboxRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		if strings.Contains(req.Code, "syntax") {
			_ = json.NewEncoder(w).Encode(wandboxResponse{
				Status:        "1",
				CompilerError: "error: expected ';'",
			})
			return
		}
		_ = json.NewEncoder(w).Encode(wandboxResponse{
			Status: "",
			Signal: "SIGKILL",
		})
	}))
	defer srv.Close()

	runner := NewWandboxRunner(srv.URL)

	ce, err := runner.ExecuteBatch(context.Background(), models.LanguageCPP, "syntax err", []string{""}, BatchOptions{})
	if err != nil {
		t.Fatalf("compile err call: %v", err)
	}
	if !ce.CompileError || !strings.Contains(ce.CompileOutput, "expected ';'") {
		t.Errorf("expected compile error, got %+v", ce)
	}

	tle, err := runner.ExecuteBatch(context.Background(), models.LanguagePython, "while True: pass", []string{""}, BatchOptions{})
	if err != nil {
		t.Fatalf("tle call: %v", err)
	}
	if len(tle.Results) != 1 || !tle.Results[0].TimedOut {
		t.Errorf("expected TimedOut=true, got %+v", tle.Results)
	}
}

