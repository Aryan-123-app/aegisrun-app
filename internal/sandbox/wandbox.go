package sandbox

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"aegisrun/internal/models"
)

const DefaultWandboxURL = "https://wandbox.org/api/compile.json"

var publicClassMainRe = regexp.MustCompile(`\bpublic\s+class\s+Main\b`)

// WandboxRunner executes code via the free, zero-key Wandbox API.
// Used as a zero-config fallback when Judge0 CE returns 502/503/504.
type WandboxRunner struct {
	baseURL string
	client  *http.Client
}

// NewWandboxRunner constructs a Wandbox-backed remote executor.
func NewWandboxRunner(baseURL string) *WandboxRunner {
	if strings.TrimSpace(baseURL) == "" {
		baseURL = DefaultWandboxURL
	}
	return &WandboxRunner{
		baseURL: strings.TrimSpace(baseURL),
		client:  &http.Client{Timeout: 25 * time.Second},
	}
}

func (w *WandboxRunner) Close() error { return nil }

func wandboxCompiler(lang models.Language) (compiler, options string, err error) {
	switch models.Language(strings.ToLower(strings.TrimSpace(string(lang)))) {
	case models.LanguagePython:
		return "cpython-3.11.18", "", nil
	case models.LanguageCPP:
		return "gcc-13.2.0", "c++17,O2", nil
	case models.LanguageJava:
		return "openjdk-jdk-21+35", "", nil
	case models.LanguageGo:
		return "go-1.22.8", "", nil
	default:
		return "", "", fmt.Errorf("unsupported language: %q", lang)
	}
}

type wandboxRequest struct {
	Compiler string `json:"compiler"`
	Options  string `json:"options,omitempty"`
	Code     string `json:"code"`
	Stdin    string `json:"stdin,omitempty"`
}

type wandboxResponse struct {
	Status          string `json:"status"`
	Signal          string `json:"signal"`
	CompilerOutput  string `json:"compiler_output"`
	CompilerError   string `json:"compiler_error"`
	CompilerMessage string `json:"compiler_message"`
	ProgramOutput   string `json:"program_output"`
	ProgramError    string `json:"program_error"`
}

func (w *WandboxRunner) Execute(ctx context.Context, req models.ExecutionRequest) (models.ExecutionResult, error) {
	batch, err := w.ExecuteBatch(ctx, req.Language, req.SourceCode, []string{req.Stdin}, BatchOptions{
		ExecTimeout:    req.ExecTimeout,
		CompileTimeout: req.CompileTimeout,
	})
	if err != nil {
		return models.ExecutionResult{}, err
	}
	if batch.CompileError {
		return models.ExecutionResult{
			Stderr:       batch.CompileOutput,
			ExitCode:     1,
			CompileError: true,
			TimedOut:     batch.CompileTimedOut,
		}, nil
	}
	if len(batch.Results) == 0 {
		return models.ExecutionResult{}, errors.New("wandbox returned no execution result")
	}
	return batch.Results[0], nil
}

func (w *WandboxRunner) ExecuteBatch(ctx context.Context, lang models.Language, sourceCode string, stdins []string, opts BatchOptions) (*BatchResult, error) {
	if err := ValidatePayloadSizes(sourceCode, ""); err != nil {
		return nil, err
	}
	compiler, options, err := wandboxCompiler(lang)
	if err != nil {
		return nil, err
	}

	code := sourceCode
	// Wandbox writes Java source to prog.java, so `public class Main` fails javac.
	if models.Language(strings.ToLower(strings.TrimSpace(string(lang)))) == models.LanguageJava {
		code = publicClassMainRe.ReplaceAllString(code, "class Main")
	}

	result := &BatchResult{
		Results: make([]models.ExecutionResult, 0, len(stdins)),
	}

	for i, stdin := range stdins {
		if err := ValidatePayloadSizes("", stdin); err != nil {
			return nil, fmt.Errorf("test input %d: %w", i+1, err)
		}

		start := time.Now()
		wResp, err := w.submit(ctx, wandboxRequest{
			Compiler: compiler,
			Options:  options,
			Code:     code,
			Stdin:    stdin,
		})
		elapsedMs := time.Since(start).Milliseconds()
		if err != nil {
			return nil, fmt.Errorf("wandbox execute input %d: %w", i+1, err)
		}

		compileErr := strings.TrimSpace(wResp.CompilerError)
		if compileErr != "" && wResp.Status != "0" && wResp.ProgramOutput == "" && wResp.ProgramError == "" {
			result.CompileError = true
			result.CompileOutput = compileErr
			return result, nil
		}

		exitCode, _ := strconv.Atoi(strings.TrimSpace(wResp.Status))
		execRes := models.ExecutionResult{
			Stdout:     wResp.ProgramOutput,
			Stderr:     wResp.ProgramError,
			ExitCode:   exitCode,
			DurationMs: elapsedMs,
		}
		if wResp.Signal == "SIGXCPU" || wResp.Signal == "SIGKILL" || wResp.Signal == "SIGTERM" {
			execRes.TimedOut = true
			execRes.ExitCode = -1
		}
		if wResp.Signal != "" && execRes.ExitCode == 0 {
			execRes.ExitCode = 1
		}

		result.Results = append(result.Results, execRes)
		if execRes.TimedOut || execRes.OOMKilled {
			break
		}
		if opts.ShouldStop != nil && opts.ShouldStop(i, execRes) {
			break
		}
	}

	return result, nil
}

func (w *WandboxRunner) submit(ctx context.Context, payload wandboxRequest) (*wandboxResponse, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, w.baseURL, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "AegisRun/1.0")

	resp, err := w.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("wandbox returned HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}

	var decoded wandboxResponse
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		return nil, fmt.Errorf("decode wandbox response: %w", err)
	}
	return &decoded, nil
}

