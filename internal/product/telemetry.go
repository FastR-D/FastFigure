package product

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"reflect"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	telemetryQueueLimit     = 500
	telemetryFlushThreshold = 20
	telemetryBatchLimit     = 200 // FastCAS accepts at most 200 events per request.
	telemetryFlushInterval  = 10 * time.Second
)

type telemetryEvent struct {
	IdempotencyKey string          `json:"idempotency_key"`
	Subject        string          `json:"subject"`
	Module         string          `json:"module"`
	MetricType     string          `json:"metric_type"`
	Value          int             `json:"value"`
	Unit           string          `json:"unit"`
	ResourceID     string          `json:"resource_id"`
	Metadata       json.RawMessage `json:"metadata"`
	OccurredAt     time.Time       `json:"occurred_at"`
}

// Telemetry is best effort: full queues and failed deliveries are dropped. Only
// the worker performs network IO, and shutdown cancels any outstanding request.
type telemetryReporter struct {
	endpoint, clientID, secret string
	client                     *http.Client
	queue                      chan telemetryEvent
	wake                       chan struct{}
	ctx                        context.Context
	cancel                     context.CancelFunc
	done                       chan struct{}
}

func newTelemetryReporter(issuer, clientID, secret string) *telemetryReporter {
	if strings.TrimSpace(issuer) == "" || strings.TrimSpace(clientID) == "" || strings.TrimSpace(secret) == "" {
		return nil
	}
	u, err := url.Parse(issuer)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil
	}
	ctx, cancel := context.WithCancel(context.Background())
	t := &telemetryReporter{
		endpoint: strings.TrimRight(issuer, "/") + "/api/v1/telemetry/events",
		clientID: clientID, secret: secret,
		client: &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		queue:  make(chan telemetryEvent, telemetryQueueLimit), wake: make(chan struct{}, 1),
		ctx: ctx, cancel: cancel, done: make(chan struct{}),
	}
	go func() {
		ticker := time.NewTicker(telemetryFlushInterval)
		defer ticker.Stop()
		t.run(ticker.C)
	}()
	return t
}

func (t *telemetryReporter) close() {
	if t != nil {
		t.cancel()
		<-t.done
	}
}

func (t *telemetryReporter) enqueue(event telemetryEvent) {
	if t == nil || t.ctx.Err() != nil {
		return
	}
	select {
	case t.queue <- event:
	default:
		return
	}
	if len(t.queue) >= telemetryFlushThreshold {
		select {
		case t.wake <- struct{}{}:
		default:
		}
	}
}

func (t *telemetryReporter) run(ticks <-chan time.Time) {
	defer close(t.done)
	for {
		select {
		case <-t.ctx.Done():
			return
		case <-ticks:
			t.flush()
		case <-t.wake:
			if len(t.queue) >= telemetryFlushThreshold {
				t.flush()
			}
		}
	}
}

func (t *telemetryReporter) flush() {
	// Snapshot the queue length so sustained traffic cannot starve cancellation.
	for remaining := len(t.queue); remaining > 0 && t.ctx.Err() == nil; {
		n := min(remaining, telemetryBatchLimit)
		events := make([]telemetryEvent, n)
		for i := range events {
			events[i] = <-t.queue
		}
		remaining -= n
		payload, err := json.Marshal(struct {
			Events []telemetryEvent `json:"events"`
		}{events})
		if err != nil {
			continue
		}
		req, err := http.NewRequestWithContext(t.ctx, http.MethodPost, t.endpoint, bytes.NewReader(payload))
		if err != nil {
			continue
		}
		req.SetBasicAuth(url.QueryEscape(t.clientID), url.QueryEscape(t.secret))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-FastCAS-Activity-Aggregation", "daily")
		resp, err := t.client.Do(req)
		if err == nil {
			_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
			resp.Body.Close()
		}
	}
}

func (a *App) track(u User, module, metric string, value int, resource string) {
	if a.telemetry == nil || u.Subject == "" {
		return
	}
	unit := "count"
	if metric == "active_seconds" {
		unit = "seconds"
	}
	a.telemetry.enqueue(telemetryEvent{
		IdempotencyKey: randomID(), Subject: u.Subject, Module: module,
		MetricType: metric, Value: value, Unit: unit, ResourceID: resource,
		Metadata: json.RawMessage(`{}`), OccurredAt: time.Now().UTC(),
	})
}

func (a *App) trackFigureSave(u User, p Project, payload json.RawMessage) {
	if a.telemetry == nil {
		return
	}
	var before, after map[string]any
	if json.Unmarshal(payload, &after) != nil {
		return
	}
	_ = json.Unmarshal(p.Payload, &before)
	if !reflect.DeepEqual(before, after) {
		a.track(u, "canvas", "edits_count", 1, p.ID)
	}
	figure, _ := after["figure"].(map[string]any)
	nodes, _ := figure["nodes"].([]any)
	containers, _ := figure["containers"].([]any)
	a.track(u, "canvas", "figure_nodes_saved", len(nodes)+len(containers), p.ID)
}

var telemetryModule = regexp.MustCompile(`^[a-z0-9._-]{1,64}$`)

func (a *App) telemetryActivity(w http.ResponseWriter, r *http.Request, u User) {
	if r.Method != http.MethodPost {
		problem(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var in struct {
		Module     string `json:"module"`
		MetricType string `json:"metric_type"`
		Value      int    `json:"value"`
		ResourceID string `json:"resource_id"`
	}
	if !body(w, r, &in) {
		return
	}
	limit := 0
	switch in.MetricType {
	case "active_seconds":
		limit = 300
	case "exports_count":
		limit = 10
	}
	if in.Value < 1 || in.Value > limit || !telemetryModule.MatchString(in.Module) || utf8.RuneCountInString(in.ResourceID) > 128 || strings.ContainsRune(in.ResourceID, 0) {
		problem(w, http.StatusBadRequest, "无效的活动指标")
		return
	}
	a.track(u, in.Module, in.MetricType, in.Value, in.ResourceID)
	ok(w)
}
