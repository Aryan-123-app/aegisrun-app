package sandbox

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"aegisrun/internal/models"
)

const DefaultVercelAPIBaseURL = "https://api.vercel.com"

// VercelConfig configures the Vercel Sandbox Firecracker microVM driver.
type VercelConfig struct {
	BaseURL        string
	Token          string
	ProjectID      string
	TeamID         string
	SnapshotID     string
	Runtime        string
	ExecTimeout    time.Duration
	CompileTimeout time.Duration
	MaxOutputBytes int
	HTTPClient     *http.Client
}

func (c VercelConfig) withDefaults() VercelConfig {
	if strings.TrimSpace(c.BaseURL) == "" {
		c.BaseURL = DefaultVercelAPIBaseURL
	}
	c.BaseURL = strings.TrimRight(strings.TrimSpace(c.BaseURL), "/")
	if strings.TrimSpace(c.Runtime) == "" {
		c.Runtime = "python3.13"
	}
	if c.ExecTimeout <= 0 {
		c.ExecTimeout = DefaultExecTimeout
	}
	if c.CompileTimeout <= 0 {
		c.CompileTimeout = DefaultCompileTimeout
	}
	if c.MaxOutputBytes <= 0 {
		c.MaxOutputBytes = DefaultMaxOutputBytes
	}
	if c.HTTPClient == nil {
		c.HTTPClient = &http.Client{Timeout: 90 * time.Second}
	}
	return c
}

// VercelRunner executes submissions inside ephemeral Vercel Sandbox Firecracker microVMs.
// It caches per-language toolchain snapshots after the first C++/Java/Go install so
// subsequent runs boot a fresh isolated microVM in ~1–2s instead of reinstalling packages.
type VercelRunner struct {
	cfg VercelConfig

	snapMu       sync.RWMutex
	snapshots    map[models.Language]string
	snapBuildMu  map[models.Language]*sync.Mutex
}

// NewVercelRunner constructs a Vercel Sandbox runner.
func NewVercelRunner(cfg VercelConfig) (*VercelRunner, error) {
	cfg = cfg.withDefaults()
	if strings.TrimSpace(cfg.Token) == "" {
		return nil, errors.New("VERCEL_TOKEN is required when SANDBOX_DRIVER=vercel")
	}
	return &VercelRunner{
		cfg:       cfg,
		snapshots: make(map[models.Language]string),
		snapBuildMu: map[models.Language]*sync.Mutex{
			models.LanguageCPP:  {},
			models.LanguageJava: {},
			models.LanguageGo:   {},
		},
	}, nil
}

func (v *VercelRunner) Close() error { return nil }

func (v *VercelRunner) getSnapshot(lang models.Language) string {
	if v.cfg.SnapshotID != "" {
		return v.cfg.SnapshotID
	}
	v.snapMu.RLock()
	defer v.snapMu.RUnlock()
	return v.snapshots[lang]
}

func (v *VercelRunner) setSnapshot(lang models.Language, snapID string) {
	if snapID == "" {
		return
	}
	v.snapMu.Lock()
	v.snapshots[lang] = snapID
	v.snapMu.Unlock()
}

func (v *VercelRunner) clearSnapshot(lang models.Language) {
	if v.cfg.SnapshotID != "" {
		return
	}
	v.snapMu.Lock()
	delete(v.snapshots, lang)
	v.snapMu.Unlock()
}

func (v *VercelRunner) endpoint(path string, extra url.Values) string {
	q := url.Values{}
	if v.cfg.TeamID != "" {
		q.Set("teamId", v.cfg.TeamID)
	}
	for k, vals := range extra {
		for _, val := range vals {
			q.Add(k, val)
		}
	}
	if encoded := q.Encode(); encoded != "" {
		return v.cfg.BaseURL + path + "?" + encoded
	}
	return v.cfg.BaseURL + path
}

