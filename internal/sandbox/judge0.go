package sandbox

import (
	"bytes"
	"context"
	"encoding/base64"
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

const (
	// DefaultJudge0BaseURL points to the public Judge0 CE instance.
	DefaultJudge0BaseURL = "https://ce.judge0.com"
)

// Judge0Config configures the remote Judge0 execution driver (used when no Docker socket is available).
type Judge0Config struct {
	BaseURL        string
	APIKey         string
	APIHost        string
	ExecTimeout    time.Duration
	MemoryLimitKB  int
	HTTPClient     *http.Client
}

func (c Judge0Config) withDefaults() Judge0Config {
	if strings.TrimSpace(c.BaseURL) == "" {
		c.BaseURL = DefaultJudge0BaseURL
	}
	c.BaseURL = strings.TrimRight(strings.TrimSpace(c.BaseURL), "/")
	if c.ExecTimeout <= 0 {
		c.ExecTimeout = DefaultExecTimeout
	}
	if c.MemoryLimitKB <= 0 {
		c.MemoryLimitKB = int(DefaultMemoryLimitBytes / 1024)
	}
	if c.APIKey != "" && c.APIHost == "" {
		if u, err := url.Parse(c.BaseURL); err == nil {
			c.APIHost = u.Host
		}
	}
	if c.HTTPClient == nil {
		c.HTTPClient = &http.Client{Timeout: 30 * time.Second}
	}
	return c
}

// Judge0Runner executes user submissions through a Judge0 CE-compatible HTTP API.
type Judge0Runner struct {
	cfg             Judge0Config
	langMu          sync.RWMutex
	langIDs         map[models.Language]int
	langRefreshOnce sync.Once
}

// NewJudge0Runner constructs a Judge0-backed runner implementing Execute and ExecuteBatch.
func NewJudge0Runner(cfg Judge0Config) *Judge0Runner {
	return &Judge0Runner{
		cfg: cfg.withDefaults(),
		// Safe baseline Judge0 CE IDs used if dynamic /languages discovery fails.
		langIDs: map[models.Language]int{
			models.LanguagePython: 71, // Python 3
			models.LanguageCPP:    54, // C++ (GCC)
			models.LanguageJava:   62, // Java (OpenJDK)
			models.LanguageGo:     60, // Go
		},
	}
}

func (j *Judge0Runner) Ping(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, j.cfg.BaseURL+"/languages", nil)
	if err != nil {
		return err
	}
	j.applyHeaders(req)
	resp, err := j.cfg.HTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("judge0 unreachable (%s): %w", j.cfg.BaseURL, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return fmt.Errorf("judge0 health check returned HTTP %d", resp.StatusCode)
	}
	return nil
}

func (j *Judge0Runner) Close() error { return nil }

func (j *Judge0Runner) applyHeaders(req *http.Request) {
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "AegisRun/1.0")
	if j.cfg.APIKey != "" {
		req.Header.Set("X-RapidAPI-Key", j.cfg.APIKey)
		if j.cfg.APIHost != "" {
			req.Header.Set("X-RapidAPI-Host", j.cfg.APIHost)
		}
	}
}

type judge0Language struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

func (j *Judge0Runner) resolveLanguageID(ctx context.Context, lang models.Language) (int, error) {
	normalized := models.Language(strings.ToLower(strings.TrimSpace(string(lang))))
	if _, err := GetLanguageSpec(normalized); err != nil {
		return 0, err
	}

	// Best-effort refresh of latest language IDs once per process.
	j.langMu.RLock()
	cachedID, ok := j.langIDs[normalized]
	loaded := j.langIDs != nil && len(j.langIDs) > 0
	j.langMu.RUnlock()

	if loaded && j.refreshLanguages(ctx) == nil {
		j.langMu.RLock()
		if id, found := j.langIDs[normalized]; found {
			cachedID = id
			ok = true
		}
		j.langMu.RUnlock()
	}

	if !ok {
		return 0, fmt.Errorf("judge0 language mapping unavailable for %q", lang)
	}
	return cachedID, nil
}

