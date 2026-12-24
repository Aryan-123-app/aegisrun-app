package config

import (
	"os"
	"strconv"
	"strings"
	"time"

	"aegisrun/internal/sandbox"
)

// Config centralizes environment-driven settings for the API server and worker pool.
type Config struct {
	APIPort             string
	RedisAddr           string
	RedisPassword       string
	RedisDB             int
	QueueKey            string
	EventsChannelPrefix string
	JobStatePrefix      string
	ResultTTL           time.Duration

	WorkerCount      int
	ExecTimeout      time.Duration
	CompileTimeout   time.Duration
	MemoryLimitBytes int64
	NanoCPUs         int64
	PidsLimit        int64

	AllowedOrigins []string
}

// Load reads configuration from environment variables, falling back to safe local defaults.
func Load() Config {
	return Config{
		APIPort:             getEnv("API_PORT", ":8080"),
		RedisAddr:           getEnv("REDIS_ADDR", "localhost:6379"),
		RedisPassword:       os.Getenv("REDIS_PASSWORD"),
		RedisDB:             getEnvInt("REDIS_DB", 0),
		QueueKey:            getEnv("QUEUE_KEY", "aegisrun:jobs"),
		EventsChannelPrefix: getEnv("EVENTS_CHANNEL_PREFIX", "aegisrun:events:"),
		JobStatePrefix:      getEnv("JOB_STATE_PREFIX", "aegisrun:job:"),
		ResultTTL:           getEnvDuration("RESULT_TTL", 1*time.Hour),

		WorkerCount:      getEnvInt("WORKER_COUNT", 4),
		ExecTimeout:      getEnvDuration("EXEC_TIMEOUT", sandbox.DefaultExecTimeout),
		CompileTimeout:   getEnvDuration("COMPILE_TIMEOUT", sandbox.DefaultCompileTimeout),
		MemoryLimitBytes: getEnvInt64("MEMORY_LIMIT_BYTES", sandbox.DefaultMemoryLimitBytes),
		NanoCPUs:         getEnvInt64("NANO_CPUS", sandbox.DefaultNanoCPUs),
		PidsLimit:        getEnvInt64("PIDS_LIMIT", sandbox.DefaultPidsLimit),

		AllowedOrigins: getEnvCSV("ALLOWED_ORIGINS", []string{"*"}),
	}
}

// SandboxConfig converts resource settings into a sandbox.Config.
func (c Config) SandboxConfig() sandbox.Config {
	return sandbox.Config{
		MemoryLimitBytes: c.MemoryLimitBytes,
		NanoCPUs:         c.NanoCPUs,
		PidsLimit:        c.PidsLimit,
		ExecTimeout:      c.ExecTimeout,
		CompileTimeout:   c.CompileTimeout,
	}
}

func getEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	if n, err := strconv.Atoi(v); err == nil && n > 0 {
		return n
	}
	return fallback
}

func getEnvInt64(key string, fallback int64) int64 {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	if n, err := strconv.ParseInt(v, 10, 64); err == nil && n > 0 {
		return n
	}
	return fallback
}

func getEnvDuration(key string, fallback time.Duration) time.Duration {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	if d, err := time.ParseDuration(v); err == nil && d > 0 {
		return d
	}
	return fallback
}

func getEnvCSV(key string, fallback []string) []string {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimSpace(p); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	if len(out) == 0 {
		return fallback
	}
	return out
}

