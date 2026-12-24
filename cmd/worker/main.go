package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"aegisrun/internal/config"
	"aegisrun/internal/judge"
	"aegisrun/internal/models"
	"aegisrun/internal/queue"
	"aegisrun/internal/sandbox"
)

func main() {
	cfg := config.Load()

	redisClient := queue.NewClient(queue.Options{
		Addr:                cfg.RedisAddr,
		Password:            cfg.RedisPassword,
		DB:                  cfg.RedisDB,
		QueueKey:            cfg.QueueKey,
		EventsChannelPrefix: cfg.EventsChannelPrefix,
		JobStatePrefix:      cfg.JobStatePrefix,
		ResultTTL:           cfg.ResultTTL,
	})
	defer redisClient.Close()

	runner, err := sandbox.NewRunner(cfg.SandboxConfig())
	if err != nil {
		log.Fatalf("[worker] failed to initialize Docker sandbox runner: %v", err)
	}
	defer runner.Close()

	startupCtx, startupCancel := context.WithTimeout(context.Background(), 5*time.Second)
	if err := redisClient.Ping(startupCtx); err != nil {
		startupCancel()
		log.Fatalf("[worker] failed to connect to Redis: %v", err)
	}
	if err := runner.Ping(startupCtx); err != nil {
		startupCancel()
		log.Fatalf("[worker] failed to connect to Docker daemon: %v", err)
	}
	startupCancel()

	grader := judge.NewGrader(runner)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		<-stop
		log.Println("[worker] shutdown signal received; draining in-flight jobs...")
		cancel()
	}()

	log.Printf("[worker] starting %d worker goroutine(s) (redis=%s, exec_timeout=%s, compile_timeout=%s)",
		cfg.WorkerCount, cfg.RedisAddr, cfg.ExecTimeout, cfg.CompileTimeout)

	var wg sync.WaitGroup
	for id := 1; id <= cfg.WorkerCount; id++ {
		wg.Add(1)
		go func(workerID int) {
			defer wg.Done()
			runWorker(ctx, workerID, cfg, redisClient, runner, grader)
		}(id)
	}

	wg.Wait()
	log.Println("[worker] all workers stopped cleanly")
}

func runWorker(
	ctx context.Context,
	workerID int,
	cfg config.Config,
	q *queue.Client,
	runner *sandbox.Runner,
	grader *judge.Grader,
) {
	for {
		if ctx.Err() != nil {
			return
		}

		sub, err := q.Dequeue(ctx, 2*time.Second)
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

		processJob(workerID, cfg, q, runner, grader, *sub)
	}
}

func processJob(
	workerID int,
	cfg config.Config,
	q *queue.Client,
	runner *sandbox.Runner,
	grader *judge.Grader,
	sub models.Submission,
) {
	log.Printf("[worker-%d] job=%s lang=%s mode=%s started", workerID, sub.ID, sub.Language, sub.Mode)
	publish := func(evt models.StatusEvent) {
		evt.JobID = sub.ID
		evt.Timestamp = time.Now().UTC()
		pubCtx, pubCancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer pubCancel()
		if err := q.PublishEvent(pubCtx, evt); err != nil {
			log.Printf("[worker-%d] job=%s publish(%s) error: %v", workerID, sub.ID, evt.Stage, err)
		}
	}

	publish(models.StatusEvent{
		Stage:   "Container Attached",
		Message: fmt.Sprintf("Worker #%d provisioning isolated %s container", workerID, sub.Language),
	})

	publish(models.StatusEvent{
		Stage:   "Running",
		Message: "Compiling and executing inside cgroup-limited sandbox",
	})

	jobCtx, jobCancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer jobCancel()

	var result *models.JudgeResult
	var execErr error

	if sub.Mode == models.ModeCustom || len(sub.TestCases) == 0 {
		result, execErr = runCustom(jobCtx, runner, cfg, sub)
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

	publish(models.StatusEvent{
		Stage:    "Completed",
		Message:  string(result.Verdict),
		Terminal: true,
		Result:   result,
	})
}

func runCustom(
	ctx context.Context,
	runner *sandbox.Runner,
	cfg config.Config,
	sub models.Submission,
) (*models.JudgeResult, error) {
	execRes, err := runner.Execute(ctx, models.ExecutionRequest{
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

