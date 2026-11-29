package product

import (
	"sync"
	"testing"
	"time"
)

func TestRoleResolutionPrecedence(t *testing.T) {
	p := Project{ID: "p", OwnerID: "owner", TeamID: "team", Visibility: "team"}
	for _, tc := range []struct {
		name                             string
		user                             User
		explicit, team, visibility, want string
	}{
		{"site admin", User{ID: "u", Role: "admin"}, "viewer", "member", "private", "owner"},
		{"project owner", User{ID: "owner"}, "viewer", "member", "private", "owner"},
		{"explicit overrides team admin", User{ID: "u"}, "commenter", "admin", "team", "commenter"},
		{"team owner inherits", User{ID: "u"}, "", "owner", "private", "maintainer"},
		{"team admin inherits private", User{ID: "u"}, "", "admin", "private", "maintainer"},
		{"team member visible", User{ID: "u"}, "", "member", "team", "viewer"},
		{"team member private", User{ID: "u"}, "", "member", "private", ""},
		{"outsider", User{ID: "u"}, "", "", "team", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p.Visibility = tc.visibility
			if got := effectiveRole(tc.user, p, tc.explicit, tc.team); got != tc.want {
				t.Fatalf("got %q want %q", got, tc.want)
			}
		})
	}
	p.TeamID = ""
	if got := effectiveRole(User{ID: "u"}, p, "", "owner"); got != "" {
		t.Fatal("personal project inherited team role")
	}
}
func TestPermissionMatrix(t *testing.T) {
	for _, tc := range []struct {
		role                                          string
		read, write, comment, invite, manage, harness bool
	}{
		{"owner", true, true, true, true, true, true}, {"maintainer", true, true, true, true, false, true}, {"editor", true, true, true, false, false, true}, {"commenter", true, false, true, false, false, false}, {"viewer", true, false, false, false, false, false}, {"", false, false, false, false, false, false}, {"invalid", false, false, false, false, false, false},
	} {
		t.Run(tc.role, func(t *testing.T) {
			a := capabilities(tc.role)
			if a.HasAccess != tc.read || a.CanRead != tc.read || a.CanWrite != tc.write || a.CanComment != tc.comment || a.CanInvite != tc.invite || a.CanManage != tc.manage || a.CanUseHarness != tc.harness {
				t.Fatalf("wrong capabilities %+v", a)
			}
		})
	}
}
func TestCollabHubIsolationTTLAndOwnership(t *testing.T) {
	h := NewCollabHub()
	ch, stop := h.Subscribe("p")
	defer stop()
	other, stopOther := h.Subscribe("other")
	defer stopOther()
	if !h.Touch("p", Presence{ClientID: "browser", UserID: "alice", UserName: "Alice"}) {
		t.Fatal("presence rejected")
	}
	if event := <-ch; event.Name != "presence" {
		t.Fatal(event.Name)
	}
	if h.Touch("p", Presence{ClientID: "browser", UserID: "bob"}) {
		t.Fatal("client takeover accepted")
	}
	h.Leave("p", "browser", "bob")
	<-ch
	if len(h.Peers("p")) != 1 {
		t.Fatal("removed someone else's presence")
	}
	h.Publish("p", "project.updated", map[string]int{"revision": 2})
	if event := <-ch; event.Name != "project.updated" {
		t.Fatal(event.Name)
	}
	select {
	case e := <-other:
		t.Fatalf("cross-project event %+v", e)
	default:
	}
	h.mu.Lock()
	p := h.presence["p"]["browser"]
	p.UpdatedAt = time.Now().Add(-36 * time.Second)
	h.presence["p"]["browser"] = p
	h.mu.Unlock()
	if len(h.Peers("p")) != 0 {
		t.Fatal("expired presence retained")
	}
	stop()
	stop() // Cleanup is idempotent.
}
func TestCollabHubSlowSubscriberAndConcurrentUse(t *testing.T) {
	h := NewCollabHub()
	ch, stop := h.Subscribe("p")
	defer stop()
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for n := 0; n < 100; n++ {
				h.Publish("p", "comment.updated", n)
				h.Peers("p")
			}
		}()
	}
	wg.Wait()
	resync := false
	for len(ch) > 0 {
		if (<-ch).Name == "connected" {
			resync = true
		}
	}
	if !resync {
		t.Fatal("slow subscriber must resync")
	}
}
