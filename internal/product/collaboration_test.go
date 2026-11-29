package product

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestCloudCollaborationFlows(t *testing.T) {
	a, _ := fixture(t)
	// The complete schema can be applied again to an existing deployment.
	if _, err := a.DB.Exec(schema); err != nil {
		t.Fatal(err)
	}
	request := func(user, method, path, payload string, want int) map[string]any {
		t.Helper()
		w := call(t, a, user, method, path, payload, a.Public)
		if w.Code != want {
			t.Fatalf("%s %s as %s: %d %s", method, path, user, w.Code, w.Body.String())
		}
		var v map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &v)
		return v
	}
	team := request("alice", "POST", "/api/teams", `{"name":"Lab"}`, 201)["id"].(string)
	invitation := request("alice", "POST", "/api/teams/"+team+"/invitations", `{"role":"member"}`, 201)
	request("bob", "POST", "/api/invitations/"+invitation["token"].(string)+"/accept", `{}`, 200)
	request("bob", "POST", "/api/invitations/"+invitation["token"].(string)+"/accept", `{}`, 410)
	p := request("alice", "POST", "/api/projects", fmt.Sprintf(`{"name":"Shared figure","teamId":%q,"visibility":"team"}`, team), 201)
	id := p["id"].(string)
	path := "/api/projects/" + id
	for _, tc := range []struct {
		user, scope string
		count       int
	}{{"bob", "team", 1}, {"bob", "shared", 0}, {"admin", "all", 0}, {"admin", "site", 1}} {
		w := call(t, a, tc.user, "GET", "/api/projects?scope="+tc.scope, "", "")
		var items []Project
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &items) != nil || len(items) != tc.count {
			t.Fatalf("scope %s as %s: %s", tc.scope, tc.user, w.Body.String())
		}
		if len(items) > 0 && items[0].MemberCount != 2 {
			t.Fatalf("inherited members missing: %+v", items[0])
		}
	}
	if w := call(t, a, "bob", "GET", "/api/projects?scope=site", "", ""); w.Code != 403 {
		t.Fatal("site list exposed")
	}
	request("alice", "DELETE", "/api/teams/"+team+"/members/alice", `{}`, 409)
	request("alice", "PATCH", "/api/teams/"+team+"/members/bob", `{"role":"owner"}`, 200)
	request("bob", "PATCH", "/api/teams/"+team+"/members/alice", `{"role":"admin"}`, 200)
	request("alice", "PATCH", "/api/teams/"+team+"/members/bob", `{"role":"member"}`, 403)
	request("bob", "PATCH", "/api/teams/"+team+"/members/alice", `{"role":"owner"}`, 200)
	request("alice", "PATCH", "/api/teams/"+team+"/members/bob", `{"role":"member"}`, 200)
	request("bob", "POST", path+"/collaboration/presence", `{"clientId":"tab","userId":"alice","userName":"spoofed","targetLabel":"node"}`, 200)
	peers := a.collabHub().Peers(id)
	if len(peers) != 1 || peers[0].UserID != "bob" || peers[0].UserName != "bob" {
		t.Fatal("presence identity spoofing", peers)
	}
	request("alice", "POST", path+"/collaboration/presence", `{"clientId":"tab"}`, 409)
	request("bob", "DELETE", path+"/collaboration/presence/tab", `{}`, 200)

	ac := request("bob", "GET", path+"/access", "", 200)
	if ac["myRole"] != "viewer" || ac["canWrite"] != false {
		t.Fatal(ac)
	}
	request("bob", "PUT", path, `{"name":"Blocked","revision":0,"payload":{}}`, 403)
	request("bob", "PUT", path+"/records/history/x", `{"revision":0,"data":{}}`, 403)
	request("bob", "GET", path+"/harness/profiles", "", 403)
	request("alice", "PATCH", path+"/members/bob", `{"role":"editor"}`, 200)
	request("bob", "PUT", path, `{"name":"Edited","revision":0,"payload":{}}`, 200)
	request("bob", "DELETE", path, "", 403)
	request("bob", "POST", path+"/invitations", `{"role":"viewer"}`, 403)
	thread := request("bob", "POST", path+"/comments", `{"body":"Check this","targetType":"node","targetRef":{"id":"n"}}`, 201)["id"].(string)
	request("alice", "POST", path+"/comments/"+thread+"/messages", `{"body":"Done"}`, 201)
	request("alice", "PATCH", path+"/comments/"+thread, `{"status":"resolved"}`, 200)
	cp := request("bob", "POST", path+"/checkpoints", `{"label":"Reviewed"}`, 201)["id"].(string)
	request("alice", "POST", path+"/checkpoints/"+cp+"/restore", `{"revision":1}`, 200)
	request("alice", "POST", path+"/checkpoints/"+cp+"/restore", `{"revision":1}`, 409)
	var protected int
	if a.DB.QueryRow(`SELECT count(*) FROM product_checkpoints WHERE project_id=$1 AND source='pre_restore'`, id).Scan(&protected) != nil || protected != 1 {
		t.Fatal("missing pre-restore snapshot")
	}
	share := request("alice", "POST", path+"/shares", `{"permission":"comment"}`, 201)
	shared := "/api/shared/" + share["token"].(string)
	result := request("", "GET", shared, "", 200)
	if len(result["comments"].([]any)) != 0 {
		t.Fatal("internal discussion leaked")
	}
	guestThread := request("", "POST", shared+"/comments", `{"body":"Guest feedback","guestName":"Reviewer"}`, 201)["id"].(string)
	request("", "POST", shared+"/comments", fmt.Sprintf(`{"body":"Not allowed","threadId":%q}`, thread), 404)
	request("", "POST", shared+"/comments", fmt.Sprintf(`{"body":"Follow up","threadId":%q}`, guestThread), 201)
	readShare := request("alice", "POST", path+"/shares", `{"permission":"read"}`, 201)
	request("", "POST", "/api/shared/"+readShare["token"].(string)+"/comments", `{"body":"Blocked"}`, 403)
	request("alice", "DELETE", path+"/shares/"+share["id"].(string), `{}`, 200)
	request("", "GET", shared, "", 404)
	request("alice", "PUT", "/api/user/records/styles/mine", `{"revision":0,"data":{"name":"style"}}`, 200)
	request("bob", "PUT", "/api/user/records/styles/mine", `{"revision":0,"data":{"name":"other"}}`, 200)
	request("alice", "PUT", "/api/user/records/styles/mine", `{"revision":0,"data":{}}`, 409)
	request("alice", "DELETE", "/api/user/records/styles/mine", `{"revision":1}`, 200)
	request("alice", "DELETE", path, "", 200)
	request("alice", "GET", path, "", 404)
	request("alice", "DELETE", "/api/teams/"+team, "", 200)
}
func TestPrivateAccessInvitationsAndRequests(t *testing.T) {
	a, _ := fixture(t)
	create := call(t, a, "alice", "POST", "/api/projects", `{"name":"Private"}`, a.Public)
	var p Project
	_ = json.Unmarshal(create.Body.Bytes(), &p)
	path := "/api/projects/" + p.ID
	w := call(t, a, "bob", "GET", path+"/access", "", "")
	var ac ProjectAccess
	_ = json.Unmarshal(w.Body.Bytes(), &ac)
	if w.Code != 200 || ac.HasAccess || !ac.CanRequestAccess {
		t.Fatal(w.Body.String())
	}
	if w = call(t, a, "bob", "POST", path+"/access-requests", `{"requestedRole":"commenter","message":"Review"}`, a.Public); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var id string
	if a.DB.QueryRow(`SELECT id FROM product_access_requests WHERE project_id=$1`, p.ID).Scan(&id) != nil {
		t.Fatal("request missing")
	}
	if w = call(t, a, "alice", "POST", path+"/access-requests/"+id+"/decision", `{"decision":"approved"}`, a.Public); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if w = call(t, a, "bob", "POST", path+"/comments", `{"body":"Review"}`, a.Public); w.Code != 201 {
		t.Fatal(w.Body.String())
	}
	if w = call(t, a, "bob", "PUT", path, `{"name":"Blocked","payload":{},"revision":0}`, a.Public); w.Code != 403 {
		t.Fatal(w.Code)
	}
	if w = call(t, a, "alice", "POST", path+"/invitations", `{"email":"other@example.test","role":"viewer"}`, a.Public); w.Code != 201 {
		t.Fatal(w.Body.String())
	}
	var inv map[string]string
	_ = json.Unmarshal(w.Body.Bytes(), &inv)
	if w = call(t, a, "bob", "POST", "/api/invitations/"+inv["token"]+"/accept", `{}`, a.Public); w.Code != 403 {
		t.Fatal(w.Code)
	}
	if w = call(t, a, "alice", "POST", "/api/invitations/"+inv["id"]+"/resend", `{}`, a.Public); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if w = call(t, a, "bob", "POST", "/api/invitations/"+inv["token"]+"/accept", `{}`, a.Public); w.Code != 410 {
		t.Fatal(w.Code)
	}
}
