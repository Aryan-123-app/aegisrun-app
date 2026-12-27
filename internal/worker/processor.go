package worker

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"aegisrun/internal/config"
	"aegisrun/internal/judge"
	"aegisrun/internal/models"
)

// Executor supports both single custom runs and multi-test-case batched grading.
type Executor interface {
	judge.BatchExecutor
	Execute(ctx context.Context, req models.ExecutionRequest) (models.ExecutionResult, error)
}

// JobStore abstracts Redis or in-memory queue operations required by workers.
type JobStore interface {
	Dequeue(ctx context.Context, timeout time.Duration) (*models.Submission, error)
	PublishEvent(ctx context.Context, evt models.StatusEvent) error
}

// SubmissionSaver persists completed submit-mode runs (e.g. PostgreSQL). Optional.
type SubmissionSaver interface {
	SaveSubmission(ctx context.Context, sub models.Submission, res *models.JudgeResult) error
}

// RunPool launches cfg.WorkerCount goroutines consuming jobs until ctx is canceled.
func RunPool(ctx context.Context, cfg config.Config, store JobStore, executor Executor, savers ...SubmissionSaver) {
	var saver SubmissionSaver
	if len(savers) > 0 {
		saver = savers[0]
	}
	grader := judge.NewGrader(executor)
	log.Printf("[worker] starting %d worker goroutine(s) (queue=%s, sandbox=%s, exec_timeout=%s, compile_timeout=%s)",
		cfg.WorkerCount, cfg.QueueDriver, cfg.SandboxDriver, cfg.ExecTimeout, cfg.CompileTimeout)

	var wg sync.WaitGroup
	for id := 1; id <= cfg.WorkerCount; id++ {
		wg.Add(1)
		go func(workerID int) {
			defer wg.Done()
			runLoop(ctx, workerID, cfg, store, executor, grader, saver)
		}(id)
	}
	wg.Wait()
	log.Println("[worker] all workers stopped cleanly")
}

func runLoop(
	ctx context.Context,
	workerID int,
	cfg config.Config,
	store JobStore,
	executor Executor,
	grader *judge.Grader,
	saver SubmissionSaver,
) {
	for {
		if ctx.Err() != nil {
			return
		}

		sub, err := store.Dequeue(ctx, 2*time.Second)
		if err != nil {
			if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
				return
			}
			log.Printf("[worker-%d] dequeue error: %v", workerID, err)
			time.Sleep(500 * time.Millisecond)
			continue
		}
		if sub == nil {
			continue
		}

		processJob(workerID, cfg, store, executor, grader, saver, *sub)
	}
}

