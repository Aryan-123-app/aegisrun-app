package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"aegisrun/internal/models"
	"aegisrun/internal/problems"
)

// ErrDuplicateEmail is returned when registering with an email that already exists.
var ErrDuplicateEmail = errors.New("email is already registered")

// ErrNotFound is returned when a requested record does not exist.
var ErrNotFound = errors.New("record not found")

// Store manages PostgreSQL persistence for users, problems, test cases, submissions, and sync state.
type Store struct {
	pool *pgxpool.Pool
}

// Connect opens a pooled connection to PostgreSQL (compatible with Neon, Supabase, and local Postgres).
func Connect(ctx context.Context, databaseURL string) (*Store, error) {
	poolCfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse DATABASE_URL: %w", err)
	}
	poolCfg.MaxConns = 8
	poolCfg.MinConns = 1
	poolCfg.MaxConnLifetime = 30 * time.Minute

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return nil, fmt.Errorf("open postgres pool: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping postgres: %w", err)
	}
	return &Store{pool: pool}, nil
}

// Close closes the connection pool.
func (s *Store) Close() {
	if s != nil && s.pool != nil {
		s.pool.Close()
	}
}

// Ping verifies database connectivity.
func (s *Store) Ping(ctx context.Context) error {
	return s.pool.Ping(ctx)
}

// Migrate creates all required tables idempotently.
func (s *Store) Migrate(ctx context.Context) error {
	const ddl = `
CREATE TABLE IF NOT EXISTS users (
	id            UUID PRIMARY KEY,
	email         TEXT UNIQUE NOT NULL,
	username      TEXT NOT NULL,
	password_hash TEXT,
	github_id     BIGINT UNIQUE,
	google_id     TEXT UNIQUE,
	avatar_url    TEXT NOT NULL DEFAULT '',
	created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT UNIQUE;

CREATE TABLE IF NOT EXISTS problems (
	id           TEXT PRIMARY KEY,
	title        TEXT NOT NULL,
	difficulty   TEXT NOT NULL,
	description  TEXT NOT NULL,
	constraints  JSONB NOT NULL DEFAULT '[]'::jsonb,
	examples     JSONB NOT NULL DEFAULT '[]'::jsonb,
	starter_code JSONB NOT NULL DEFAULT '{}'::jsonb,
	sort_order   INT NOT NULL DEFAULT 0,
	created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS test_cases (
	id              SERIAL PRIMARY KEY,
	problem_id      TEXT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
	case_number     INT NOT NULL,
	input           TEXT NOT NULL,
	expected_output TEXT NOT NULL,
	hidden          BOOLEAN NOT NULL DEFAULT FALSE,
	UNIQUE (problem_id, case_number)
);

CREATE TABLE IF NOT EXISTS submissions (
	id                  TEXT PRIMARY KEY,
	user_id             UUID REFERENCES users(id) ON DELETE CASCADE,
	problem_id          TEXT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
	language            TEXT NOT NULL,
	mode                TEXT NOT NULL,
	source_code         TEXT NOT NULL,
	verdict             TEXT NOT NULL,
	passed_count        INT NOT NULL DEFAULT 0,
	total_count         INT NOT NULL DEFAULT 0,
	max_duration_ms     BIGINT NOT NULL DEFAULT 0,
	compile_duration_ms BIGINT NOT NULL DEFAULT 0,
	peak_memory_bytes   BIGINT NOT NULL DEFAULT 0,
	result_json         JSONB NOT NULL DEFAULT '{}'::jsonb,
	created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_submissions_user_created
	ON submissions (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_submissions_user_problem
	ON submissions (user_id, problem_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_problem_state (
	user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	problem_id TEXT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
	starred    BOOLEAN NOT NULL DEFAULT FALSE,
	solved     BOOLEAN NOT NULL DEFAULT FALSE,
	drafts     JSONB NOT NULL DEFAULT '{}'::jsonb,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	PRIMARY KEY (user_id, problem_id)
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
	id         SERIAL PRIMARY KEY,
	email      TEXT NOT NULL,
	code_hash  TEXT NOT NULL,
	expires_at TIMESTAMPTZ NOT NULL,
	used       BOOLEAN NOT NULL DEFAULT FALSE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_email
	ON password_reset_tokens (email, created_at DESC);
`
	if _, err := s.pool.Exec(ctx, ddl); err != nil {
		return fmt.Errorf("run schema migrations: %w", err)
	}
	return nil
}

