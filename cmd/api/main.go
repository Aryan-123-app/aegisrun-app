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

	pingCtx, pingCancel := context.WithTimeout(context.Background(), 5*time.Second)
	if err := redisClient.Ping(pingCtx); err != nil {
		pingCancel()
		log.Fatalf("[api] failed to connect to Redis: %v", err)
	}
	pingCancel()
	log.Printf("[api] connected to Redis at %s", cfg.RedisAddr)

	catalog := problems.DefaultCatalog()
	router := api.NewRouter(redisClient, catalog, cfg.AllowedOrigins)

	srv := &http.Server{
		Addr:         cfg.APIPort,
		Handler:      router,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 15 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		log.Printf("[api] listening on %s", cfg.APIPort)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("[api] server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	log.Println("[api] shutting down gracefully...")
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer shutdownCancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("[api] shutdown error: %v", err)
	}
}

