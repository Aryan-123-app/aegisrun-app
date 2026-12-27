package queue

import (
	"context"
	"testing"
	"time"

	"aegisrun/internal/models"
)

func TestMemoryQueueLifecycleAndPubSub(t *testing.T) {
	q := NewMemoryQueue(4, time.Minute)
	defer q.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	ch, cleanup, err := q.SubscribeEvents(ctx, "job-1")
	if err != nil {
		t.Fatalf("subscribe: %v", err)
	}
	defer cleanup()

	sub := models.Submission{ID: "job-1", Language: models.LanguagePython, SourceCode: "print(1)"}
	if err := q.Enqueue(ctx, sub); err != nil {
		t.Fatalf("enqueue: %v", err)
	}

	if n, _ := q.QueueLength(ctx); n != 1 {
		t.Fatalf("QueueLength = %d, want 1", n)
	}

	gotEvt := <-ch
	if gotEvt.Stage != "Queued" {
		t.Errorf("first event stage = %q, want Queued", gotEvt.Stage)
	}

	popped, err := q.Dequeue(ctx, time.Second)
	if err != nil || popped == nil || popped.ID != "job-1" {
		t.Fatalf("dequeue = (%+v, %v), want job-1", popped, err)
	}

	if err := q.PublishEvent(ctx, models.StatusEvent{JobID: "job-1", Stage: "Completed", Terminal: true}); err != nil {
		t.Fatalf("publish: %v", err)
	}

	doneEvt := <-ch
	if !doneEvt.Terminal || doneEvt.Stage != "Completed" {
		t.Errorf("doneEvt = %+v, want terminal Completed", doneEvt)
	}

	snap, err := q.GetJobState(ctx, "job-1")
	if err != nil || snap == nil || !snap.Terminal {
		t.Errorf("GetJobState = (%+v, %v), want terminal snapshot", snap, err)
	}
}

