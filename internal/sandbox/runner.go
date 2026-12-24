package sandbox

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/client"
	"github.com/docker/docker/pkg/stdcopy"

	"aegisrun/internal/models"
)

const (
	// Non-negotiable security and resource limits enforced on every sandbox container.
	DefaultMemoryLimitBytes int64 = 128 * 1024 * 1024 // 128 MB RAM hard ceiling (swap disabled)
	DefaultNanoCPUs         int64 = 500_000_000       // 0.5 vCPU core
	DefaultPidsLimit        int64 = 50                // Neutralize fork bombs

	DefaultExecTimeout    = 3 * time.Second // Execution timeout per test case
	DefaultCompileTimeout = 5 * time.Second // Compilation timeout for C++ / Go
	DefaultCleanupTimeout = 10 * time.Second

	// DefaultMaxOutputBytes caps captured stdout/stderr per stream to protect the host worker.
	DefaultMaxOutputBytes = 1 * 1024 * 1024 // 1 MB

	exitCodeSIGKILL = 137
)

// Config holds configurable limits for the Docker sandbox runner.
// Zero values fall back to the non-negotiable defaults above.
type Config struct {
	MemoryLimitBytes int64
	NanoCPUs         int64
	PidsLimit        int64
	ExecTimeout      time.Duration
	CompileTimeout   time.Duration
	MaxOutputBytes   int
}