// SeedFromCatalog populates problems and test_cases idempotently from the built-in catalog.
func (s *Store) SeedFromCatalog(ctx context.Context, cat *problems.Catalog) error {
	for idx, summary := range cat.List() {
		full, ok := cat.GetFull(summary.ID)
		if !ok {
			continue
		}
		constraintsJSON, _ := json.Marshal(full.Constraints)
		examplesJSON, _ := json.Marshal(full.Examples)
		starterJSON, _ := json.Marshal(full.StarterCode)

		_, err := s.pool.Exec(ctx, `
			INSERT INTO problems (id, title, difficulty, description, constraints, examples, starter_code, sort_order)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			ON CONFLICT (id) DO NOTHING
		`, full.ID, full.Title, full.Difficulty, full.Description, constraintsJSON, examplesJSON, starterJSON, idx+1)
		if err != nil {
			return fmt.Errorf("seed problem %s: %w", full.ID, err)
		}

		for _, tc := range full.TestCases {
			_, err := s.pool.Exec(ctx, `
				INSERT INTO test_cases (problem_id, case_number, input, expected_output, hidden)
				VALUES ($1, $2, $3, $4, $5)
				ON CONFLICT (problem_id, case_number) DO NOTHING
			`, full.ID, tc.ID, tc.Input, tc.ExpectedOutput, tc.Hidden)
			if err != nil {
				return fmt.Errorf("seed test case %s#%d: %w", full.ID, tc.ID, err)
			}
		}
	}
	return nil
}

// --- Users ---

func (s *Store) CreateUser(ctx context.Context, email, username, passwordHash string) (models.User, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	username = strings.TrimSpace(username)
	id := uuid.NewString()

	var u models.User
	err := s.pool.QueryRow(ctx, `
		INSERT INTO users (id, email, username, password_hash)
		VALUES ($1, $2, $3, $4)
		RETURNING id, email, username, avatar_url, github_id, google_id, created_at
	`, id, email, username, passwordHash).Scan(&u.ID, &u.Email, &u.Username, &u.AvatarURL, &u.GitHubID, &u.GoogleID, &u.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return models.User{}, ErrDuplicateEmail
		}
		return models.User{}, fmt.Errorf("create user: %w", err)
	}
	return u, nil
}

func (s *Store) GetUserByEmailWithHash(ctx context.Context, email string) (models.User, string, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	var u models.User
	var hash *string
	err := s.pool.QueryRow(ctx, `
		SELECT id, email, username, avatar_url, github_id, google_id, created_at, password_hash
		FROM users WHERE email = $1
	`, email).Scan(&u.ID, &u.Email, &u.Username, &u.AvatarURL, &u.GitHubID, &u.GoogleID, &u.CreatedAt, &hash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return models.User{}, "", ErrNotFound
		}
		return models.User{}, "", err
	}
	pw := ""
	if hash != nil {
		pw = *hash
	}
	return u, pw, nil
}

func (s *Store) GetUserByID(ctx context.Context, id string) (models.User, error) {
	var u models.User
	err := s.pool.QueryRow(ctx, `
		SELECT id, email, username, avatar_url, github_id, google_id, created_at
		FROM users WHERE id = $1
	`, id).Scan(&u.ID, &u.Email, &u.Username, &u.AvatarURL, &u.GitHubID, &u.GoogleID, &u.CreatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return models.User{}, ErrNotFound
		}
		return models.User{}, err
	}
	return u, nil
}

func (s *Store) UpsertGitHubUser(ctx context.Context, githubID int64, email, username, avatarURL string) (models.User, bool, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" {
		email = fmt.Sprintf("github-%d@users.noreply.github.com", githubID)
	}
	var u models.User
	// First check if github_id already exists.
	err := s.pool.QueryRow(ctx, `
		UPDATE users SET username = $2, avatar_url = $3
		WHERE github_id = $1
		RETURNING id, email, username, avatar_url, github_id, google_id, created_at
	`, githubID, username, avatarURL).Scan(&u.ID, &u.Email, &u.Username, &u.AvatarURL, &u.GitHubID, &u.GoogleID, &u.CreatedAt)
	if err == nil {
		return u, false, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return models.User{}, false, err
	}

	// Link to an existing account with the same email, or create a new user.
	// (xmax = 0) is true only when PostgreSQL performed an INSERT rather than an ON CONFLICT UPDATE.
	id := uuid.NewString()
	var created bool
	err = s.pool.QueryRow(ctx, `
		INSERT INTO users (id, email, username, github_id, avatar_url)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (email) DO UPDATE
		SET github_id = EXCLUDED.github_id,
		    avatar_url = CASE WHEN EXCLUDED.avatar_url <> '' THEN EXCLUDED.avatar_url ELSE users.avatar_url END
		RETURNING id, email, username, avatar_url, github_id, google_id, created_at, (xmax = 0) AS created
	`, id, email, username, githubID, avatarURL).Scan(&u.ID, &u.Email, &u.Username, &u.AvatarURL, &u.GitHubID, &u.GoogleID, &u.CreatedAt, &created)
	if err != nil {
		return models.User{}, false, fmt.Errorf("upsert github user: %w", err)
	}
	return u, created, nil
}