func (v *VercelRunner) doJSON(ctx context.Context, method, fullURL string, reqBody, out any) error {
	var bodyReader io.Reader
	if reqBody != nil {
		b, err := json.Marshal(reqBody)
		if err != nil {
			return err
		}
		bodyReader = bytes.NewReader(b)
	}

	req, err := http.NewRequestWithContext(ctx, method, fullURL, bodyReader)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+v.cfg.Token)
	req.Header.Set("User-Agent", "AegisRun/1.0")
	if reqBody != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := v.cfg.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
		return fmt.Errorf("vercel sandbox HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}

	if out != nil {
		if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
			return fmt.Errorf("decode vercel sandbox response: %w", err)
		}
	}
	return nil
}

type vercelSessionCreateResp struct {
	Session struct {
		ID string `json:"id"`
	} `json:"session"`
	Sandbox struct {
		ID string `json:"id"`
	} `json:"sandbox"`
}

func (v *VercelRunner) createSession(ctx context.Context, timeout time.Duration, snapshotID string) (string, error) {
	payload := map[string]any{
		"timeout": timeout.Milliseconds(),
	}
	if v.cfg.ProjectID != "" {
		payload["projectId"] = v.cfg.ProjectID
	}
	if snapshotID != "" {
		payload["source"] = map[string]any{
			"type":       "snapshot",
			"snapshotId": snapshotID,
		}
	} else {
		payload["runtime"] = v.cfg.Runtime
	}

	var resp vercelSessionCreateResp
	if err := v.doJSON(ctx, http.MethodPost, v.endpoint("/v2/sandboxes", nil), payload, &resp); err != nil {
		return "", fmt.Errorf("create session: %w", err)
	}
	id := resp.Session.ID
	if id == "" {
		id = resp.Sandbox.ID
	}
	if id == "" {
		return "", errors.New("vercel sandbox returned empty session id")
	}
	return id, nil
}

type vercelSnapshotResp struct {
	Snapshot struct {
		ID string `json:"id"`
	} `json:"snapshot"`
}

func (v *VercelRunner) trySnapshotSession(sessionID string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var resp vercelSnapshotResp
	if err := v.doJSON(ctx, http.MethodPost, v.endpoint("/v2/sandboxes/sessions/"+sessionID+"/snapshot", nil), map[string]any{}, &resp); err != nil {
		return ""
	}
	return resp.Snapshot.ID
}

func (v *VercelRunner) stopSession(sessionID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = v.doJSON(ctx, http.MethodPost, v.endpoint("/v2/sandboxes/sessions/"+sessionID+"/stop", nil), map[string]any{}, nil)
}

type vercelCmdResp struct {
	Command struct {
		ID         string          `json:"id"`
		ExitCode   json.RawMessage `json:"exitCode"`
		DurationMs json.RawMessage `json:"durationMs"`
	} `json:"command"`
}

func parseFlexibleInt(raw json.RawMessage) (int, bool) {
	s := strings.Trim(strings.TrimSpace(string(raw)), `"`)
	if s == "" || s == "null" {
		return 0, false
	}
	n, err := strconv.Atoi(s)
	return n, err == nil
}