func (c Config) withDefaults() Config {
	if c.MemoryLimitBytes <= 0 {
		c.MemoryLimitBytes = DefaultMemoryLimitBytes
	}
	if c.NanoCPUs <= 0 {
		c.NanoCPUs = DefaultNanoCPUs
	}
	if c.PidsLimit <= 0 {
		c.PidsLimit = DefaultPidsLimit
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
	return c
}

// BatchOptions customizes a multi-input execution inside a single ephemeral container.
type BatchOptions struct {
	ExecTimeout    time.Duration
	CompileTimeout time.Duration
	// ShouldStop is invoked after each test case executes. Returning true halts the batch early.
	ShouldStop func(index int, res models.ExecutionResult) bool
}

// BatchResult holds compilation telemetry and ordered execution results for a batch.
type BatchResult struct {
	CompileError      bool
	CompileTimedOut   bool
	CompileOutput     string
	CompileDurationMs int64
	Results           []models.ExecutionResult
}

// Runner orchestrates isolated, ephemeral Docker containers using the official Docker Engine SDK.
type Runner struct {
	cli *client.Client
	cfg Config
}

// NewRunner initializes a Docker client from environment variables and applies security defaults.
func NewRunner(cfg Config) (*Runner, error) {
	cli, err := client.NewClientWithOpts(client.FromEnv, client.WithAPIVersionNegotiation())
	if err != nil {
		return nil, fmt.Errorf("create docker client: %w", err)
	}
	return &Runner{
		cli: cli,
		cfg: cfg.withDefaults(),
	}, nil
}

// NewRunnerWithClient allows injecting a pre-configured Docker client (useful for custom sockets or tests).
func NewRunnerWithClient(cli *client.Client, cfg Config) *Runner {
	return &Runner{
		cli: cli,
		cfg: cfg.withDefaults(),
	}
}

// Config returns the effective runner configuration.
func (r *Runner) Config() Config {
	return r.cfg
}

// Ping verifies connectivity to the Docker daemon.
func (r *Runner) Ping(ctx context.Context) error {
	if _, err := r.cli.Ping(ctx); err != nil {
		return fmt.Errorf("docker daemon unreachable: %w", err)
	}
	return nil
}

// Close releases underlying Docker client resources.
func (r *Runner) Close() error {
	if r.cli == nil {
		return nil
	}
	return r.cli.Close()
}

// buildContainerConfig creates an isolated, network-disabled container configuration.
func buildContainerConfig(spec LanguageSpec, ttl time.Duration) *container.Config {
	sleepSeconds := int(math.Ceil(ttl.Seconds()))
	if sleepSeconds < 60 {
		sleepSeconds = 60
	}
	if sleepSeconds > 300 {
		sleepSeconds = 300
	}

	return &container.Config{
		Image:           spec.Image,
		Cmd:             []string{"sh", "-c", fmt.Sprintf("sleep %d", sleepSeconds)},
		WorkingDir:      "/tmp",
		NetworkDisabled: true, // Non-negotiable Rule 1: Zero network access
		Tty:             false, // Required for stdcopy stdout/stderr multiplexing
		AttachStdout:    false,
		AttachStderr:    false,
		OpenStdin:       false,
	}
}

// buildHostConfig enforces strict Linux cgroup resource quotas and runtime hardening.
func buildHostConfig(cfg Config) *container.HostConfig {
	pidsLimit := cfg.PidsLimit
	return &container.HostConfig{
		AutoRemove:  false, // Managed via explicit defer ContainerRemove(Force: true)
		SecurityOpt: []string{"no-new-privileges:true"},
		Resources: container.Resources{
			Memory:     cfg.MemoryLimitBytes, // Non-negotiable Rule 2a: Hard RAM ceiling
			MemorySwap: cfg.MemoryLimitBytes, // Non-negotiable Rule 2b: Disable swap (OOM kills immediately)
			NanoCPUs:   cfg.NanoCPUs,         // Non-negotiable Rule 2c: CPU quota (0.5 vCPU)
			PidsLimit:  &pidsLimit,           // Non-negotiable Rule 2d: Neutralize fork bombs
		},
	}
}

// Execute compiles (if required) and runs a single source/stdin payload in an isolated container.
func (r *Runner) Execute(ctx context.Context, req models.ExecutionRequest) (models.ExecutionResult, error) {
	batch, err := r.ExecuteBatch(ctx, req.Language, req.SourceCode, []string{req.Stdin}, BatchOptions{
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
		return models.ExecutionResult{}, errors.New("sandbox produced no execution result")
	}

	res := batch.Results[0]
	res.CompileDurationMs = batch.CompileDurationMs
	return res, nil
}

// ExecuteBatch compiles once inside a fresh isolated container and runs each stdin payload
// with independent hard timeouts, log demultiplexing, and peak memory tracking.
// The container is always forcibly removed in a defer block with a fresh context.Background().
func (r *Runner) ExecuteBatch(ctx context.Context, lang models.Language, sourceCode string, stdins []string, opts BatchOptions) (*BatchResult, error) {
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
		execTimeout = r.cfg.ExecTimeout
	}
	compileTimeout := opts.CompileTimeout
	if compileTimeout <= 0 {
		compileTimeout = r.cfg.CompileTimeout
	}

	ttl := compileTimeout + time.Duration(len(stdins))*execTimeout + 30*time.Second
	containerCfg := buildContainerConfig(spec, ttl)
	hostCfg := buildHostConfig(r.cfg)

	createResp, err := r.cli.ContainerCreate(ctx, containerCfg, hostCfg, nil, nil, "")
	if err != nil {
		return nil, fmt.Errorf("create sandbox container (%s): %w", spec.Image, err)
	}
	containerID := createResp.ID

	// Non-negotiable Rule 5: Zero leaked containers.
	// Always use a fresh context.Background() so cleanup runs even after execution timeout/cancellation.
	defer func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), DefaultCleanupTimeout)
		defer cancel()
		_ = r.cli.ContainerRemove(cleanupCtx, containerID, container.RemoveOptions{
			Force:         true,
			RemoveVolumes: true,
		})
	}()

	if err := r.cli.ContainerStart(ctx, containerID, container.StartOptions{}); err != nil {
		return nil, fmt.Errorf("start sandbox container: %w", err)
	}

	// Step 1: Inject user source code via base64 encoding.
	writeRes, err := r.execCommand(ctx, containerID, BuildWriteSourceCmd(spec, sourceCode), 5*time.Second, false)
	if err != nil {
		return nil, fmt.Errorf("write source code: %w", err)
	}
	if writeRes.TimedOut || writeRes.ExitCode != 0 {
		return nil, fmt.Errorf("failed to inject source file (exit %d): %s", writeRes.ExitCode, strings.TrimSpace(writeRes.Stderr))
	}

	batchResult := &BatchResult{
		Results: make([]models.ExecutionResult, 0, len(stdins)),
	}

	// Step 2: Compile for compiled languages (C++, Go) with hard compile timeout.
	if spec.RequiresBuild {
		compileRes, err := r.execCommand(ctx, containerID, BuildCompileCmd(spec), compileTimeout, true)
		if err != nil {
			return nil, fmt.Errorf("compile step: %w", err)
		}
		batchResult.CompileDurationMs = compileRes.DurationMs

		if compileRes.TimedOut {
			batchResult.CompileError = true
			batchResult.CompileTimedOut = true
			batchResult.CompileOutput = fmt.Sprintf("Compilation timed out after %s", compileTimeout)
			return batchResult, nil
		}
		if compileRes.ExitCode != 0 {
			batchResult.CompileError = true
			output := strings.TrimSpace(compileRes.Stderr)
			if output == "" {
				output = strings.TrimSpace(compileRes.Stdout)
			}
			if output == "" && compileRes.OOMKilled {
				output = "Compiler terminated due to memory limit exceeded (128 MB)"
			}
			batchResult.CompileOutput = output
			return batchResult, nil
		}
	}

	// Step 3: Execute each stdin payload with hard execution timeout and peak RAM sampling.
	for i, stdin := range stdins {
		execRes, err := r.execCommand(ctx, containerID, BuildRunCmd(spec, stdin), execTimeout, true)
		if err != nil {
			return nil, fmt.Errorf("execute test input %d: %w", i+1, err)
		}
		batchResult.Results = append(batchResult.Results, execRes)

		// Destroy container immediately on timeout or OOM so no runaway process persists.
		if execRes.TimedOut || execRes.OOMKilled {
			break
		}
		if opts.ShouldStop != nil && opts.ShouldStop(i, execRes) {
			break
		}
	}

	return batchResult, nil
}

