package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"aegisrun/internal/config"
	"aegisrun/internal/db"
	"aegisrun/internal/queue"
	"aegisrun/internal/sandbox"
	"aegisrun/internal/worker"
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

	startupCtx, startupCancel := context.WithTimeout(context.Background(), 5*time.Second)
	if err := redisClient.Ping(startupCtx); err != nil {
		startupCancel()
		log.Fatalf("[worker] failed to connect to Redis: %v", err)
	}

	var exec worker.Executor
	switch cfg.SandboxDriver {
	case "judge0":
		j := sandbox.NewJudge0Runner(sandbox.Judge0Config{
			BaseURL:       cfg.Judge0URL,
			APIKey:        cfg.Judge0APIKey,
			APIHost:       cfg.Judge0APIHost,
			ExecTimeout:   cfg.ExecTimeout,
			MemoryLimitKB: int(cfg.MemoryLimitBytes / 1024),
		})
		defer j.Close()
		exec = j
	case "docker":
		runner, err := sandbox.NewRunner(cfg.SandboxConfig())
		if err != nil {
			startupCancel()
			log.Fatalf("[worker] failed to initialize Docker sandbox runner: %v", err)
		}
		defer runner.Close()
		if err := runner.Ping(startupCtx); err != nil {
			startupCancel()
			log.Fatalf("[worker] failed to connect to Docker daemon: %v", err)
		}
		exec = runner
	default:
		startupCancel()
		log.Fatalf("[worker] unsupported SANDBOX_DRIVER=%q (expected: docker, judge0)", cfg.SandboxDriver)
	}
	startupCancel()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		<-stop
		log.Println("[worker] shutdown signal received; draining in-flight jobs...")
		cancel()
	}()

	var saver worker.SubmissionSaver
	if cfg.DatabaseURL != "" {
		dbCtx, dbCancel := context.WithTimeout(context.Background(), 10*time.Second)
		store, err := db.Connect(dbCtx, cfg.DatabaseURL)
		dbCancel()
		if err != nil {
			log.Fatalf("[worker] failed to connect to PostgreSQL: %v", err)
		}
		defer store.Close()
		saver = store
		log.Printf("[worker] connected to PostgreSQL for submission persistence")
	}

	worker.RunPool(ctx, cfg, redisClient, exec, saver)
}
