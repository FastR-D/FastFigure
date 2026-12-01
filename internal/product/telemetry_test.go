package product

import (
	"context"
	"encoding/json"
	"fmt"
	"golang.org/x/oauth2"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

// A stopped worker makes queue assertions deterministic without a database or IO.
func queuedTelemetry(t *testing.T) *telemetryReporter {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	close(done)
	r := &telemetryReporter{queue: make(chan telemetryEvent, telemetryQueueLimit), wake: make(chan struct{}, 1), ctx: ctx, cancel: cancel, done: done}
	t.Cleanup(cancel)
	return r
}

func TestTelemetryBatchAuthAndSchema(t *testing.T) {
	batches := make(chan []map[string]any, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/issuer/api/v1/telemetry/events" || r.Header.Get("Content-Type") != "application/json" {
			t.Errorf("unexpected request: %s %s %s", r.Method, r.URL.Path, r.Header.Get("Content-Type"))
		}
		id, secret, ok := r.BasicAuth()
		id, _ = url.QueryUnescape(id)
		secret, _ = url.QueryUnescape(secret)
		if !ok || id != "figure-client" || secret != "test-secret" {
			t.Error("missing or incorrect HTTP Basic Auth")
		}
		var envelope struct {
			Events []map[string]any `json:"events"`
		}
		if err := json.NewDecoder(r.Body).Decode(&envelope); err != nil {
			t.Error(err)
		}
		batches <- envelope.Events
		w.WriteHeader(http.StatusAccepted)
	}))
	defer server.Close()
	reporter := newTelemetryReporter(server.URL+"/issuer/", "figure-client", "test-secret")
	defer reporter.close()
	if reporter.client.Timeout != 4*time.Second || telemetryFlushInterval != 10*time.Second {
		t.Fatal("incorrect timeout or flush interval")
	}
	a := &App{telemetry: reporter}
	start := time.Now().UTC()
	for range telemetryFlushThreshold {
		a.track(User{ID: "local-id", Subject: "fastcas-subject"}, "canvas", "edits_count", 1, "project-id")
	}
	select {
	case events := <-batches:
		if len(events) != telemetryFlushThreshold {
			t.Fatalf("batch has %d events", len(events))
		}
		keys := map[string]bool{}
		for _, event := range events {
			for _, field := range []string{"idempotency_key", "subject", "module", "metric_type", "value", "unit", "resource_id", "metadata", "occurred_at"} {
				if _, exists := event[field]; !exists {
					t.Errorf("missing field %s", field)
				}
			}
			if len(event) != 9 || event["subject"] != "fastcas-subject" || event["module"] != "canvas" || event["metric_type"] != "edits_count" || event["value"] != float64(1) || event["unit"] != "count" || event["resource_id"] != "project-id" {
				t.Errorf("invalid event: %+v", event)
			}
			key, _ := event["idempotency_key"].(string)
			if key == "" || keys[key] {
				t.Error("missing or duplicate idempotency key")
			}
			keys[key] = true
			if metadata, ok := event["metadata"].(map[string]any); !ok || len(metadata) != 0 {
				t.Error("metadata must be an empty object")
			}
			stamp, _ := event["occurred_at"].(string)
			occurred, err := time.Parse(time.RFC3339Nano, stamp)
			if err != nil || occurred.Before(start) || occurred.After(time.Now()) || !strings.HasSuffix(stamp, "Z") {
				t.Errorf("invalid UTC timestamp %q", stamp)
			}
		}
	case <-time.After(2 * time.Second):
		t.Fatal("threshold did not trigger an asynchronous flush")
	}
}

