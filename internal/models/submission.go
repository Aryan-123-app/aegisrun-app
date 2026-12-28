package models

import "time"

// Language identifies a supported sandbox execution runtime.
type Language string

const (
	LanguagePython Language = "python"
	LanguageCPP    Language = "cpp"
	LanguageJava   Language = "java"
	LanguageGo     Language = "go"
)

// Verdict represents the final grading outcome of a submission or test case.
type Verdict string

const (
	VerdictPending             Verdict = "Pending"
	VerdictExecuted            Verdict = "Executed"
	VerdictAccepted            Verdict = "Accepted"
	VerdictWrongAnswer         Verdict = "Wrong Answer"
	VerdictTimeLimitExceeded   Verdict = "Time Limit Exceeded"
	VerdictMemoryLimitExceeded Verdict = "Memory Limit Exceeded"
	VerdictCompilationError    Verdict = "Compilation Error"
	VerdictRuntimeError        Verdict = "Runtime Error"
	VerdictInternalError       Verdict = "Internal Error"
)

// SubmissionMode controls whether a submission runs sample tests, all hidden tests, or custom stdin.
type SubmissionMode string

const (
	ModeRun    SubmissionMode = "run"
	ModeSubmit SubmissionMode = "submit"
	ModeCustom SubmissionMode = "custom"
)

// Submission represents a user's code execution request entering the platform.
type Submission struct {
	ID          string         `json:"id"`
	UserID      string         `json:"user_id,omitempty"`
	ProblemID   string         `json:"problem_id,omitempty"`
	Mode        SubmissionMode `json:"mode,omitempty"`
	Language    Language       `json:"language"`
	SourceCode  string         `json:"source_code"`
	TestCases   []TestCase     `json:"test_cases,omitempty"`
	CustomInput string         `json:"custom_input,omitempty"`
	CreatedAt   time.Time      `json:"created_at"`
}

// User represents an authenticated AegisRun account stored in PostgreSQL.
type User struct {
	ID        string    `json:"id"`
	Email     string    `json:"email"`
	Username  string    `json:"username"`
	AvatarURL string    `json:"avatar_url,omitempty"`
	GitHubID  *int64    `json:"github_id,omitempty"`
	GoogleID  *string   `json:"google_id,omitempty"`
	CreatedAt time.Time `json:"created_at"`
}

// SubmissionRecord is a persisted submit-mode record returned to the user's Submissions tab.
type SubmissionRecord struct {
	JobID        string      `json:"job_id"`
	ProblemID    string      `json:"problem_id"`
	ProblemTitle string      `json:"problem_title"`
	Language     Language    `json:"language"`
	Mode         string      `json:"mode"`
	SourceCode   string      `json:"source_code"`
	Result       JudgeResult `json:"result"`
	CreatedAt    time.Time   `json:"created_at"`
}

// UserProblemSync holds a user's cross-device solved badges, stars, and per-language drafts.
type UserProblemSync struct {
	Solved  []string          `json:"solved"`
	Starred []string          `json:"starred"`
	Drafts  map[string]string `json:"drafts"`
}

// DifficultyCounts breaks down problem counts by difficulty tier.
type DifficultyCounts struct {
	Easy   int `json:"easy"`
	Medium int `json:"medium"`
	Hard   int `json:"hard"`
	Total  int `json:"total"`
}

// DailyActivity summarizes a user's submit-mode activity on a single UTC calendar date.
type DailyActivity struct {
	Date     string `json:"date"`
	Count    int    `json:"count"`
	Accepted int    `json:"accepted"`
}

// UserStats powers the LeetCode-style points badge, streaks, solved ring, and 52-week activity heatmap.
type UserStats struct {
	TotalPoints          int              `json:"total_points"`
	SolvedPoints         int              `json:"solved_points"`
	ActivityPoints       int              `json:"activity_points"`
	TotalSubmissions     int              `json:"total_submissions"`
	AcceptedSubmissions  int              `json:"accepted_submissions"`
	TotalActiveDays      int              `json:"total_active_days"`
	CurrentStreak        int              `json:"current_streak"`
	MaxStreak            int              `json:"max_streak"`
	SolvedByDifficulty   DifficultyCounts `json:"solved_by_difficulty"`
	TotalByDifficulty    DifficultyCounts `json:"total_by_difficulty"`
	DailyCounts          []DailyActivity  `json:"daily_counts"`
	SubmissionsPastYear  int              `json:"submissions_past_year"`
}

