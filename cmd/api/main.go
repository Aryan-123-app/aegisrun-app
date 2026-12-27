package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"aegisrun/internal/api"
	"aegisrun/internal/config"
	"aegisrun/internal/problems"
	"aegisrun/internal/queue"
	"aegisrun/internal/sandbox"
	"aegisrun/internal/worker"
)

type closableQueue interface {
	api.JobQueue
	worker.JobStore
	Close() error
}

func main() {
	cfg := config.Load()

	var q closableQueue
	switch cfg.QueueDriver {
	case "memory":
		log.Printf("[api] using in-memory queue (Redis-free mode)")
		q = queue.NewMemoryQueue(256, cfg.ResultTTL)
	case "redis":
		redisClient := queue.NewClient(queue.Options{
			Addr:                cfg.RedisAddr,
			Password:            cfg.RedisPassword,
			DB:                  cfg.RedisDB,
			QueueKey:            cfg.QueueKey,
			EventsChannelPrefix: cfg.EventsChannelPrefix,
			JobStatePrefix:      cfg.JobStatePrefix,
			ResultTTL:           cfg.ResultTTL,
		})
		pingCtx, pingCancel := context.WithTimeout(context.Background(), 5*time.Second)
		if err := redisClient.Ping(pingCtx); err != nil {
			pingCancel()
			log.Fatalf("[api] failed to connect to Redis: %v", err)
		}
		pingCancel()
		log.Printf("[api] connected to Redis at %s", cfg.RedisAddr)
		q = redisClient
	default:
		log.Fatalf("[api] unsupported QUEUE_DRIVER=%q (expected: redis, memory)", cfg.QueueDriver)
	}
	defer q.Close()

	workerCtx, workerCancel := context.WithCancel(context.Background())
	defer workerCancel()

	var closer func() error
	if cfg.EmbeddedWorker {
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
			exec = j
			closer = j.Close
			log.Printf("[api] embedded worker enabled using Judge0 API (%s)", cfg.Judge0URL)
		case "vercel":
			v, err := sandbox.NewVercelRunner(sandbox.VercelConfig{
				Token:          cfg.VercelToken,
				ProjectID:      cfg.VercelProjectID,
				TeamID:         cfg.VercelTeamID,
				SnapshotID:     cfg.VercelSnapshotID,
				Runtime:        cfg.VercelRuntime,
				ExecTimeout:    cfg.ExecTimeout,
				CompileTimeout: cfg.CompileTimeout,
			})
			if err != nil {
				log.Fatalf("[api] failed to initialize Vercel Sandbox runner: %v", err)
			}
			exec = v
			closer = v.Close
			log.Printf("[api] embedded worker enabled using Vercel Sandbox microVMs (runtime=%s)", cfg.VercelRuntime)
		case "wandbox":
			w := sandbox.NewWandboxRunner(sandbox.DefaultWandboxURL)
			exec = w
			closer = w.Close
			log.Printf("[api] embedded worker enabled using Wandbox API (%s)", sandbox.DefaultWandboxURL)
		case "docker":
			r, err := sandbox.NewRunner(cfg.SandboxConfig())
			if err != nil {
				log.Fatalf("[api] failed to initialize Docker sandbox runner: %v", err)
			}
			exec = r
			closer = r.Close
			log.Printf("[api] embedded worker enabled using Docker sandbox")
		default:
			log.Fatalf("[api] unsupported SANDBOX_DRIVER=%q (expected: docker, vercel, judge0, wandbox)", cfg.SandboxDriver)
		}
		go worker.RunPool(workerCtx, cfg, q, exec)
	}
	if closer != nil {
		defer closer()
	}

	catalog := problems.DefaultCatalog()
	router := api.NewRouter(q, catalog, cfg.AllowedOrigins)

	srv := &http.Server{
		Addr:         cfg.APIPort,
		Handler:      router,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 15 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		log.Printf("[api] listening on %s (queue=%s, sandbox=%s, embedded_worker=%v)",
			cfg.APIPort, cfg.QueueDriver, cfg.SandboxDriver, cfg.EmbeddedWorker)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("[api] server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	log.Println("[api] shutting down gracefully...")
	workerCancel()
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer shutdownCancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("[api] shutdown error: %v", err)
	}
}