func (s *Store) UpsertGoogleUser(ctx context.Context, googleID, email, username, avatarURL string) (models.User, bool, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	username = strings.TrimSpace(username)
	if username == "" {
		if at := strings.Index(email, "@"); at > 0 {
			username = email[:at]
		} else {
			username = "user"
		}
	}
	var u models.User
	err := s.pool.QueryRow(ctx, `
		UPDATE users SET username = $2, avatar_url = CASE WHEN $3 <> '' THEN $3 ELSE avatar_url END
		WHERE google_id = $1
		RETURNING id, email, username, avatar_url, github_id, google_id, created_at
	`, googleID, username, avatarURL).Scan(&u.ID, &u.Email, &u.Username, &u.AvatarURL, &u.GitHubID, &u.GoogleID, &u.CreatedAt)
	if err == nil {
		return u, false, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return models.User{}, false, err
	}

	// Link to an existing account with the same email, or create a new user.
	// (xmax = 0) is true only when PostgreSQL performed an INSERT rather than an ON CONFLICT UPDATE.
	id := uuid.NewString()
	var created bool
	err = s.pool.QueryRow(ctx, `
		INSERT INTO users (id, email, username, google_id, avatar_url)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (email) DO UPDATE
		SET google_id = EXCLUDED.google_id,
		    avatar_url = CASE WHEN EXCLUDED.avatar_url <> '' THEN EXCLUDED.avatar_url ELSE users.avatar_url END
		RETURNING id, email, username, avatar_url, github_id, google_id, created_at, (xmax = 0) AS created
	`, id, email, username, googleID, avatarURL).Scan(&u.ID, &u.Email, &u.Username, &u.AvatarURL, &u.GitHubID, &u.GoogleID, &u.CreatedAt, &created)
	if err != nil {
		return models.User{}, false, fmt.Errorf("upsert google user: %w", err)
	}
	return u, created, nil
}

// --- Problems (implements same contract as *problems.Catalog) ---

func (s *Store) List() []models.Problem {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	rows, err := s.pool.Query(ctx, `
		SELECT id, title, difficulty, description, constraints, examples, starter_code
		FROM problems ORDER BY sort_order ASC, id ASC
	`)
	if err != nil {
		return nil
	}
	defer rows.Close()

	var out []models.Problem
	for rows.Next() {
		p, err := scanProblem(rows)
		if err != nil {
			continue
		}
		tcs, _ := s.loadTestCases(ctx, p.ID, false)
		p.TestCases = tcs
		out = append(out, p)
	}
	return out
}

func (s *Store) GetPublic(id string) (models.Problem, bool) {
	return s.getProblem(id, false)
}

func (s *Store) GetFull(id string) (models.Problem, bool) {
	return s.getProblem(id, true)
}

