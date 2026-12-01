package product

import (
	"encoding/json"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestLiveLocalFastHarness(t *testing.T) {
	tokenFile := os.Getenv("LIVE_FASTHARNESS_TOKEN_FILE")
	if tokenFile == "" {
		t.Skip("LIVE_FASTHARNESS_TOKEN_FILE is required for a real model turn")
	}
	t.Setenv("FASTFIGURE_HARNESS_URL", localHarnessEndpoint)
	t.Setenv("FASTFIGURE_HARNESS_TOKEN_FILE", tokenFile)
	t.Setenv("FASTFIGURE_HARNESS_TOKEN", "")
	t.Setenv("FASTHARNESS_TOKEN", "")
	a, _ := fixture(t)
	request := func(user, method, path, payload string, status int) []byte {
		t.Helper()
		response := call(t, a, user, method, path, payload, a.Public)
		if response.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, response.Code, response.Body.String())
		}
		return response.Body.Bytes()
	}
	project := func(name string) Project {
		var p Project
		if err := json.Unmarshal(request("alice", "POST", "/api/projects", `{"name":"`+name+`"}`, 201), &p); err != nil {
			t.Fatal(err)
		}
		return p
	}
	first, second := project("Real Figure bridge"), project("Other Figure project")
	base := "/api/projects/" + first.ID + "/harness"
	profiles := request("alice", "GET", base+"/profiles", "", 200)
	if !strings.Contains(string(profiles), "fastfigure-codex") || strings.Contains(string(profiles), "fastppt-codex") {
		t.Fatalf("unexpected figure profiles: %s", profiles)
	}
	var session struct{ ID, App, ProjectID string }
	if err := json.Unmarshal(request("alice", "POST", base+"/sessions", `{"app":"fastppt","projectId":"wrong","profileId":"local-claude","title":"Figure references"}`, 201), &session); err != nil || session.App != "fastfigure" || session.ProjectID != first.ID {
		t.Fatalf("invalid session binding: %+v (%v)", session, err)
	}
	var run struct{ ID, Status, Output string }
	content := `{"requestId":"figure-local-live","content":"Call the fastfigure_catalog read_catalog_entry MCP tool for structure-reconstruction. Then return a JSON object with message set to the exact catalog title and figure set to null. Return only the JSON object in the final answer."}`
	if err := json.Unmarshal(request("alice", "POST", base+"/sessions/"+session.ID+"/runs", content, 201), &run); err != nil {
		t.Fatal(err)
	}
	runPath := "/runs/" + run.ID
	request("alice", "GET", "/api/projects/"+second.ID+"/harness"+runPath, "", 404)
	var events strings.Builder
	for after, deadline := 0, time.Now().Add(2*time.Minute); time.Now().Before(deadline); {
		var page struct {
			Events   []struct{ Sequence int }
			Terminal bool
		}
		raw := request("alice", "GET", base+runPath+"/events?after="+strconv.Itoa(after)+"&wait=1000", "", 200)
		if err := json.Unmarshal(raw, &page); err != nil {
			t.Fatal(err)
		}
		events.Write(raw)
		for _, event := range page.Events {
			after = event.Sequence
		}
		if page.Terminal {
			_ = json.Unmarshal(request("alice", "GET", base+runPath, "", 200), &run)
			var output struct {
				Message string
				Figure  json.RawMessage
			}
			final := strings.TrimSpace(run.Output)
			final = strings.TrimPrefix(strings.TrimPrefix(final, "```json"), "```")
			final = strings.TrimSuffix(final, "```")
			if run.Status != "completed" || json.Unmarshal([]byte(final), &output) != nil || output.Message != "Reconstruct a reference figure" || string(output.Figure) != "null" ||
				!strings.Contains(events.String(), "mcp__fastfigure_catalog__read_catalog_entry") {
				t.Fatalf("Figure model/tool did not complete: %+v", run)
			}
			return
		}
	}
	t.Fatal("Figure run did not finish")
}
