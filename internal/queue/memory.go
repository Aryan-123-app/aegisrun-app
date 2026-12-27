package queue

import (
	"context"
	"sync"
	"time"

	"aegisrun/internal/models"
)

// MemoryQueue implements a Redis-free in-process job queue, Pub/Sub fan-out,
// and state snapshot store for single-instance cloud deployments (e.g. Render Free).
type MemoryQueue struct {
	jobs      chan models.Submission
	resultTTL time.Duration

	mu     sync.RWMutex
	states map[string]models.StatusEvent
	subs   map[string]map[chan models.StatusEvent]struct{}
}

// NewMemoryQueue creates a bounded in-memory queue with Pub/Sub event broadcasting.
func NewMemoryQueue(capacity int, resultTTL time.Duration) *MemoryQueue {
	if capacity <= 0 {
		capacity = 256
	}
	if resultTTL <= 0 {
		resultTTL = 1 * time.Hour
	}
	return &MemoryQueue{
		jobs:      make(chan models.Submission, capacity),
		resultTTL: resultTTL,
		states:    make(map[string]models.StatusEvent),
		subs:      make(map[string]map[chan models.StatusEvent]struct{}),
	}
}

func (m *MemoryQueue) Ping(context.Context) error { return nil }
func (m *MemoryQueue) Close() error               { return nil }

func (m *MemoryQueue) QueueLength(context.Context) (int64, error) {
	return int64(len(m.jobs)), nil
}

func (m *MemoryQueue) Enqueue(_ context.Context, sub models.Submission) error {
	evt := models.StatusEvent{
		JobID:     sub.ID,
		Stage:     "Queued",
		Message:   "Submission accepted and queued for execution",
		Timestamp: time.Now().UTC(),
	}

	m.mu.Lock()
	m.pruneExpiredLocked()
	m.states[sub.ID] = evt
	m.broadcastLocked(evt)
	m.mu.Unlock()

	select {
	case m.jobs <- sub:
		return nil
	default:
		return errQueueFull
	}
}

var errQueueFull = errString("in-memory job queue is full")

type errString string

func (e errString) Error() string { return string(e) }

func (m *MemoryQueue) Dequeue(ctx context.Context, timeout time.Duration) (*models.Submission, error) {
	timer := time.NewTimer(timeout)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case sub := <-m.jobs:
		return &sub, nil
	case <-timer.C:
		return nil, nil
	}
}

func (m *MemoryQueue) PublishEvent(_ context.Context, evt models.StatusEvent) error {
	if evt.Timestamp.IsZero() {
		evt.Timestamp = time.Now().UTC()
	}
	m.mu.Lock()
	m.states[evt.JobID] = evt
	m.broadcastLocked(evt)
	m.mu.Unlock()
	return nil
}

func (m *MemoryQueue) GetJobState(_ context.Context, jobID string) (*models.StatusEvent, error) {
	m.mu.RLock()
	evt, ok := m.states[jobID]
	m.mu.RUnlock()
	if !ok {
		return nil, nil
	}
	if time.Since(evt.Timestamp) > m.resultTTL {
		m.mu.Lock()
		delete(m.states, jobID)
		m.mu.Unlock()
		return nil, nil
	}
	copyEvt := evt
	return &copyEvt, nil
}

func (m *MemoryQueue) SubscribeEvents(ctx context.Context, jobID string) (<-chan models.StatusEvent, func(), error) {
	ch := make(chan models.StatusEvent, 16)

	m.mu.Lock()
	if m.subs[jobID] == nil {
		m.subs[jobID] = make(map[chan models.StatusEvent]struct{})
	}
	m.subs[jobID][ch] = struct{}{}
	m.mu.Unlock()

	var once sync.Once
	cleanup := func() {
		once.Do(func() {
			m.mu.Lock()
			if set, ok := m.subs[jobID]; ok {
				delete(set, ch)
				if len(set) == 0 {
					delete(m.subs, jobID)
				}
			}
			close(ch)
			m.mu.Unlock()
		})
	}

	go func() {
		<-ctx.Done()
		cleanup()
	}()

	return ch, cleanup, nil
}

func (m *MemoryQueue) broadcastLocked(evt models.StatusEvent) {
	for ch := range m.subs[evt.JobID] {
		select {
		case ch <- evt:
		default:
			// Drop oldest event if a slow consumer fills its buffer.
		}
	}
}

func (m *MemoryQueue) pruneExpiredLocked() {
	cutoff := time.Now().UTC().Add(-m.resultTTL)
	for id, evt := range m.states {
		if evt.Timestamp.Before(cutoff) {
			delete(m.states, id)
		}
	}
}

