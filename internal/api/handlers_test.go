package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"

	"aegisrun/internal/models"
	"aegisrun/internal/problems"
)

type fakeQueue struct {
	enqueued []models.Submission
	state    map[string]*models.StatusEvent
	subCh    chan models.StatusEvent
}

func newFakeQueue() *fakeQueue {
	return &fakeQueue{
		state: make(map[string]*models.StatusEvent),
		subCh: make(chan models.StatusEvent, 8),
	}
}

func (f *fakeQueue) Ping(context.Context) error { return nil }
func (f *fakeQueue) QueueLength(context.Context) (int64, error) {
	return int64(len(f.enqueued)), nil
}
func (f *fakeQueue) Enqueue(_ context.Context, sub models.Submission) error {
	f.enqueued = append(f.enqueued, sub)
	f.state[sub.ID] = &models.StatusEvent{
		JobID: sub.ID,
		Stage: "Queued",
	}
	return nil
}
func (f *fakeQueue) GetJobState(_ context.Context, jobID string) (*models.StatusEvent, error) {
	return f.state[jobID], nil
}
func (f *fakeQueue) SubscribeEvents(context.Context, string) (<-chan models.StatusEvent, func(), error) {
	return f.subCh, func() {}, nil
}

func setupTestRouter(q JobQueue) *gin.Engine {
	gin.SetMode(gin.TestMode)
	return NewRouter(q, problems.DefaultCatalog(), []string{"*"})
}

func TestHealthAndProblemsEndpoints(t *testing.T) {
	fq := newFakeQueue()
	r := setupTestRouter(fq)

	// Health
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/health", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("GET /api/health status = %d, want 200", w.Code)
	}

	// Problems must redact hidden test cases
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/problems/two-sum", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("GET /api/problems/two-sum status = %d, want 200", w.Code)
	}
	var prob models.Problem
	if err := json.Unmarshal(w.Body.Bytes(), &prob); err != nil {
		t.Fatalf("decode problem: %v", err)
	}
	for _, tc := range prob.TestCases {
		if tc.Hidden {
			t.Errorf("hidden test case leaked in GET /api/problems/:id: %+v", tc)
		}
	}
}

func TestSubmitValidationAndQueueing(t *testing.T) {
	fq := newFakeQueue()
	r := setupTestRouter(fq)

	// Invalid language
	badBody := `{"language":"cobol","source_code":"DISPLAY 'HI'."}`
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/submit", bytes.NewBufferString(badBody))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("invalid language status = %d, want 400", w.Code)
	}

	// Valid submit mode includes hidden test cases on server side
	goodBody := `{"problem_id":"a-plus-b","mode":"submit","language":"python","source_code":"print(sum(map(int, input().split())))"}`
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/submit", bytes.NewBufferString(goodBody))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusAccepted {
		t.Fatalf("valid submit status = %d, want 202 body=%s", w.Code, w.Body.String())
	}

	var resp SubmitResponse
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if resp.JobID == "" || !strings.HasPrefix(resp.WSURL, "/ws?job_id=") {
		t.Errorf("unexpected submit response: %+v", resp)
	}
	if len(fq.enqueued) != 1 || len(fq.enqueued[0].TestCases) != 4 {
		t.Errorf("expected 1 enqueued submit job with 4 test cases (including hidden), got %+v", fq.enqueued)
	}

	// Run mode only queues visible sample test cases
	runBody := `{"problem_id":"a-plus-b","mode":"run","language":"go","source_code":"package main\nfunc main(){}"}`
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/submit", bytes.NewBufferString(runBody))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusAccepted {
		t.Fatalf("valid run status = %d, want 202", w.Code)
	}
	if len(fq.enqueued[1].TestCases) != 2 {
		t.Errorf("expected run mode to include only 2 sample test cases, got %d", len(fq.enqueued[1].TestCases))
	}
}

func TestWebSocketStreamsEventsAndClosesOnTerminal(t *testing.T) {
	fq := newFakeQueue()
	jobID := "job-ws-1"
	fq.state[jobID] = &models.StatusEvent{JobID: jobID, Stage: "Queued"}

	srv := httptest.NewServer(setupTestRouter(fq))
	defer srv.Close()

	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws?job_id=" + jobID
	conn, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
	if err != nil {
		t.Fatalf("dial ws: %v", err)
	}
	defer conn.Close()

	// First event replayed from snapshot
	var first models.StatusEvent
	if err := conn.ReadJSON(&first); err != nil {
		t.Fatalf("read snapshot: %v", err)
	}
	if first.Stage != "Queued" {
		t.Errorf("first stage = %q, want Queued", first.Stage)
	}

	// Publish live stages
	fq.subCh <- models.StatusEvent{JobID: jobID, Stage: "Container Attached"}
	fq.subCh <- models.StatusEvent{
		JobID:    jobID,
		Stage:    "Completed",
		Terminal: true,
		Result:   &models.JudgeResult{Verdict: models.VerdictAccepted, PassedCount: 2, TotalCount: 2},
	}

	var second, third models.StatusEvent
	if err := conn.ReadJSON(&second); err != nil {
		t.Fatalf("read second: %v", err)
	}
	if second.Stage != "Container Attached" {
		t.Errorf("second stage = %q, want Container Attached", second.Stage)
	}
	if err := conn.ReadJSON(&third); err != nil {
		t.Fatalf("read third: %v", err)
	}
	if !third.Terminal || third.Result == nil || third.Result.Verdict != models.VerdictAccepted {
		t.Errorf("unexpected terminal event: %+v", third)
	}
}

