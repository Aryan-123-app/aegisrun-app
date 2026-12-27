package api

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"aegisrun/internal/models"
	"aegisrun/internal/sandbox"
)

// ProblemCatalog abstracts the in-memory problem catalog or PostgreSQL store.
type ProblemCatalog interface {
	List() []models.Problem
	GetPublic(id string) (models.Problem, bool)
	GetFull(id string) (models.Problem, bool)
}

// JobQueue abstracts the Redis queue and state store for HTTP handlers and WebSocket streaming.
type JobQueue interface {
	Ping(ctx context.Context) error
	QueueLength(ctx context.Context) (int64, error)
	Enqueue(ctx context.Context, sub models.Submission) error
	GetJobState(ctx context.Context, jobID string) (*models.StatusEvent, error)
	SubscribeEvents(ctx context.Context, jobID string) (<-chan models.StatusEvent, func(), error)
}

// Handler serves AegisRun REST endpoints.
type Handler struct {
	queue   JobQueue
	catalog ProblemCatalog
}

// NewHandler creates a REST Handler backed by a job queue and problem catalog.
func NewHandler(q JobQueue, catalog ProblemCatalog) *Handler {
	return &Handler{
		queue:   q,
		catalog: catalog,
	}
}

// SubmitRequest defines the JSON payload accepted by POST /api/submit.
type SubmitRequest struct {
	ProblemID   string                `json:"problem_id"`
	Mode        models.SubmissionMode `json:"mode"`
	Language    models.Language       `json:"language" binding:"required"`
	SourceCode  string                `json:"source_code" binding:"required"`
	CustomInput string                `json:"custom_input"`
}

// SubmitResponse defines the 202 Accepted payload returned by POST /api/submit.
type SubmitResponse struct {
	JobID     string                `json:"job_id"`
	Status    string                `json:"status"`
	Mode      models.SubmissionMode `json:"mode"`
	Language  models.Language       `json:"language"`
	WSURL     string                `json:"ws_url"`
	CreatedAt time.Time             `json:"created_at"`
}

// Health handles GET /api/health.
func (h *Handler) Health(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
	defer cancel()

	redisStatus := "ok"
	var queueDepth int64
	httpStatus := http.StatusOK

	if err := h.queue.Ping(ctx); err != nil {
		redisStatus = "unreachable"
		httpStatus = http.StatusServiceUnavailable
	} else if depth, err := h.queue.QueueLength(ctx); err == nil {
		queueDepth = depth
	}

	overall := "ok"
	if httpStatus != http.StatusOK {
		overall = "degraded"
	}

	c.JSON(httpStatus, gin.H{
		"status":      overall,
		"redis":       redisStatus,
		"queue_depth": queueDepth,
		"timestamp":   time.Now().UTC(),
	})
}

// ListProblems handles GET /api/problems.
func (h *Handler) ListProblems(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"problems": h.catalog.List(),
	})
}

// GetProblem handles GET /api/problems/:id.
func (h *Handler) GetProblem(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	p, ok := h.catalog.GetPublic(id)
	if !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": "problem not found"})
		return
	}
	c.JSON(http.StatusOK, p)
}

// Submit handles POST /api/submit, validates the request, enqueues it in Redis, and returns 202 Accepted.
func (h *Handler) Submit(c *gin.Context) {
	var req SubmitRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body: " + err.Error()})
		return
	}

	spec, err := sandbox.GetLanguageSpec(req.Language)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if strings.TrimSpace(req.SourceCode) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "source_code cannot be empty"})
		return
	}
	if err := sandbox.ValidatePayloadSizes(req.SourceCode, req.CustomInput); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	mode := models.SubmissionMode(strings.ToLower(strings.TrimSpace(string(req.Mode))))
	problemID := strings.TrimSpace(req.ProblemID)

	if mode == "" {
		if problemID != "" {
			mode = models.ModeSubmit
		} else {
			mode = models.ModeCustom
		}
	}

	var testCases []models.TestCase
	switch mode {
	case models.ModeCustom:
		// Execute directly against req.CustomInput; no expected-output grading.
	case models.ModeRun, models.ModeSubmit:
		if problemID == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "problem_id is required for run/submit mode"})
			return
		}
		problem, ok := h.catalog.GetFull(problemID)
		if !ok {
			c.JSON(http.StatusNotFound, gin.H{"error": "problem not found"})
			return
		}
		if mode == models.ModeRun {
			for _, tc := range problem.TestCases {
				if !tc.Hidden {
					testCases = append(testCases, tc)
				}
			}
		} else {
			testCases = problem.TestCases
		}
		if len(testCases) == 0 {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "problem has no test cases configured"})
			return
		}
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid mode (supported: run, submit, custom)"})
		return
	}

	now := time.Now().UTC()
	jobID := uuid.NewString()
	sub := models.Submission{
		ID:          jobID,
		UserID:      c.GetString(ctxUserIDKey),
		ProblemID:   problemID,
		Mode:        mode,
		Language:    spec.Language,
		SourceCode:  req.SourceCode,
		TestCases:   testCases,
		CustomInput: req.CustomInput,
		CreatedAt:   now,
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	if err := h.queue.Enqueue(ctx, sub); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to enqueue submission"})
		return
	}

	c.JSON(http.StatusAccepted, SubmitResponse{
		JobID:     jobID,
		Status:    "Queued",
		Mode:      mode,
		Language:  spec.Language,
		WSURL:     "/ws?job_id=" + jobID,
		CreatedAt: now,
	})
}

// GetSubmission handles GET /api/submissions/:job_id as a snapshot/polling fallback.
func (h *Handler) GetSubmission(c *gin.Context) {
	jobID := strings.TrimSpace(c.Param("job_id"))
	if jobID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "job_id is required"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Second)
	defer cancel()

	evt, err := h.queue.GetJobState(ctx, jobID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch job status"})
		return
	}
	if evt == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "submission not found or expired"})
		return
	}
	c.JSON(http.StatusOK, evt)
}