func processJob(
	workerID int,
	cfg config.Config,
	store JobStore,
	executor Executor,
	grader *judge.Grader,
	saver SubmissionSaver,
	sub models.Submission,
) {
	log.Printf("[worker-%d] job=%s lang=%s mode=%s driver=%s started",
		workerID, sub.ID, sub.Language, sub.Mode, cfg.SandboxDriver)

	publish := func(evt models.StatusEvent) {
		evt.JobID = sub.ID
		evt.Timestamp = time.Now().UTC()
		pubCtx, pubCancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer pubCancel()
		if err := store.PublishEvent(pubCtx, evt); err != nil {
			log.Printf("[worker-%d] job=%s publish(%s) error: %v", workerID, sub.ID, evt.Stage, err)
		}
	}

	attachMsg := fmt.Sprintf("Worker #%d provisioning isolated %s container", workerID, sub.Language)
	if cfg.SandboxDriver == "judge0" {
		attachMsg = fmt.Sprintf("Worker #%d routing %s job to Judge0 sandbox API", workerID, sub.Language)
	}
	publish(models.StatusEvent{
		Stage:   "Container Attached",
		Message: attachMsg,
	})

	publish(models.StatusEvent{
		Stage:   "Running",
		Message: "Compiling and executing inside isolated sandbox",
	})

	jobCtx, jobCancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer jobCancel()

	var result *models.JudgeResult
	var execErr error

	if sub.Mode == models.ModeCustom || len(sub.TestCases) == 0 {
		result, execErr = runCustom(jobCtx, executor, cfg, sub)
	} else {
		result, execErr = grader.Grade(jobCtx, sub, judge.Options{
			ExecTimeout:        cfg.ExecTimeout,
			CompileTimeout:     cfg.CompileTimeout,
			StopOnFirstFailure: sub.Mode == models.ModeSubmit,
		})
	}

	if execErr != nil {
		log.Printf("[worker-%d] job=%s failed: %v", workerID, sub.ID, execErr)
		publish(models.StatusEvent{
			Stage:    "Completed",
			Message:  string(models.VerdictInternalError),
			Terminal: true,
			Result: &models.JudgeResult{
				SubmissionID: sub.ID,
				Language:     sub.Language,
				Verdict:      models.VerdictInternalError,
				ErrorMessage: execErr.Error(),
			},
		})
		return
	}

	log.Printf("[worker-%d] job=%s verdict=%s passed=%d/%d max_ms=%d mem=%dB",
		workerID, sub.ID, result.Verdict, result.PassedCount, result.TotalCount, result.MaxDurationMs, result.PeakMemoryBytes)

	// Only persist submit-mode runs (never Run or Custom checks).
	if saver != nil && sub.Mode == models.ModeSubmit && sub.ProblemID != "" {
		saveCtx, saveCancel := context.WithTimeout(context.Background(), 5*time.Second)
		if err := saver.SaveSubmission(saveCtx, sub, result); err != nil {
			log.Printf("[worker-%d] job=%s save submission error: %v", workerID, sub.ID, err)
		}
		saveCancel()
	}

	publish(models.StatusEvent{
		Stage:    "Completed",
		Message:  string(result.Verdict),
		Terminal: true,
		Result:   result,
	})
}

func runCustom(
	ctx context.Context,
	executor Executor,
	cfg config.Config,
	sub models.Submission,
) (*models.JudgeResult, error) {
	execRes, err := executor.Execute(ctx, models.ExecutionRequest{
		Language:       sub.Language,
		SourceCode:     sub.SourceCode,
		Stdin:          sub.CustomInput,
		ExecTimeout:    cfg.ExecTimeout,
		CompileTimeout: cfg.CompileTimeout,
	})
	if err != nil {
		return nil, err
	}

	verdict := models.VerdictExecuted
	switch {
	case execRes.CompileError && execRes.TimedOut:
		verdict = models.VerdictTimeLimitExceeded
	case execRes.CompileError:
		verdict = models.VerdictCompilationError
	case execRes.TimedOut:
		verdict = models.VerdictTimeLimitExceeded
	case execRes.OOMKilled:
		verdict = models.VerdictMemoryLimitExceeded
	case execRes.ExitCode != 0:
		verdict = models.VerdictRuntimeError
	}

	jr := &models.JudgeResult{
		SubmissionID:      sub.ID,
		Language:          sub.Language,
		Verdict:           verdict,
		MaxDurationMs:     execRes.DurationMs,
		TotalDurationMs:   execRes.DurationMs,
		CompileDurationMs: execRes.CompileDurationMs,
		PeakMemoryBytes:   execRes.MemoryBytes,
		TestResults: []models.TestCaseResult{
			{
				TestCaseID:  0,
				Verdict:     verdict,
				Passed:      verdict == models.VerdictExecuted,
				Stdout:      execRes.Stdout,
				Stderr:      execRes.Stderr,
				ExitCode:    execRes.ExitCode,
				DurationMs:  execRes.DurationMs,
				MemoryBytes: execRes.MemoryBytes,
			},
		},
	}
	if execRes.CompileError {
		jr.CompileOutput = execRes.Stderr
	}
	return jr, nil
}

