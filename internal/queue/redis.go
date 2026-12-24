package queue

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"

	"aegisrun/internal/models"
)

// Options configures Redis connection details and key naming.
type Options struct {
	Addr                string
	Password            string
	DB                  int
	QueueKey            string
	EventsChannelPrefix string
	JobStatePrefix      string
	ResultTTL           time.Duration
}

func (o Options) withDefaults() Options {
	if o.Addr == "" {
		o.Addr = "localhost:6379"
	}
	if o.QueueKey == "" {
		o.QueueKey = "aegisrun:jobs"
	}
	if o.EventsChannelPrefix == "" {
		o.EventsChannelPrefix = "aegisrun:events:"
	}
	if o.JobStatePrefix == "" {
		o.JobStatePrefix = "aegisrun:job:"
	}
	if o.ResultTTL <= 0 {
		o.ResultTTL = 1 * time.Hour
	}
	return o
}

// Client wraps Redis List queuing, Pub/Sub event broadcasting, and job state snapshots.
type Client struct {
	rdb  *redis.Client
	opts Options
}

// NewClient creates a Redis-backed queue and Pub/Sub client.
func NewClient(opts Options) *Client {
	opts = opts.withDefaults()
	rdb := redis.NewClient(&redis.Options{
		Addr:     opts.Addr,
		Password: opts.Password,
		DB:       opts.DB,
	})
	return &Client{rdb: rdb, opts: opts}
}

// Ping verifies Redis connectivity.
func (c *Client) Ping(ctx context.Context) error {
	if err := c.rdb.Ping(ctx).Err(); err != nil {
		return fmt.Errorf("redis unreachable (%s): %w", c.opts.Addr, err)
	}
	return nil
}

// Close closes the underlying Redis client pool.
func (c *Client) Close() error {
	return c.rdb.Close()
}

// ChannelName returns the Pub/Sub channel for a given job ID.
func (c *Client) ChannelName(jobID string) string {
	return c.opts.EventsChannelPrefix + jobID
}

// StateKey returns the Redis key storing the latest StatusEvent snapshot for a job ID.
func (c *Client) StateKey(jobID string) string {
	return c.opts.JobStatePrefix + jobID
}

// Enqueue persists an initial Queued status snapshot, pushes the submission to the job list,
// and publishes a Queued event on the job's Pub/Sub channel.
func (c *Client) Enqueue(ctx context.Context, sub models.Submission) error {
	payload, err := json.Marshal(sub)
	if err != nil {
		return fmt.Errorf("marshal submission: %w", err)
	}

	initialEvt := models.StatusEvent{
		JobID:     sub.ID,
		Stage:     "Queued",
		Message:   "Submission accepted and queued for execution",
		Timestamp: time.Now().UTC(),
	}
	evtBytes, err := json.Marshal(initialEvt)
	if err != nil {
		return fmt.Errorf("marshal initial event: %w", err)
	}

	pipe := c.rdb.TxPipeline()
	pipe.Set(ctx, c.StateKey(sub.ID), evtBytes, c.opts.ResultTTL)
	pipe.LPush(ctx, c.opts.QueueKey, payload)
	pipe.Publish(ctx, c.ChannelName(sub.ID), evtBytes)
	if _, err := pipe.Exec(ctx); err != nil {
		return fmt.Errorf("enqueue job %s: %w", sub.ID, err)
	}
	return nil
}

// Dequeue blocks up to timeout waiting for the next submission on the job list.
// It returns (nil, nil) on timeout so callers can re-check context cancellation.
func (c *Client) Dequeue(ctx context.Context, timeout time.Duration) (*models.Submission, error) {
	items, err := c.rdb.BRPop(ctx, timeout, c.opts.QueueKey).Result()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return nil, nil
		}
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return nil, err
		}
		return nil, fmt.Errorf("dequeue job: %w", err)
	}
	if len(items) < 2 {
		return nil, nil
	}

	var sub models.Submission
	if err := json.Unmarshal([]byte(items[1]), &sub); err != nil {
		return nil, fmt.Errorf("unmarshal queued submission: %w", err)
	}
	return &sub, nil
}

// PublishEvent persists the latest StatusEvent snapshot and broadcasts it on the job's Pub/Sub channel.
func (c *Client) PublishEvent(ctx context.Context, evt models.StatusEvent) error {
	if evt.Timestamp.IsZero() {
		evt.Timestamp = time.Now().UTC()
	}
	evtBytes, err := json.Marshal(evt)
	if err != nil {
		return fmt.Errorf("marshal status event: %w", err)
	}

	pipe := c.rdb.TxPipeline()
	pipe.Set(ctx, c.StateKey(evt.JobID), evtBytes, c.opts.ResultTTL)
	pipe.Publish(ctx, c.ChannelName(evt.JobID), evtBytes)
	if _, err := pipe.Exec(ctx); err != nil {
		return fmt.Errorf("publish event for job %s: %w", evt.JobID, err)
	}
	return nil
}

// GetJobState retrieves the latest persisted StatusEvent snapshot for a job ID.
// Returns (nil, nil) if no state exists (unknown or expired job).
func (c *Client) GetJobState(ctx context.Context, jobID string) (*models.StatusEvent, error) {
	raw, err := c.rdb.Get(ctx, c.StateKey(jobID)).Bytes()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return nil, nil
		}
		return nil, fmt.Errorf("get job state %s: %w", jobID, err)
	}
	var evt models.StatusEvent
	if err := json.Unmarshal(raw, &evt); err != nil {
		return nil, fmt.Errorf("unmarshal job state %s: %w", jobID, err)
	}
	return &evt, nil
}

// SubscribeEvents subscribes to a job's live Pub/Sub channel and streams decoded StatusEvents.
// Callers must invoke the returned cleanup function to avoid leaking Redis connections.
func (c *Client) SubscribeEvents(ctx context.Context, jobID string) (<-chan models.StatusEvent, func(), error) {
	sub := c.rdb.Subscribe(ctx, c.ChannelName(jobID))
	if _, err := sub.Receive(ctx); err != nil {
		_ = sub.Close()
		return nil, nil, fmt.Errorf("subscribe to job %s: %w", jobID, err)
	}

	out := make(chan models.StatusEvent, 16)
	msgCh := sub.Channel()

	go func() {
		defer close(out)
		for {
			select {
			case <-ctx.Done():
				return
			case msg, ok := <-msgCh:
				if !ok {
					return
				}
				var evt models.StatusEvent
				if err := json.Unmarshal([]byte(msg.Payload), &evt); err != nil {
					continue
				}
				select {
				case out <- evt:
				case <-ctx.Done():
					return
				}
			}
		}
	}()

	cleanup := func() {
		_ = sub.Close()
	}
	return out, cleanup, nil
}

// QueueLength returns the number of jobs currently waiting in the Redis queue.
func (c *Client) QueueLength(ctx context.Context) (int64, error) {
	n, err := c.rdb.LLen(ctx, c.opts.QueueKey).Result()
	if err != nil {
		return 0, fmt.Errorf("queue length: %w", err)
	}
	return n, nil
}