// Problem describes a coding challenge served by GET /api/problems (in-memory in Phase 2, Postgres in Phase 3).
type Problem struct {
	ID          string              `json:"id"`
	Title       string              `json:"title"`
	Difficulty  string              `json:"difficulty"`
	Description string              `json:"description"`
	Constraints []string            `json:"constraints,omitempty"`
	Examples    []ProblemExample    `json:"examples,omitempty"`
	StarterCode map[Language]string `json:"starter_code"`
	TestCases   []TestCase          `json:"test_cases,omitempty"`
}

// ProblemExample represents a human-readable sample I/O block displayed in the IDE.
type ProblemExample struct {
	Input       string `json:"input"`
	Output      string `json:"output"`
	Explanation string `json:"explanation,omitempty"`
}

// TestCase defines a single stdin/expected-stdout pair for automated judging.
type TestCase struct {
	ID             int    `json:"id"`
	Input          string `json:"input"`
	ExpectedOutput string `json:"expected_output"`
	Hidden         bool   `json:"hidden,omitempty"`
}

// ExecutionRequest specifies a single sandboxed compile-and-run operation.
type ExecutionRequest struct {
	Language       Language
	SourceCode     string
	Stdin          string
	ExecTimeout    time.Duration
	CompileTimeout time.Duration
}

// ExecutionResult captures raw outputs, exit status, and telemetry from one execution.
type ExecutionResult struct {
	Stdout            string `json:"stdout"`
	Stderr            string `json:"stderr"`
	ExitCode          int    `json:"exit_code"`
	DurationMs        int64  `json:"duration_ms"`
	CompileDurationMs int64  `json:"compile_duration_ms,omitempty"`
	MemoryBytes       uint64 `json:"memory_bytes"`
	TimedOut          bool   `json:"timed_out"`
	OOMKilled         bool   `json:"oom_killed"`
	CompileError      bool   `json:"compile_error"`
	OutputTruncated   bool   `json:"output_truncated,omitempty"`
}

// TestCaseResult records the graded outcome of one test case.
type TestCaseResult struct {
	TestCaseID     int     `json:"test_case_id"`
	Verdict        Verdict `json:"verdict"`
	Passed         bool    `json:"passed"`
	Hidden         bool    `json:"hidden,omitempty"`
	Stdout         string  `json:"stdout,omitempty"`
	Stderr         string  `json:"stderr,omitempty"`
	ExpectedOutput string  `json:"expected_output,omitempty"`
	ExitCode       int     `json:"exit_code"`
	DurationMs     int64   `json:"duration_ms"`
	MemoryBytes    uint64  `json:"memory_bytes"`
}

// JudgeResult aggregates compilation telemetry, verdict, and per-test results.
type JudgeResult struct {
	SubmissionID      string           `json:"submission_id,omitempty"`
	Language          Language         `json:"language"`
	Verdict           Verdict          `json:"verdict"`
	PassedCount       int              `json:"passed_count"`
	TotalCount        int              `json:"total_count"`
	MaxDurationMs     int64            `json:"max_duration_ms"`
	TotalDurationMs   int64            `json:"total_duration_ms"`
	CompileDurationMs int64            `json:"compile_duration_ms,omitempty"`
	PeakMemoryBytes   uint64           `json:"peak_memory_bytes"`
	CompileOutput     string           `json:"compile_output,omitempty"`
	ErrorMessage      string           `json:"error_message,omitempty"`
	TestResults       []TestCaseResult `json:"test_results,omitempty"`
}

// StatusEvent represents a real-time lifecycle update for Redis Pub/Sub and WebSockets.
type StatusEvent struct {
	JobID     string       `json:"job_id"`
	Stage     string       `json:"stage"`
	Message   string       `json:"message,omitempty"`
	Terminal  bool         `json:"terminal,omitempty"`
	Timestamp time.Time    `json:"timestamp"`
	Result    *JudgeResult `json:"result,omitempty"`
}