func (j *Judge0Runner) refreshLanguages(ctx context.Context) error {
	var refreshErr error
	j.langRefreshOnce.Do(func() {
		reqCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
		defer cancel()
		req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, j.cfg.BaseURL+"/languages", nil)
		if err != nil {
			refreshErr = err
			return
		}
		j.applyHeaders(req)
		resp, err := j.cfg.HTTPClient.Do(req)
		if err != nil {
			refreshErr = err
			return
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			refreshErr = fmt.Errorf("judge0 /languages returned HTTP %d", resp.StatusCode)
			return
		}
		var langs []judge0Language
		if err := json.NewDecoder(resp.Body).Decode(&langs); err != nil {
			refreshErr = err
			return
		}

		// Pick the highest ID (newest runtime) matching each supported language.
		best := make(map[models.Language]int)
		for _, item := range langs {
			name := strings.ToLower(item.Name)
			switch {
			case strings.HasPrefix(name, "python (3"):
				if item.ID > best[models.LanguagePython] {
					best[models.LanguagePython] = item.ID
				}
			case strings.HasPrefix(name, "c++ (gcc"):
				if item.ID > best[models.LanguageCPP] {
					best[models.LanguageCPP] = item.ID
				}
			case strings.HasPrefix(name, "java (openjdk") || strings.HasPrefix(name, "java (jdk"):
				if item.ID > best[models.LanguageJava] {
					best[models.LanguageJava] = item.ID
				}
			case strings.HasPrefix(name, "go ("):
				if item.ID > best[models.LanguageGo] {
					best[models.LanguageGo] = item.ID
				}
			}
		}

		j.langMu.Lock()
		for k, v := range best {
			if v > 0 {
				j.langIDs[k] = v
			}
		}
		j.langMu.Unlock()
	})
	return refreshErr
}

type judge0Request struct {
	LanguageID   int     `json:"language_id"`
	SourceCode   string  `json:"source_code"`
	Stdin        string  `json:"stdin"`
	CPUTimeLimit float64 `json:"cpu_time_limit,omitempty"`
	MemoryLimit  int     `json:"memory_limit,omitempty"`
}

type judge0Response struct {
	Stdout        *string `json:"stdout"`
	Stderr        *string `json:"stderr"`
	CompileOutput *string `json:"compile_output"`
	Message       *string `json:"message"`
	Time          *string `json:"time"`
	Memory        *uint64 `json:"memory"`
	Status        struct {
		ID          int    `json:"id"`
		Description string `json:"description"`
	} `json:"status"`
}