func TestTelemetryPeriodicFlushAndBatchLimit(t *testing.T) {
	batches := make(chan int, 4)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var envelope struct {
			Events []telemetryEvent `json:"events"`
		}
		if err := json.NewDecoder(r.Body).Decode(&envelope); err != nil {
			t.Error(err)
		}
		batches <- len(envelope.Events)
		w.WriteHeader(503) // Failed delivery must not affect callers or grow the queue.
	}))
	defer server.Close()
	r := queuedTelemetry(t)
	r.endpoint, r.client = server.URL, server.Client()
	a := &App{telemetry: r}
	for range telemetryQueueLimit {
		a.track(User{Subject: "subject"}, "canvas", "edits_count", 1, "p")
	}
	r.flush()
	for _, want := range []int{200, 200, 100} {
		if got := <-batches; got != want {
			t.Fatalf("batch size %d, want %d", got, want)
		}
	}
	if len(r.queue) != 0 {
		t.Fatal("failed batches retained")
	}
	// Drain the old threshold notification, then tick a real worker with one event.
	<-r.wake
	r.done = make(chan struct{})
	ticks := make(chan time.Time, 1)
	go r.run(ticks)
	defer r.close()
	a.track(User{Subject: "subject"}, "canvas", "active_seconds", 60, "p")
	ticks <- time.Now()
	select {
	case got := <-batches:
		if got != 1 {
			t.Fatalf("periodic batch size %d", got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("periodic flush did not deliver sub-threshold batch")
	}
}

func TestTelemetryNoopBoundAndCancellation(t *testing.T) {
	for _, config := range [][3]string{{}, {"http://localhost", "client", ""}, {"http://localhost", "", "secret+%: space"}, {"", "client", "secret+%: space"}, {"://bad", "client", "secret+%: space"}} {
		if r := newTelemetryReporter(config[0], config[1], config[2]); r != nil {
			r.close()
			t.Fatal("unconfigured reporter must be nil")
		}
	}
	(&App{}).track(User{Subject: "subject"}, "canvas", "edits_count", 1, "p")
	r := queuedTelemetry(t)
	a := &App{telemetry: r}
	a.track(User{ID: "guest"}, "collaboration", "comments_count", 1, "p")
	if len(r.queue) != 0 {
		t.Fatal("local identity used as FastCAS subject")
	}
	finished := make(chan struct{})
	go func() {
		for range 10000 {
			a.track(User{Subject: "subject"}, "canvas", "edits_count", 1, "p")
		}
		close(finished)
	}()
	select {
	case <-finished:
	case <-time.After(2 * time.Second):
		t.Fatal("full queue blocked producer")
	}
	if len(r.queue) != telemetryQueueLimit {
		t.Fatalf("queue size %d", len(r.queue))
	}
	r.close()
	<-r.queue
	a.track(User{Subject: "subject"}, "canvas", "edits_count", 1, "p")
	if len(r.queue) != telemetryQueueLimit-1 {
		t.Fatal("closed reporter accepted an event")
	}
}

func TestTelemetrySlowUpstreamDoesNotBlock(t *testing.T) {
	entered, release := make(chan struct{}), make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { close(entered); <-release }))
	defer server.Close()
	defer close(release)
	r := newTelemetryReporter(server.URL, "client", "secret+%: space")
	defer r.close()
	a := &App{telemetry: r}
	for range telemetryFlushThreshold {
		a.track(User{Subject: "subject"}, "canvas", "edits_count", 1, "p")
	}
	select {
	case <-entered:
	case <-time.After(2 * time.Second):
		t.Fatal("upstream was not called")
	}
	finished := make(chan struct{})
	go func() {
		for range 1000 {
			a.track(User{Subject: "subject"}, "canvas", "edits_count", 1, "p")
		}
		r.close()
		close(finished)
	}()
	select {
	case <-finished:
	case <-time.After(2 * time.Second):
		t.Fatal("producer or shutdown blocked on slow upstream")
	}
}

func TestTelemetryActivityAllowlist(t *testing.T) {
	for _, tc := range []struct {
		name, payload string
		status        int
		unit          string
	}{
		{"seconds minimum", `{"module":"canvas","metric_type":"active_seconds","value":1,"resource_id":"p"}`, 200, "seconds"},
		{"seconds maximum", `{"module":"components","metric_type":"active_seconds","value":300}`, 200, "seconds"},
		{"exports minimum", `{"module":"export","metric_type":"exports_count","value":1}`, 200, "count"},
		{"exports maximum", `{"module":"export","metric_type":"exports_count","value":10}`, 200, "count"},
		{"seconds too large", `{"module":"canvas","metric_type":"active_seconds","value":301}`, 400, ""},
		{"exports too large", `{"module":"export","metric_type":"exports_count","value":11}`, 400, ""},
		{"zero", `{"module":"canvas","metric_type":"active_seconds","value":0}`, 400, ""},
		{"negative", `{"module":"export","metric_type":"exports_count","value":-1}`, 400, ""},
		{"fraction", `{"module":"canvas","metric_type":"active_seconds","value":1.5}`, 400, ""},
		{"missing value", `{"module":"canvas","metric_type":"active_seconds"}`, 400, ""},
		{"string value", `{"module":"canvas","metric_type":"active_seconds","value":"60"}`, 400, ""},
		{"server metric", `{"module":"canvas","metric_type":"edits_count","value":1}`, 400, ""},
		{"unknown metric", `{"module":"canvas","metric_type":"custom","value":1}`, 400, ""},
		{"missing module", `{"metric_type":"active_seconds","value":60}`, 400, ""},
		{"invalid module", `{"module":"Canvas!","metric_type":"active_seconds","value":60}`, 400, ""},
		{"long module", fmt.Sprintf(`{"module":%q,"metric_type":"active_seconds","value":60}`, strings.Repeat("a", 65)), 400, ""},
		{"long resource", fmt.Sprintf(`{"module":"canvas","metric_type":"active_seconds","value":60,"resource_id":%q}`, strings.Repeat("a", 129)), 400, ""},
		{"null resource character", `{"module":"canvas","metric_type":"active_seconds","value":60,"resource_id":"\u0000"}`, 400, ""},
		{"spoofed subject", `{"module":"canvas","metric_type":"active_seconds","value":60,"subject":"other"}`, 400, ""},
		{"spoofed unit", `{"module":"canvas","metric_type":"active_seconds","value":60,"unit":"count"}`, 400, ""},
		{"trailing JSON", `{"module":"canvas","metric_type":"active_seconds","value":60} {}`, 400, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := &App{telemetry: queuedTelemetry(t)}
			r := httptest.NewRequest("POST", "/api/telemetry/activity", strings.NewReader(tc.payload))
			r.Header.Set("Content-Type", "application/json")
			w := httptest.NewRecorder()
			a.telemetryActivity(w, r, User{ID: "local-id", Subject: "cas-id"})
			if w.Code != tc.status {
				t.Fatalf("status %d: %s", w.Code, w.Body.String())
			}
			if tc.status == 200 {
				if len(a.telemetry.queue) != 1 {
					t.Fatal("event not queued")
				}
				e := <-a.telemetry.queue
				if e.Unit != tc.unit || e.Subject != "cas-id" {
					t.Fatalf("incorrect unit or subject: %+v", e)
				}
			} else if len(a.telemetry.queue) != 0 {
				t.Fatal("invalid event queued")
			}
		})
	}
}