// execCommand executes a command inside an active container, enforcing timeout, demuxing
// stdout/stderr via stdcopy.StdCopy, and optionally tracking memory usage.
func (r *Runner) execCommand(
	parentCtx context.Context,
	containerID string,
	cmd []string,
	timeout time.Duration,
	trackMemory bool,
) (models.ExecutionResult, error) {
	execCtx, cancel := context.WithTimeout(parentCtx, timeout)
	defer cancel()

	execCreate, err := r.cli.ContainerExecCreate(execCtx, containerID, container.ExecOptions{
		Cmd:          cmd,
		AttachStdout: true,
		AttachStderr: true,
		Tty:          false,
	})
	if err != nil {
		if errors.Is(execCtx.Err(), context.DeadlineExceeded) {
			return models.ExecutionResult{TimedOut: true, DurationMs: timeout.Milliseconds()}, nil
		}
		return models.ExecutionResult{}, fmt.Errorf("exec create: %w", err)
	}

	hijacked, err := r.cli.ContainerExecAttach(execCtx, execCreate.ID, container.ExecAttachOptions{
		Tty: false,
	})
	if err != nil {
		if errors.Is(execCtx.Err(), context.DeadlineExceeded) {
			return models.ExecutionResult{TimedOut: true, DurationMs: timeout.Milliseconds()}, nil
		}
		return models.ExecutionResult{}, fmt.Errorf("exec attach: %w", err)
	}
	defer hijacked.Close()

	var peakMemory atomic.Uint64
	var statsCancel context.CancelFunc
	var statsWG sync.WaitGroup
	if trackMemory {
		var statsCtx context.Context
		statsCtx, statsCancel = context.WithCancel(context.Background())
		statsWG.Add(1)
		go func() {
			defer statsWG.Done()
			r.sampleMemoryLoop(statsCtx, containerID, &peakMemory)
		}()
	}

	stdoutBuf := newLimitedBuffer(r.cfg.MaxOutputBytes)
	stderrBuf := newLimitedBuffer(r.cfg.MaxOutputBytes)

	start := time.Now()
	copyDone := make(chan error, 1)
	go func() {
		// Non-negotiable Rule 6: Cleanly demultiplex stdout and stderr via stdcopy.StdCopy.
		_, copyErr := stdcopy.StdCopy(stdoutBuf, stderrBuf, hijacked.Reader)
		copyDone <- copyErr
	}()

	var copyErr error
	timedOut := false

	select {
	case copyErr = <-copyDone:
	case <-execCtx.Done():
		timedOut = errors.Is(execCtx.Err(), context.DeadlineExceeded)
		hijacked.Close()
		// Drain goroutine briefly so it does not leak.
		select {
		case <-copyDone:
		case <-time.After(250 * time.Millisecond):
		}
		if !timedOut && parentCtx.Err() != nil {
			if statsCancel != nil {
				statsCancel()
				statsWG.Wait()
			}
			return models.ExecutionResult{}, parentCtx.Err()
		}
	}
	elapsed := time.Since(start)

	if statsCancel != nil {
		statsCancel()
		statsWG.Wait()
	}

	if trackMemory && !timedOut {
		if mem := r.sampleMemoryOnce(containerID); mem > peakMemory.Load() {
			peakMemory.Store(mem)
		}
	}

	result := models.ExecutionResult{
		Stdout:          stdoutBuf.String(),
		Stderr:          stderrBuf.String(),
		DurationMs:      elapsed.Milliseconds(),
		MemoryBytes:     peakMemory.Load(),
		TimedOut:        timedOut,
		OutputTruncated: stdoutBuf.truncated || stderrBuf.truncated,
	}

	if timedOut {
		result.ExitCode = -1
		if result.Stderr == "" {
			result.Stderr = fmt.Sprintf("Time Limit Exceeded (%s)", timeout)
		}
		return result, nil
	}

	if copyErr != nil && !errors.Is(copyErr, io.EOF) {
		return models.ExecutionResult{}, fmt.Errorf("demux exec logs: %w", copyErr)
	}

	inspectCtx, inspectCancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer inspectCancel()

	execInspect, err := r.cli.ContainerExecInspect(inspectCtx, execCreate.ID)
	if err != nil {
		return models.ExecutionResult{}, fmt.Errorf("exec inspect: %w", err)
	}
	result.ExitCode = execInspect.ExitCode

	containerOOM := false
	if cInspect, err := r.cli.ContainerInspect(inspectCtx, containerID); err == nil && cInspect.State != nil {
		containerOOM = cInspect.State.OOMKilled
	}
	if containerOOM || result.ExitCode == exitCodeSIGKILL {
		result.OOMKilled = true
	}

	return result, nil
}

