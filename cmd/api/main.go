package main

import (
	"context"
	"errors"
	"fmt"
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
	"aegisrun/internal/mailer"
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
	if err := run(); err != nil {
		log.Fatalf("[api] %v", err)
	}
}

func run() error {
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
		err := redisClient.Ping(pingCtx)
		pingCancel()
		if err != nil {
			_ = redisClient.Close()
			return fmt.Errorf("failed to connect to Redis: %w", err)
		}
		log.Printf("[api] connected to Redis at %s", cfg.RedisAddr)
		q = redisClient
	default:
		return fmt.Errorf("unsupported QUEUE_DRIVER=%q (expected: redis, memory)", cfg.QueueDriver)
	}
	defer func() {
		if err := q.Close(); err != nil {
			log.Printf("[api] queue close error: %v", err)
		}
	}()

	// Optional PostgreSQL persistence (Neon / Supabase / local Postgres).
	// Falls back cleanly to in-memory catalog when DATABASE_URL is empty.
	seedCatalog := problems.DefaultCatalog()
	var problemCatalog api.ProblemCatalog = seedCatalog
	var pgStore *db.Store
	var saver worker.SubmissionSaver
	var userStore api.UserStore

	if cfg.DatabaseURL != "" {
		dbCtx, dbCancel := context.WithTimeout(context.Background(), 30*time.Second)
		store, err := db.Connect(dbCtx, cfg.DatabaseURL)
		if err != nil {
			dbCancel()
			return fmt.Errorf("failed to connect to PostgreSQL: %w", err)
		}
		if err := store.Migrate(dbCtx); err != nil {
			dbCancel()
			store.Close()
			return fmt.Errorf("failed to migrate PostgreSQL schema: %w", err)
		}
		if err := store.SeedFromCatalog(dbCtx, seedCatalog); err != nil {
			dbCancel()
			store.Close()
			return fmt.Errorf("failed to seed problems: %w", err)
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

	gmailMailer := mailer.New(mailer.Config{
		Host:         cfg.SMTPHost,
		Port:         cfg.SMTPPort,
		User:         cfg.SMTPUser,
		Pass:         cfg.SMTPPass,
		From:         cfg.SMTPFrom,
		SupportTo:    cfg.SupportToEmail,
		BrevoAPIKey:  cfg.BrevoAPIKey,
		ResendAPIKey: cfg.ResendAPIKey,
	})
	authHandler.SetMailer(gmailMailer)
	if gmailMailer.Enabled() {
		log.Printf("[api] email mailer enabled (transport=%s)", gmailMailer.Transport())
	} else {
		log.Printf("[api] no email transport configured (set BREVO_API_KEY, RESEND_API_KEY, or SMTP_USER/SMTP_PASS); email features disabled")
	}

	var closer func() error
	var exec worker.Executor
	if cfg.EmbeddedWorker {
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
				return fmt.Errorf("failed to initialize Vercel Sandbox runner: %w", err)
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
				return fmt.Errorf("failed to initialize Docker sandbox runner: %w", err)
			}
			exec = r
			closer = r.Close
			log.Printf("[api] embedded worker enabled using Docker sandbox")
		default:
			return fmt.Errorf("unsupported SANDBOX_DRIVER=%q (expected: docker, vercel, judge0, wandbox)", cfg.SandboxDriver)
		}
		defer func() {
			if closer != nil {
				if err := closer(); err != nil {
					log.Printf("[api] sandbox runner close error: %v", err)
				}
			}
		}()

		workerCtx, workerCancel := context.WithCancel(context.Background())
		workerDone := make(chan struct{})
		go func() {
			defer close(workerDone)
			worker.RunPool(workerCtx, cfg, q, exec, saver)
		}()
		defer func() {
			workerCancel()
			select {
			case <-workerDone:
			case <-time.After(10 * time.Second):
				log.Printf("[api] timed out waiting for embedded worker pool to stop")
			}
		}()
	}

	router := api.NewRouter(q, problemCatalog, cfg.AllowedOrigins, authHandler)

	srv := &http.Server{
		Addr:         cfg.APIPort,
		Handler:      router,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 15 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("[api] listening on %s (queue=%s, sandbox=%s, embedded_worker=%v, db=%v)",
			cfg.APIPort, cfg.QueueDriver, cfg.SandboxDriver, cfg.EmbeddedWorker, pgStore != nil)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- fmt.Errorf("server error: %w", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	defer signal.Stop(stop)

	select {
	case err := <-errCh:
		return err
	case <-stop:
	}

	log.Println("[api] shutting down gracefully...")
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer shutdownCancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("[api] shutdown error: %v", err)
	}
	return nil
}