func TestTelemetryActivityAuthentication(t *testing.T) {
	a := &App{Public: "http://localhost", telemetry: queuedTelemetry(t)}
	if w := call(t, a, "", "POST", "/api/telemetry/activity", `{}`, a.Public); w.Code != 401 {
		t.Fatal(w.Code)
	}
	if w := call(t, a, "", "POST", "/api/telemetry/activity", `{}`, "https://elsewhere.test"); w.Code != 403 {
		t.Fatal(w.Code)
	}
	w := httptest.NewRecorder()
	a.telemetryActivity(w, httptest.NewRequest("GET", "/api/telemetry/activity", nil), User{Subject: "cas"})
	if w.Code != 405 {
		t.Fatal(w.Code)
	}
}

func TestTelemetryFigureSave(t *testing.T) {
	a := &App{telemetry: queuedTelemetry(t)}
	u := User{ID: "local", Subject: "cas"}
	p := Project{ID: "p", Payload: json.RawMessage(`{"figure":{"nodes":[{"id":"n"}],"containers":[{"id":"c"}]}}`)}
	a.trackFigureSave(u, p, json.RawMessage(` { "figure": { "containers": [{"id":"c"}], "nodes": [{"id":"n"}] } } `))
	if len(a.telemetry.queue) != 1 {
		t.Fatal("JSON formatting counted as an edit")
	}
	if e := <-a.telemetry.queue; e.MetricType != "figure_nodes_saved" || e.Value != 2 {
		t.Fatalf("incorrect node count: %+v", e)
	}
	a.trackFigureSave(u, p, json.RawMessage(`{"figure":{"nodes":[{"id":"n"},{"id":"m"}],"containers":[{"id":"c"}]}}`))
	if e := <-a.telemetry.queue; e.MetricType != "edits_count" || e.Value != 1 {
		t.Fatalf("missing edit: %+v", e)
	}
	if e := <-a.telemetry.queue; e.MetricType != "figure_nodes_saved" || e.Value != 3 {
		t.Fatalf("incorrect node count: %+v", e)
	}
	a.trackFigureSave(u, Project{ID: "p", Payload: json.RawMessage(`{}`)}, json.RawMessage(`{}`))
	if e := <-a.telemetry.queue; e.MetricType != "figure_nodes_saved" || e.Value != 0 {
		t.Fatalf("empty figure: %+v", e)
	}
}

