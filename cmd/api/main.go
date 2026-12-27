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
	"aegisrun/internal/auth"
	"aegisrun/internal/config"
	"aegisrun/internal/db"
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

	// Optional PostgreSQL persistence (Neon / Supabase / local Postgres).
	// Falls back cleanly to in-memory catalog when DATABASE_URL is empty.
	seedCatalog := problems.DefaultCatalog()
	var problemCatalog api.ProblemCatalog = seedCatalog
	var pgStore *db.Store
	var saver worker.SubmissionSaver
	var userStore api.UserStore

	if cfg.DatabaseURL != "" {
		dbCtx, dbCancel := context.WithTimeout(context.Background(), 15*time.Second)
		store, err := db.Connect(dbCtx, cfg.DatabaseURL)
		if err != nil {
			dbCancel()
			log.Fatalf("[api] failed to connect to PostgreSQL: %v", err)
		}
		if err := store.Migrate(dbCtx); err != nil {
			dbCancel()
			store.Close()
			log.Fatalf("[api] failed to migrate PostgreSQL schema: %v", err)
		}
		if err := store.SeedFromCatalog(dbCtx, seedCatalog); err != nil {
			dbCancel()
			store.Close()
			log.Fatalf("[api] failed to seed problems: %v", err)
		}
		dbCancel()
		pgStore = store
		problemCatalog = store
		userStore = store
		saver = store
		defer pgStore.Close()
		log.Printf("[api] connected to PostgreSQL, schema migrated & problems seeded")
	} else {
		log.Printf("[api] DATABASE_URL not set; running with in-memory problem catalog (auth/sync disabled)")
	}

	jwtManager := auth.NewManager(cfg.JWTSecret)
	authHandler := api.NewAuthHandler(
		userStore,
		jwtManager,
		api.GitHubOAuthConfig{
			ClientID:     cfg.GitHubClientID,
			ClientSecret: cfg.GitHubClientSecret,
			CallbackURL:  cfg.GitHubCallbackURL,
			FrontendURL:  cfg.FrontendURL,
		},
		api.GoogleOAuthConfig{
			ClientID:     cfg.GoogleClientID,
			ClientSecret: cfg.GoogleClientSecret,
			CallbackURL:  cfg.GoogleCallbackURL,
			FrontendURL:  cfg.FrontendURL,
		},
	)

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
		go worker.RunPool(workerCtx, cfg, q, exec, saver)
	}
	if closer != nil {
		defer closer()
	}

	router := api.NewRouter(q, problemCatalog, cfg.AllowedOrigins, authHandler)

	srv := &http.Server{
		Addr:         cfg.APIPort,
		Handler:      router,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 15 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		log.Printf("[api] listening on %s (queue=%s, sandbox=%s, embedded_worker=%v, db=%v)",
			cfg.APIPort, cfg.QueueDriver, cfg.SandboxDriver, cfg.EmbeddedWorker, pgStore != nil)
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