type containerStatsPayload struct {
	MemoryStats struct {
		Usage    uint64            `json:"usage"`
		MaxUsage uint64            `json:"max_usage"`
		Stats    map[string]uint64 `json:"stats"`
	} `json:"memory_stats"`
}

func (r *Runner) sampleMemoryLoop(ctx context.Context, containerID string, peak *atomic.Uint64) {
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()

	for {
		if mem := r.sampleMemoryOnceWithCtx(ctx, containerID); mem > peak.Load() {
			peak.Store(mem)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (r *Runner) sampleMemoryOnce(containerID string) uint64 {
	ctx, cancel := context.WithTimeout(context.Background(), 400*time.Millisecond)
	defer cancel()
	return r.sampleMemoryOnceWithCtx(ctx, containerID)
}

func (r *Runner) sampleMemoryOnceWithCtx(parentCtx context.Context, containerID string) uint64 {
	ctx, cancel := context.WithTimeout(parentCtx, 350*time.Millisecond)
	defer cancel()

	statsResp, err := r.cli.ContainerStatsOneShot(ctx, containerID)
	if err != nil {
		return 0
	}
	defer statsResp.Body.Close()

	var payload containerStatsPayload
	if err := json.NewDecoder(statsResp.Body).Decode(&payload); err != nil {
		return 0
	}

	// cgroup v1 reports cumulative max_usage; cgroup v2 typically leaves max_usage as 0.
	if payload.MemoryStats.MaxUsage > 0 {
		return payload.MemoryStats.MaxUsage
	}
	if payload.MemoryStats.Usage > 0 {
		return payload.MemoryStats.Usage
	}
	if anon, ok := payload.MemoryStats.Stats["anon"]; ok && anon > 0 {
		return anon
	}
	return 0
}

// limitedBuffer captures up to maxBytes and silently discards the remainder while setting truncated.
type limitedBuffer struct {
	buf       bytes.Buffer
	maxBytes  int
	truncated bool
}

func newLimitedBuffer(maxBytes int) *limitedBuffer {
	return &limitedBuffer{maxBytes: maxBytes}
}

func (l *limitedBuffer) Write(p []byte) (int, error) {
	remaining := l.maxBytes - l.buf.Len()
	if remaining <= 0 {
		l.truncated = true
		return len(p), nil
	}
	if len(p) > remaining {
		l.truncated = true
		_, _ = l.buf.Write(p[:remaining])
		return len(p), nil
	}
	_, _ = l.buf.Write(p)
	return len(p), nil
}

func (l *limitedBuffer) String() string {
	return l.buf.String()
}