func TestTelemetryAuthenticatedFlows(t *testing.T) {
	a, _ := fixture(t)
	a.telemetry.close()
	a.telemetry = queuedTelemetry(t)
	// Deliberately distinguish the local user ID from the FastCAS subject.
	if _, err := a.DB.Exec(`UPDATE product_users SET subject='cas-alice' WHERE id='alice'`); err != nil {
		t.Fatal(err)
	}
	if _, err := a.DB.Exec(`UPDATE product_sessions SET token=$1 WHERE user_id='alice'`, a.encrypt(&oauth2.Token{AccessToken: "cas-alice", Expiry: time.Now().Add(time.Hour)})); err != nil {
		t.Fatal(err)
	}
	request := func(method, path, payload string, want int) map[string]any {
		t.Helper()
		w := call(t, a, "alice", method, path, payload, a.Public)
		if w.Code != want {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		var result map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	event := func(module, metric string, value int, resource string) {
		t.Helper()
		select {
		case e := <-a.telemetry.queue:
			if e.Subject != "cas-alice" || e.Module != module || e.MetricType != metric || e.Value != value || e.ResourceID != resource {
				t.Fatalf("unexpected event: %+v", e)
			}
		default:
			t.Fatalf("missing %s event", metric)
		}
	}
	noEvents := func() {
		t.Helper()
		if len(a.telemetry.queue) != 0 {
			t.Fatalf("unexpected event: %+v", <-a.telemetry.queue)
		}
	}
	request("POST", "/api/telemetry/activity", `{"module":"canvas","metric_type":"active_seconds","value":60,"resource_id":"p"}`, 200)
	event("canvas", "active_seconds", 60, "p")
	request("POST", "/api/telemetry/activity", `{"module":"export","metric_type":"exports_count","value":1,"resource_id":"p"}`, 200)
	event("export", "exports_count", 1, "p")
	request("POST", "/api/telemetry/activity", `{"module":"canvas","metric_type":"documents_created","value":1}`, 400)
	request("GET", "/api/telemetry/activity", "", 405)
	noEvents()
	id := request("POST", "/api/projects", `{"name":"Telemetry"}`, 201)["id"].(string)
	path := "/api/projects/" + id
	event("portal", "documents_created", 1, id)
	payload := `{"figure":{"title":"Figure","canvas":{"width":800,"height":600},"nodes":[{"id":"n","parentId":"stage"}],"containers":[{"id":"stage","parentId":null}],"edges":[]}}`
	request("PUT", path, fmt.Sprintf(`{"name":"Telemetry","revision":0,"payload":%s}`, payload), 200)
	event("canvas", "edits_count", 1, id)
	event("canvas", "figure_nodes_saved", 2, id)
	request("PUT", path, fmt.Sprintf(`{"name":"Renamed","revision":1,"payload":%s}`, payload), 200)
	event("canvas", "figure_nodes_saved", 2, id)
	request("PUT", path, fmt.Sprintf(`{"name":"Conflict","revision":1,"payload":%s}`, payload), 409)
	noEvents()
	thread := request("POST", path+"/comments", `{"body":"Thread"}`, 201)["id"].(string)
	event("collaboration", "comments_count", 1, id)
	request("POST", path+"/comments/"+thread+"/messages", `{"body":"Reply"}`, 201)
	event("collaboration", "comments_count", 1, id)
	request("POST", path+"/comments", `{"body":""}`, 400)
	request("POST", path+"/checkpoints", `{"label":"Checkpoint"}`, 201)
	event("collaboration", "checkpoints_created", 1, id)
	share := request("POST", path+"/shares", `{"permission":"comment"}`, 201)
	event("collaboration", "shares_created", 1, id)
	if w := call(t, a, "", "POST", "/api/shared/"+share["token"].(string)+"/comments", `{"body":"Guest comment"}`, a.Public); w.Code != 201 {
		t.Fatal(w.Code, w.Body.String())
	}
	noEvents()
	for _, kind := range []string{"components", "styles"} {
		request("PUT", "/api/user/records/"+kind+"/asset", `{"revision":0,"data":{}}`, 200)
		event("library", "components_reused", 1, "asset")
		request("PUT", "/api/user/records/"+kind+"/asset", `{"revision":0,"data":{}}`, 409)
	}
	request("PUT", "/api/user/records/preferences/mine", `{"revision":0,"data":{}}`, 200)
	noEvents()
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var input map[string]any
		_ = json.NewDecoder(r.Body).Decode(&input)
		if input["requestId"] == "failure" {
			problem(w, 503, "failed")
			return
		}
		respond(w, 201, map[string]string{"id": "run-1"})
	}))
	defer upstream.Close()
	a.harness, _ = url.Parse(upstream.URL)
	t.Setenv("FASTFIGURE_HARNESS_TOKEN", "figure-fixture-token")
	if _, err := a.DB.Exec(`INSERT INTO product_harness_resources(id,project_id,kind) VALUES('session-1',$1,'sessions')`, id); err != nil {
		t.Fatal(err)
	}
	request("POST", path+"/harness/sessions/session-1/runs", `{"requestId":"first"}`, 201)
	event("ai_assistant", "ai_runs", 1, id)
	request("POST", path+"/harness/sessions/session-1/runs", `{"requestId":"first"}`, 201)
	request("POST", path+"/harness/sessions/session-1/runs", `{"requestId":"failure"}`, 503)
	noEvents()
}