func (v *VercelRunner) runCmd(
	parentCtx context.Context,
	sessionID string,
	cmd string,
	args []string,
	sudo bool,
	timeout time.Duration,
	skipLogsOnSuccess bool,
) (models.ExecutionResult, error) {
	start := time.Now()
	createBody := map[string]any{
		"command": cmd,
		"args":    args,
		"cwd":     "/tmp",
		"sudo":    sudo,
		"wait":    false,
	}

	var created vercelCmdResp
	if err := v.doJSON(parentCtx, http.MethodPost, v.endpoint("/v2/sandboxes/sessions/"+sessionID+"/cmd", nil), createBody, &created); err != nil {
		return models.ExecutionResult{}, fmt.Errorf("start cmd: %w", err)
	}
	cmdID := created.Command.ID
	if cmdID == "" {
		return models.ExecutionResult{}, errors.New("vercel sandbox returned empty command id")
	}

	waitCtx, cancel := context.WithTimeout(parentCtx, timeout)
	defer cancel()

	waitQ := url.Values{"wait": {"true"}}
	var waited vercelCmdResp
	waitErr := v.doJSON(waitCtx, http.MethodGet, v.endpoint("/v2/sandboxes/sessions/"+sessionID+"/cmd/"+cmdID, waitQ), nil, &waited)
	elapsedMs := time.Since(start).Milliseconds()

	timedOut := waitErr != nil && errors.Is(waitCtx.Err(), context.DeadlineExceeded)
	if timedOut {
		killCtx, killCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer killCancel()
		_ = v.doJSON(killCtx, http.MethodPost, v.endpoint("/v2/sandboxes/sessions/"+sessionID+"/cmd/"+cmdID+"/kill", nil), map[string]any{"signal": 9}, nil)
		return models.ExecutionResult{
			ExitCode:   -1,
			DurationMs: elapsedMs,
			TimedOut:   true,
			Stderr:     fmt.Sprintf("Time Limit Exceeded (%s)", timeout),
		}, nil
	}
	if waitErr != nil {
		return models.ExecutionResult{}, fmt.Errorf("wait cmd: %w", waitErr)
	}

	exitCode := 0
	if code, ok := parseFlexibleInt(waited.Command.ExitCode); ok {
		exitCode = code
	}
	if dMs, ok := parseFlexibleInt(waited.Command.DurationMs); ok && dMs > 0 {
		elapsedMs = int64(dMs)
	}

	if skipLogsOnSuccess && exitCode == 0 {
		return models.ExecutionResult{
			ExitCode:   0,
			DurationMs: elapsedMs,
		}, nil
	}

	stdout, stderr, truncated, logErr := v.fetchLogs(sessionID, cmdID)
	if logErr != nil {
		return models.ExecutionResult{}, fmt.Errorf("fetch cmd logs: %w", logErr)
	}

	return models.ExecutionResult{
		Stdout:          stdout,
		Stderr:          stderr,
		ExitCode:        exitCode,
		DurationMs:      elapsedMs,
		OutputTruncated: truncated,
	}, nil
}

type vercelLogLine struct {
	StreamType string `json:"streamType"`
	Stream     string `json:"stream"`
	Data       string `json:"data"`
	DataType   string `json:"dataType"`
	Text       string `json:"text"`
}

func (v *VercelRunner) fetchLogs(sessionID, cmdID string) (stdout, stderr string, truncated bool, err error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, v.endpoint("/v2/sandboxes/sessions/"+sessionID+"/cmd/"+cmdID+"/logs", nil), nil)
	if err != nil {
		return "", "", false, err
	}
	req.Header.Set("Authorization", "Bearer "+v.cfg.Token)
	req.Header.Set("Accept", "application/x-ndjson")
	req.Header.Set("User-Agent", "AegisRun/1.0")

	resp, err := v.cfg.HTTPClient.Do(req)
	if err != nil {
		return "", "", false, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return "", "", false, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}

	outBuf := newLimitedBuffer(v.cfg.MaxOutputBytes)
	errBuf := newLimitedBuffer(v.cfg.MaxOutputBytes)

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var entry vercelLogLine
		if json.Unmarshal([]byte(line), &entry) != nil {
			continue
		}
		chunk := entry.Data
		if chunk == "" {
			chunk = entry.DataType
		}
		if chunk == "" {
			chunk = entry.Text
		}
		stream := entry.StreamType
		if stream == "" {
			stream = entry.Stream
		}
		switch stream {
		case "stderr", "error":
			_, _ = errBuf.Write([]byte(chunk))
		case "stdout":
			_, _ = outBuf.Write([]byte(chunk))
		}
	}
	return outBuf.String(), errBuf.String(), outBuf.truncated || errBuf.truncated, scanner.Err()
}