func (s *Store) getProblem(id string, includeHidden bool) (models.Problem, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	row := s.pool.QueryRow(ctx, `
		SELECT id, title, difficulty, description, constraints, examples, starter_code
		FROM problems WHERE id = $1
	`, id)
	p, err := scanProblem(row)
	if err != nil {
		return models.Problem{}, false
	}
	tcs, err := s.loadTestCases(ctx, p.ID, includeHidden)
	if err != nil {
		return models.Problem{}, false
	}
	p.TestCases = tcs
	return p, true
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanProblem(r rowScanner) (models.Problem, error) {
	var p models.Problem
	var cJSON, eJSON, sJSON []byte
	if err := r.Scan(&p.ID, &p.Title, &p.Difficulty, &p.Description, &cJSON, &eJSON, &sJSON); err != nil {
		return models.Problem{}, err
	}
	_ = json.Unmarshal(cJSON, &p.Constraints)
	_ = json.Unmarshal(eJSON, &p.Examples)
	_ = json.Unmarshal(sJSON, &p.StarterCode)
	return p, nil
}

func (s *Store) loadTestCases(ctx context.Context, problemID string, includeHidden bool) ([]models.TestCase, error) {
	query := `SELECT case_number, input, expected_output, hidden FROM test_cases WHERE problem_id = $1`
	if !includeHidden {
		query += ` AND hidden = FALSE`
	}
	query += ` ORDER BY case_number ASC`

	rows, err := s.pool.Query(ctx, query, problemID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []models.TestCase
	for rows.Next() {
		var tc models.TestCase
		if err := rows.Scan(&tc.ID, &tc.Input, &tc.ExpectedOutput, &tc.Hidden); err != nil {
			continue
		}
		out = append(out, tc)
	}
	return out, nil
}

// --- Submissions (submit-only persistence) ---

func (s *Store) SaveSubmission(ctx context.Context, sub models.Submission, res *models.JudgeResult) error {
	if sub.Mode != models.ModeSubmit || sub.ProblemID == "" || res == nil {
		return nil
	}
	resultBytes, err := json.Marshal(res)
	if err != nil {
		return err
	}

	var userID *string
	if strings.TrimSpace(sub.UserID) != "" {
		uid := strings.TrimSpace(sub.UserID)
		userID = &uid
	}

	_, err = s.pool.Exec(ctx, `
		INSERT INTO submissions (
			id, user_id, problem_id, language, mode, source_code,
			verdict, passed_count, total_count, max_duration_ms,
			compile_duration_ms, peak_memory_bytes, result_json
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
		ON CONFLICT (id) DO NOTHING
	`,
		sub.ID, userID, sub.ProblemID, string(sub.Language), string(sub.Mode), sub.SourceCode,
		string(res.Verdict), res.PassedCount, res.TotalCount, res.MaxDurationMs,
		res.CompileDurationMs, int64(res.PeakMemoryBytes), resultBytes,
	)
	if err != nil {
		return fmt.Errorf("save submission %s: %w", sub.ID, err)
	}

	if userID != nil && res.Verdict == models.VerdictAccepted {
		_, _ = s.pool.Exec(ctx, `
			INSERT INTO user_problem_state (user_id, problem_id, solved, updated_at)
			VALUES ($1, $2, TRUE, NOW())
			ON CONFLICT (user_id, problem_id)
			DO UPDATE SET solved = TRUE, updated_at = NOW()
		`, *userID, sub.ProblemID)
	}
	return nil
}

func (s *Store) ListUserSubmissions(ctx context.Context, userID, problemID string, limit int) ([]models.SubmissionRecord, error) {
	if limit <= 0 || limit > 100 {
		limit = 40
	}
	var rows pgx.Rows
	var err error
	if problemID != "" {
		rows, err = s.pool.Query(ctx, `
			SELECT s.id, s.problem_id, p.title, s.language, s.mode, s.source_code, s.result_json, s.created_at
			FROM submissions s
			JOIN problems p ON p.id = s.problem_id
			WHERE s.user_id = $1 AND s.problem_id = $2
			ORDER BY s.created_at DESC
			LIMIT $3
		`, userID, problemID, limit)
	} else {
		rows, err = s.pool.Query(ctx, `
			SELECT s.id, s.problem_id, p.title, s.language, s.mode, s.source_code, s.result_json, s.created_at
			FROM submissions s
			JOIN problems p ON p.id = s.problem_id
			WHERE s.user_id = $1
			ORDER BY s.created_at DESC
			LIMIT $2
		`, userID, limit)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]models.SubmissionRecord, 0)
	for rows.Next() {
		var rec models.SubmissionRecord
		var lang string
		var resJSON []byte
		if err := rows.Scan(&rec.JobID, &rec.ProblemID, &rec.ProblemTitle, &lang, &rec.Mode, &rec.SourceCode, &resJSON, &rec.CreatedAt); err != nil {
			continue
		}
		rec.Language = models.Language(lang)
		_ = json.Unmarshal(resJSON, &rec.Result)
		out = append(out, rec)
	}
	return out, nil
}

func (s *Store) ClearUserSubmissions(ctx context.Context, userID, problemID string) error {
	var err error
	if problemID != "" {
		_, err = s.pool.Exec(ctx, `DELETE FROM submissions WHERE user_id = $1 AND problem_id = $2`, userID, problemID)
	} else {
		_, err = s.pool.Exec(ctx, `DELETE FROM submissions WHERE user_id = $1`, userID)
	}
	return err
}

// --- User Problem Sync (solved badges, stars, drafts) ---

func (s *Store) GetUserSync(ctx context.Context, userID string) (models.UserProblemSync, error) {
	syncState := models.UserProblemSync{
		Solved:  make([]string, 0),
		Starred: make([]string, 0),
		Drafts:  make(map[string]string),
	}

	rows, err := s.pool.Query(ctx, `
		SELECT problem_id, solved, starred, drafts
		FROM user_problem_state
		WHERE user_id = $1
	`, userID)
	if err != nil {
		return syncState, err
	}
	defer rows.Close()

	for rows.Next() {
		var problemID string
		var solved, starred bool
		var draftsJSON []byte
		if err := rows.Scan(&problemID, &solved, &starred, &draftsJSON); err != nil {
			continue
		}
		if solved {
			syncState.Solved = append(syncState.Solved, problemID)
		}
		if starred {
			syncState.Starred = append(syncState.Starred, problemID)
		}
		var perLang map[string]string
		if json.Unmarshal(draftsJSON, &perLang) == nil {
			for lang, code := range perLang {
				syncState.Drafts[problemID+":"+lang] = code
			}
		}
	}
	return syncState, nil
}

func (s *Store) SetUserStar(ctx context.Context, userID, problemID string, starred bool) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO user_problem_state (user_id, problem_id, starred, updated_at)
		VALUES ($1, $2, $3, NOW())
		ON CONFLICT (user_id, problem_id)
		DO UPDATE SET starred = EXCLUDED.starred, updated_at = NOW()
	`, userID, problemID, starred)
	return err
}

func (s *Store) SetUserDraft(ctx context.Context, userID, problemID, language, code string) error {
	patch, _ := json.Marshal(map[string]string{language: code})
	_, err := s.pool.Exec(ctx, `
		INSERT INTO user_problem_state (user_id, problem_id, drafts, updated_at)
		VALUES ($1, $2, $3::jsonb, NOW())
		ON CONFLICT (user_id, problem_id)
		DO UPDATE SET drafts = user_problem_state.drafts || EXCLUDED.drafts, updated_at = NOW()
	`, userID, problemID, patch)
	return err
}

// --- User Stats (Points, Streaks & Daily Submission Activity Heatmap) ---

func addDifficultyCount(dc *models.DifficultyCounts, difficulty string, count int) {
	switch strings.ToLower(strings.TrimSpace(difficulty)) {
	case "easy":
		dc.Easy += count
	case "medium":
		dc.Medium += count
	case "hard":
		dc.Hard += count
	}
	dc.Total += count
}

func computeStreaks(sortedDays []time.Time, todayUTC time.Time) (current, maxStreak int) {
	if len(sortedDays) == 0 {
		return 0, 0
	}
	run := 1
	maxStreak = 1
	for i := 1; i < len(sortedDays); i++ {
		diff := int(sortedDays[i].Sub(sortedDays[i-1]).Hours() / 24)
		if diff == 1 {
			run++
			if run > maxStreak {
				maxStreak = run
			}
		} else if diff > 1 {
			run = 1
		}
	}
	last := sortedDays[len(sortedDays)-1]
	daysSinceLast := int(todayUTC.Sub(last).Hours() / 24)
	if daysSinceLast <= 1 {
		current = 1
		for i := len(sortedDays) - 2; i >= 0; i-- {
			diff := int(sortedDays[i+1].Sub(sortedDays[i]).Hours() / 24)
			if diff == 1 {
				current++
			} else if diff > 1 {
				break
			}
		}
	}
	return current, maxStreak
}

func (s *Store) GetUserStats(ctx context.Context, userID string) (models.UserStats, error) {
	stats := models.UserStats{
		DailyCounts: make([]models.DailyActivity, 0),
	}

	// 1. Total catalog counts by difficulty.
	totalRows, err := s.pool.Query(ctx, `SELECT difficulty, COUNT(*) FROM problems GROUP BY difficulty`)
	if err != nil {
		return stats, fmt.Errorf("count problems: %w", err)
	}
	for totalRows.Next() {
		var diff string
		var cnt int
		if totalRows.Scan(&diff, &cnt) == nil {
			addDifficultyCount(&stats.TotalByDifficulty, diff, cnt)
		}
	}
	totalRows.Close()

	// 2. User solved counts by difficulty.
	solvedRows, err := s.pool.Query(ctx, `
		SELECT p.difficulty, COUNT(*)
		FROM user_problem_state u
		JOIN problems p ON p.id = u.problem_id
		WHERE u.user_id = $1 AND u.solved = TRUE
		GROUP BY p.difficulty
	`, userID)
	if err != nil {
		return stats, fmt.Errorf("count solved: %w", err)
	}
	for solvedRows.Next() {
		var diff string
		var cnt int
		if solvedRows.Scan(&diff, &cnt) == nil {
			addDifficultyCount(&stats.SolvedByDifficulty, diff, cnt)
		}
	}
	solvedRows.Close()

	// 3. Daily submit-mode activity counts (all-time for accurate streaks, last 365 days for heatmap).
	dayRows, err := s.pool.Query(ctx, `
		SELECT TO_CHAR((created_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day,
		       COUNT(*)::int AS total,
		       COUNT(*) FILTER (WHERE verdict = 'Accepted')::int AS accepted
		FROM submissions
		WHERE user_id = $1 AND mode = 'submit'
		GROUP BY day
		ORDER BY day ASC
	`, userID)
	if err != nil {
		return stats, fmt.Errorf("query daily activity: %w", err)
	}
	defer dayRows.Close()

	nowUTC := time.Now().UTC()
	todayUTC := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day(), 0, 0, 0, 0, time.UTC)
	yearCutoff := todayUTC.AddDate(0, 0, -365)

	activeDays := make([]time.Time, 0)
	for dayRows.Next() {
		var dayStr string
		var total, accepted int
		if err := dayRows.Scan(&dayStr, &total, &accepted); err != nil {
			continue
		}
		stats.TotalSubmissions += total
		stats.AcceptedSubmissions += accepted
		parsed, err := time.Parse("2006-01-02", dayStr)
		if err != nil {
			continue
		}
		parsed = time.Date(parsed.Year(), parsed.Month(), parsed.Day(), 0, 0, 0, 0, time.UTC)
		activeDays = append(activeDays, parsed)
		if !parsed.Before(yearCutoff) {
			stats.SubmissionsPastYear += total
			stats.DailyCounts = append(stats.DailyCounts, models.DailyActivity{
				Date:     dayStr,
				Count:    total,
				Accepted: accepted,
			})
		}
	}

	stats.TotalActiveDays = len(activeDays)
	stats.CurrentStreak, stats.MaxStreak = computeStreaks(activeDays, todayUTC)

	stats.SolvedPoints = stats.SolvedByDifficulty.Easy*10 +
		stats.SolvedByDifficulty.Medium*25 +
		stats.SolvedByDifficulty.Hard*50
	stats.ActivityPoints = stats.TotalActiveDays * 5
	stats.TotalPoints = stats.SolvedPoints + stats.ActivityPoints

	return stats, nil
}

// --- Password Reset Tokens (bcrypt-hashed 6-digit codes) ---

func (s *Store) SaveResetCode(ctx context.Context, email, codeHash string, expiresAt time.Time) error {
	email = strings.ToLower(strings.TrimSpace(email))
	// Invalidate any previous unused codes for this email.
	_, _ = s.pool.Exec(ctx, `UPDATE password_reset_tokens SET used = TRUE WHERE email = $1 AND used = FALSE`, email)
	_, err := s.pool.Exec(ctx, `
		INSERT INTO password_reset_tokens (email, code_hash, expires_at)
		VALUES ($1, $2, $3)
	`, email, codeHash, expiresAt)
	return err
}

func (s *Store) GetLatestResetCode(ctx context.Context, email string) (id int, codeHash string, expiresAt time.Time, err error) {
	email = strings.ToLower(strings.TrimSpace(email))
	err = s.pool.QueryRow(ctx, `
		SELECT id, code_hash, expires_at
		FROM password_reset_tokens
		WHERE email = $1 AND used = FALSE
		ORDER BY created_at DESC
		LIMIT 1
	`, email).Scan(&id, &codeHash, &expiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, "", time.Time{}, ErrNotFound
	}
	return id, codeHash, expiresAt, err
}

func (s *Store) ConsumeResetAndUpdatePassword(ctx context.Context, tokenID int, email, newPasswordHash string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `UPDATE password_reset_tokens SET used = TRUE WHERE id = $1`, tokenID); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE users SET password_hash = $1 WHERE email = $2`, newPasswordHash, email)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return tx.Commit(ctx)
}

