package api

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"

	"aegisrun/internal/models"
)

const (
	wsWriteWait = 10 * time.Second
	wsPongWait  = 60 * time.Second
	wsPingEvery = 25 * time.Second
)

// WebSocketHub upgrades browser connections and streams live Redis Pub/Sub events per job ID.
type WebSocketHub struct {
	queue    JobQueue
	upgrader websocket.Upgrader
}

// NewWebSocketHub constructs a WebSocketHub with origin checks derived from allowedOrigins.
func NewWebSocketHub(q JobQueue, allowedOrigins []string) *WebSocketHub {
	allowAll := false
	allowed := make(map[string]struct{}, len(allowedOrigins))
	for _, origin := range allowedOrigins {
		o := strings.TrimSpace(origin)
		if o == "*" {
			allowAll = true
			break
		}
		if o != "" {
			allowed[o] = struct{}{}
		}
	}

	return &WebSocketHub{
		queue: q,
		upgrader: websocket.Upgrader{
			ReadBufferSize:  1024,
			WriteBufferSize: 1024,
			CheckOrigin: func(r *http.Request) bool {
				if allowAll {
					return true
				}
				origin := r.Header.Get("Origin")
				if origin == "" {
					return true
				}
				_, ok := allowed[origin]
				return ok
			},
		},
	}
}

// ServeWS handles GET /ws?job_id=<id>.
// It subscribes to Redis Pub/Sub BEFORE reading the snapshot so fast completions are never missed.
func (w *WebSocketHub) ServeWS(c *gin.Context) {
	jobID := strings.TrimSpace(c.Query("job_id"))
	if jobID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "job_id query parameter is required"})
		return
	}

	conn, err := w.upgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		return
	}
	defer conn.Close()

	conn.SetReadLimit(512)
	_ = conn.SetReadDeadline(time.Now().Add(wsPongWait))
	conn.SetPongHandler(func(string) error {
		return conn.SetReadDeadline(time.Now().Add(wsPongWait))
	})

	ctx, cancel := context.WithCancel(c.Request.Context())
	defer cancel()

	// Detect client disconnect promptly.
	go func() {
		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				cancel()
				return
			}
		}
	}()

	// Step 1: Subscribe to live Pub/Sub channel before fetching snapshot (race-free ordering).
	eventsCh, cleanup, err := w.queue.SubscribeEvents(ctx, jobID)
	if err != nil {
		_ = writeJSON(conn, models.StatusEvent{
			JobID:     jobID,
			Stage:     "Error",
			Message:   "failed to subscribe to job updates",
			Terminal:  true,
			Timestamp: time.Now().UTC(),
		})
		return
	}
	defer cleanup()

	// Step 2: Replay latest persisted snapshot so late subscribers still see Queued or final Result.
	var lastStage string
	if snapshot, err := w.queue.GetJobState(ctx, jobID); err == nil && snapshot != nil {
		if err := writeJSON(conn, snapshot); err != nil {
			return
		}
		lastStage = snapshot.Stage
		if snapshot.Terminal {
			_ = conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, "completed"), time.Now().Add(wsWriteWait))
			return
		}
	}

	// Step 3: Stream live events until terminal event, client disconnect, or server shutdown.
	ticker := time.NewTicker(wsPingEvery)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(wsWriteWait)); err != nil {
				return
			}
		case evt, ok := <-eventsCh:
			if !ok {
				return
			}
			// Avoid duplicating the exact initial snapshot event replayed above.
			if lastStage != "" && evt.Stage == lastStage && !evt.Terminal {
				continue
			}
			lastStage = evt.Stage
			if err := writeJSON(conn, evt); err != nil {
				return
			}
			if evt.Terminal {
				_ = conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, "completed"), time.Now().Add(wsWriteWait))
				return
			}
		}
	}
}

func writeJSON(conn *websocket.Conn, v any) error {
	_ = conn.SetWriteDeadline(time.Now().Add(wsWriteWait))
	return conn.WriteJSON(v)
}