// Execute runs a single source/stdin payload via Judge0.
func (j *Judge0Runner) Execute(ctx context.Context, req models.ExecutionRequest) (models.ExecutionResult, error) {
	batch, err := j.ExecuteBatch(ctx, req.Language, req.SourceCode, []string{req.Stdin}, BatchOptions{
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
		return models.ExecutionResult{}, errors.New("judge0 returned no execution result")
	}
	return batch.Results[0], nil
}

// ExecuteBatch submits each stdin payload to Judge0 CE sequentially, retrying transient 5xx/429
// errors and falling back to Wandbox automatically if Judge0's public origin is down (e.g. 502).
func (j *Judge0Runner) ExecuteBatch(ctx context.Context, lang models.Language, sourceCode string, stdins []string, opts BatchOptions) (*BatchResult, error) {
	if err := ValidatePayloadSizes(sourceCode, ""); err != nil {
		return nil, err
	}
	langID, err := j.resolveLanguageID(ctx, lang)
	if err != nil {
		return nil, err
	}

	execTimeout := opts.ExecTimeout
	if execTimeout <= 0 {
		execTimeout = j.cfg.ExecTimeout
	}

	result := &BatchResult{
		Results: make([]models.ExecutionResult, 0, len(stdins)),
	}

	encodedSource := base64.StdEncoding.EncodeToString([]byte(sourceCode))
	for i, stdin := range stdins {
		if err := ValidatePayloadSizes("", stdin); err != nil {
			return nil, fmt.Errorf("test input %d: %w", i+1, err)
		}

		payload := judge0Request{
			LanguageID:   langID,
			SourceCode:   encodedSource,
			Stdin:        base64.StdEncoding.EncodeToString([]byte(stdin)),
			CPUTimeLimit: execTimeout.Seconds(),
			MemoryLimit:  j.cfg.MemoryLimitKB,
		}

		jResp, err := j.submitWait(ctx, payload)
		if err != nil {
			// If Judge0 public endpoint fails with 502/503/504/429 and no RapidAPI key is configured,
			// transparently fail over to Wandbox so users aren't blocked by public outages.
			if j.cfg.APIKey == "" && isTransientJudge0Error(err) {
				return NewWandboxRunner(DefaultWandboxURL).ExecuteBatch(ctx, lang, sourceCode, stdins, opts)
			}
			return nil, fmt.Errorf("judge0 execute input %d: %w", i+1, err)
		}

		// Status 6 = Compilation Error
		if jResp.Status.ID == 6 {
			result.CompileError = true
			out := decodeB64Ptr(jResp.CompileOutput)
			if strings.TrimSpace(out) == "" {
				out = decodeB64Ptr(jResp.Message)
			}
			result.CompileOutput = strings.TrimSpace(out)
			return result, nil
		}

		execRes := mapJudge0Response(jResp)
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

func isTransientJudge0Error(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return strings.Contains(msg, "HTTP 502") ||
		strings.Contains(msg, "HTTP 503") ||
		strings.Contains(msg, "HTTP 504") ||
		strings.Contains(msg, "HTTP 429")
}

func (j *Judge0Runner) submitWait(ctx context.Context, payload judge0Request) (*judge0Response, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	endpoint := j.cfg.BaseURL + "/submissions?base64_encoded=true&wait=true"
	var lastErr error
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(400 * time.Millisecond):
			}
		}

		req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
		if err != nil {
			return nil, err
		}
		j.applyHeaders(req)

		resp, err := j.cfg.HTTPClient.Do(req)
		if err != nil {
			lastErr = err
			continue
		}

		if resp.StatusCode >= 300 {
			raw, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
			resp.Body.Close()
			lastErr = fmt.Errorf("judge0 returned HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
			if resp.StatusCode == http.StatusBadGateway ||
				resp.StatusCode == http.StatusServiceUnavailable ||
				resp.StatusCode == http.StatusGatewayTimeout ||
				resp.StatusCode == http.StatusTooManyRequests {
				continue
			}
			return nil, lastErr
		}

		var decoded judge0Response
		decErr := json.NewDecoder(resp.Body).Decode(&decoded)
		resp.Body.Close()
		if decErr != nil {
			return nil, fmt.Errorf("decode judge0 response: %w", decErr)
		}
		return &decoded, nil
	}
	return nil, lastErr
}

func mapJudge0Response(resp *judge0Response) models.ExecutionResult {
	res := models.ExecutionResult{
		Stdout: decodeB64Ptr(resp.Stdout),
		Stderr: decodeB64Ptr(resp.Stderr),
	}
	if resp.Memory != nil {
		res.MemoryBytes = *resp.Memory * 1024 // Judge0 reports KB
	}
	if resp.Time != nil {
		if secs, err := strconv.ParseFloat(strings.TrimSpace(*resp.Time), 64); err == nil {
			res.DurationMs = int64(secs * 1000)
		}
	}

	msg := strings.TrimSpace(decodeB64Ptr(resp.Message))
	if res.Stderr == "" && msg != "" {
		res.Stderr = msg
	}

	switch resp.Status.ID {
	case 3: // Accepted
		res.ExitCode = 0
	case 5: // Time Limit Exceeded
		res.TimedOut = true
		res.ExitCode = -1
	case 6: // Compilation Error
		res.CompileError = true
		res.ExitCode = 1
	case 7, 8, 9, 10, 11, 12: // Runtime Errors
		res.ExitCode = 1
		if strings.Contains(strings.ToLower(msg+res.Stderr), "memory") || resp.Status.ID == 9 {
			res.OOMKilled = true
		}
	default:
		if resp.Status.ID >= 13 {
			res.ExitCode = 1
			if res.Stderr == "" {
				res.Stderr = resp.Status.Description
			}
		}
	}
	return res
}

func decodeB64Ptr(s *string) string {
	if s == nil || *s == "" {
		return ""
	}
	cleaned := strings.ReplaceAll(*s, "\n", "")
	decoded, err := base64.StdEncoding.DecodeString(cleaned)
	if err != nil {
		return *s
	}
	return string(decoded)
}