// toolchainEnsureCmd installs C++, Java, or Go inside a fresh Vercel microVM only if missing.
// Supports both Amazon Linux 2023 (dnf + Amazon Corretto) and Debian/Ubuntu (apt-get).
func toolchainEnsureCmd(lang models.Language) string {
	switch lang {
	case models.LanguageCPP:
		return "command -v g++ >/dev/null 2>&1 || (command -v dnf >/dev/null 2>&1 && dnf install -y -q gcc-c++ || (apt-get update -qq && apt-get install -y -qq g++))"
	case models.LanguageJava:
		return "command -v javac >/dev/null 2>&1 || (command -v dnf >/dev/null 2>&1 && (dnf install -y -q java-17-amazon-corretto-devel || dnf install -y -q java-21-amazon-corretto-devel || dnf install -y -q java-17-openjdk-devel) || (apt-get update -qq && apt-get install -y -qq default-jdk-headless))"
	case models.LanguageGo:
		return "command -v go >/dev/null 2>&1 || (command -v dnf >/dev/null 2>&1 && dnf install -y -q golang || (apt-get update -qq && apt-get install -y -qq golang-go))"
	default:
		return ""
	}
}

func (v *VercelRunner) Execute(ctx context.Context, req models.ExecutionRequest) (models.ExecutionResult, error) {
	batch, err := v.ExecuteBatch(ctx, req.Language, req.SourceCode, []string{req.Stdin}, BatchOptions{
		ExecTimeout:    req.ExecTimeout,
		CompileTimeout: req.CompileTimeout,
	})
	if err != nil {
		return models.ExecutionResult{}, err
	}
	if batch.CompileError {
		return models.ExecutionResult{
			Stderr:            batch.CompileOutput,
			ExitCode:          1,
			CompileDurationMs: batch.CompileDurationMs,
			CompileError:      true,
			TimedOut:          batch.CompileTimedOut,
		}, nil
	}
	if len(batch.Results) == 0 {
		return models.ExecutionResult{}, errors.New("vercel sandbox produced no execution result")
	}
	res := batch.Results[0]
	res.CompileDurationMs = batch.CompileDurationMs
	return res, nil
}

