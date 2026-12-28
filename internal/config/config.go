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
	QueueDriver         string
	SandboxDriver       string
	EmbeddedWorker      bool
	Judge0URL           string
	Judge0APIKey        string
	Judge0APIHost       string
	VercelToken         string
	VercelProjectID     string
	VercelTeamID        string
	VercelSnapshotID    string
	VercelRuntime       string

	DatabaseURL         string
	JWTSecret           string
	GitHubClientID      string
	GitHubClientSecret  string
	GitHubCallbackURL   string
	GoogleClientID      string
	GoogleClientSecret  string
	GoogleCallbackURL   string
	FrontendURL         string

	SMTPHost            string
	SMTPPort            string
	SMTPUser            string
	SMTPPass            string
	SMTPFrom            string
	SupportToEmail      string
	BrevoAPIKey         string
	ResendAPIKey        string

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
	apiPort := getEnv("API_PORT", "")
	if apiPort == "" {
		if p := getEnv("PORT", ""); p != "" {
			if strings.HasPrefix(p, ":") {
				apiPort = p
			} else {
				apiPort = ":" + p
			}
		} else {
			apiPort = ":8080"
		}
	}

	queueDriver := strings.ToLower(getEnv("QUEUE_DRIVER", "redis"))
	sandboxDriver := strings.ToLower(getEnv("SANDBOX_DRIVER", "docker"))
	embeddedWorker := getEnvBool("EMBEDDED_WORKER", queueDriver == "memory")

	return Config{
		APIPort:             apiPort,
		QueueDriver:         queueDriver,
		SandboxDriver:       sandboxDriver,
		EmbeddedWorker:      embeddedWorker,
		Judge0URL:           getEnv("JUDGE0_URL", sandbox.DefaultJudge0BaseURL),
		Judge0APIKey:        strings.TrimSpace(os.Getenv("JUDGE0_API_KEY")),
		Judge0APIHost:       strings.TrimSpace(os.Getenv("JUDGE0_API_HOST")),
		VercelToken:         strings.TrimSpace(os.Getenv("VERCEL_TOKEN")),
		VercelProjectID:     strings.TrimSpace(os.Getenv("VERCEL_PROJECT_ID")),
		VercelTeamID:        strings.TrimSpace(os.Getenv("VERCEL_TEAM_ID")),
		VercelSnapshotID:    strings.TrimSpace(os.Getenv("VERCEL_SANDBOX_SNAPSHOT_ID")),
		VercelRuntime:       getEnv("VERCEL_SANDBOX_RUNTIME", "python3.13"),

		DatabaseURL:         strings.TrimSpace(os.Getenv("DATABASE_URL")),
		JWTSecret:           strings.TrimSpace(os.Getenv("JWT_SECRET")),
		GitHubClientID:      strings.TrimSpace(os.Getenv("GITHUB_CLIENT_ID")),
		GitHubClientSecret:  strings.TrimSpace(os.Getenv("GITHUB_CLIENT_SECRET")),
		GitHubCallbackURL:   strings.TrimSpace(os.Getenv("GITHUB_CALLBACK_URL")),
		GoogleClientID:      strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_ID")),
		GoogleClientSecret:  strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_SECRET")),
		GoogleCallbackURL:   strings.TrimSpace(os.Getenv("GOOGLE_CALLBACK_URL")),
		FrontendURL:         strings.TrimSpace(os.Getenv("FRONTEND_URL")),

		SMTPHost:            getEnv("SMTP_HOST", "smtp.gmail.com"),
		SMTPPort:            getEnv("SMTP_PORT", "587"),
		SMTPUser:            strings.TrimSpace(os.Getenv("SMTP_USER")),
		SMTPPass:            strings.TrimSpace(os.Getenv("SMTP_PASS")),
		SMTPFrom:            strings.TrimSpace(os.Getenv("SMTP_FROM")),
		SupportToEmail:      strings.TrimSpace(os.Getenv("SUPPORT_TO_EMAIL")),
		BrevoAPIKey:         strings.TrimSpace(os.Getenv("BREVO_API_KEY")),
		ResendAPIKey:        strings.TrimSpace(os.Getenv("RESEND_API_KEY")),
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

func getEnvBool(key string, fallback bool) bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
	switch v {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	default:
		return fallback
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

