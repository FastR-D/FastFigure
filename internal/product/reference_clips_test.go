package product

import (
	"strings"
	"testing"
)

func TestReferenceClipsUpgradeIsolationAndConflicts(t *testing.T) {
	a, _ := fixture(t)
	const base = "/api/user/records/"
	request := func(user, method, path, data string, status int) string {
		t.Helper()
		w := call(t, a, user, method, base+path, data, a.Public)
		if w.Code != status {
			t.Fatalf("%s %s: got %d: %s", method, path, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	// Simulate upgrading a deployed database with an existing personal library.
	if _, err := a.DB.Exec(`ALTER TABLE product_user_records DROP CONSTRAINT product_user_records_kind_v2_check,
 ADD CONSTRAINT product_user_records_kind_check CHECK(kind IN ('components','styles','preferences'))`); err != nil {
		t.Fatal(err)
	}
	request("alice", "PUT", "styles/mine", `{"revision":0,"data":{"name":"retained"}}`, 200)
	for range 2 {
		if _, err := a.DB.Exec(schema); err != nil {
			t.Fatal(err)
		}
	}
	if !strings.Contains(request("alice", "GET", "styles", "", 200), "retained") {
		t.Fatal("upgrade lost an existing style")
	}
	const path = "reference-clips/collection"
	const clip = `{"revision":0,"data":{"version":1,"assets":[{"title":"alice-private-clip"}]}}`
	request("alice", "PUT", path, clip, 200)
	request("alice", "PUT", path, clip, 409)
	request("bob", "DELETE", path, `{"revision":1}`, 409)
	if !strings.Contains(request("alice", "GET", "reference-clips", "", 200), "alice-private-clip") ||
		strings.Contains(request("bob", "GET", "reference-clips", "", 200), "alice-private-clip") {
		t.Fatal("clip collection is not isolated by account")
	}
	request("alice", "PUT", path, `{"revision":1,"data":{"version":1,"assets":[]}}`, 200)
	request("alice", "DELETE", path, `{"revision":1}`, 409)
	request("alice", "DELETE", path, `{"revision":2}`, 200)
}