func (v *VercelRunner) ExecuteBatch(ctx context.Context, lang models.Language, sourceCode string, stdins []string, opts BatchOptions) (*BatchResult, error) {
	spec, err := GetLanguageSpec(lang)
	if err != nil {
		return nil, err
	}
	if err := ValidatePayloadSizes(sourceCode, ""); err != nil {
		return nil, err
	}
	for i, in := range stdins {
		if err := ValidatePayloadSizes("", in); err != nil {
			return nil, fmt.Errorf("test input %d: %w", i+1, err)
		}
	}

	execTimeout := opts.ExecTimeout
	if execTimeout <= 0 {
		execTimeout = v.cfg.ExecTimeout
	}
	compileTimeout := opts.CompileTimeout
	if compileTimeout <= 0 {
		compileTimeout = v.cfg.CompileTimeout
	}

	sessionTTL := 120 * time.Second
	if spec.RequiresBuild {
		sessionTTL = 180 * time.Second
	}

	// Use cached warm snapshot for compiled languages when available (skips dnf install completely!).
	snapshotID := ""
	usedCachedSnapshot := false
	if spec.RequiresBuild {
		snapshotID = v.getSnapshot(spec.Language)
		usedCachedSnapshot = snapshotID != ""
	} else if v.cfg.SnapshotID != "" {
		snapshotID = v.cfg.SnapshotID
	}

	sessionID, err := v.createSession(ctx, sessionTTL, snapshotID)
	if err != nil && usedCachedSnapshot {
		// Stale/expired snapshot — drop it and boot cleanly from base runtime.
		v.clearSnapshot(spec.Language)
		usedCachedSnapshot = false
		sessionID, err = v.createSession(ctx, sessionTTL, "")
	}
	if err != nil {
		return nil, err
	}
	// Guaranteed cleanup using fresh context.Background() so microVMs never linger or burn quota.
	defer v.stopSession(sessionID)

	// Ensure language toolchain exists only when not booted from a cached/configured snapshot.
	if spec.RequiresBuild && !usedCachedSnapshot {
		ensure := toolchainEnsureCmd(spec.Language)
		if ensure != "" {
			ensureRes, err := v.runCmd(ctx, sessionID, "sh", []string{"-c", ensure}, true, 90*time.Second, true)
			if err != nil {
				return nil, fmt.Errorf("install %s toolchain: %w", spec.Language, err)
			}
			if ensureRes.TimedOut || ensureRes.ExitCode != 0 {
				detail := strings.TrimSpace(ensureRes.Stderr)
				if detail == "" {
					detail = strings.TrimSpace(ensureRes.Stdout)
				}
				return nil, fmt.Errorf("install %s toolchain failed (exit %d): %s", spec.Language, ensureRes.ExitCode, detail)
			}
			// Best-effort snapshot right after installing toolchain (before writing user code!)
			// so all future runs boot directly from a warm snapshot instead of reinstalling packages.
			if mu, ok := v.snapBuildMu[spec.Language]; ok && v.getSnapshot(spec.Language) == "" {
				if mu.TryLock() {
					if v.getSnapshot(spec.Language) == "" {
						if newSnap := v.trySnapshotSession(sessionID); newSnap != "" {
							v.setSnapshot(spec.Language, newSnap)
						}
					}
					mu.Unlock()
				}
			}
		}
	}

	result := &BatchResult{
		Results: make([]models.ExecutionResult, 0, len(stdins)),
	}

	// Combine writeSource + compile into ONE HTTP round-trip for compiled languages.
	writeSnippet := buildWriteFileShellCmd(sourceCode, spec.SourcePath)
	if spec.RequiresBuild {
		if compileTimeout < 12*time.Second {
			compileTimeout = 12 * time.Second
		}
		combined := fmt.Sprintf("%s && %s", writeSnippet, spec.CompileCommand)
		compileRes, err := v.runCmd(ctx, sessionID, "sh", []string{"-c", combined}, false, compileTimeout, true)
		if err != nil {
			return nil, fmt.Errorf("compile step: %w", err)
		}
		result.CompileDurationMs = compileRes.DurationMs
		if compileRes.TimedOut {
			result.CompileError = true
			result.CompileTimedOut = true
			result.CompileOutput = fmt.Sprintf("Compilation timed out after %s", compileTimeout)
			return result, nil
		}
		if compileRes.ExitCode != 0 {
			result.CompileError = true
			out := strings.TrimSpace(compileRes.Stderr)
			if out == "" {
				out = strings.TrimSpace(compileRes.Stdout)
			}
			result.CompileOutput = out
			return result, nil
		}
	} else {
		// For Python, run writeSource with skipLogsOnSuccess to save a log fetch round-trip.
		writeRes, err := v.runCmd(ctx, sessionID, "sh", []string{"-c", writeSnippet}, false, 10*time.Second, true)
		if err != nil {
			return nil, fmt.Errorf("write source code: %w", err)
		}
		if writeRes.TimedOut || writeRes.ExitCode != 0 {
			return nil, fmt.Errorf("failed to write source (exit %d): %s", writeRes.ExitCode, strings.TrimSpace(writeRes.Stderr))
		}
	}

	for i, stdin := range stdins {
		runCmd := BuildRunCmd(spec, stdin)
		execRes, err := v.runCmd(ctx, sessionID, runCmd[0], runCmd[1:], false, execTimeout, false)
		if err != nil {
			return nil, fmt.Errorf("execute test input %d: %w", i+1, err)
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
