package product

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
)

func (a *App) collaboration(w http.ResponseWriter, r *http.Request, u User, p Project, path string) {
	parts := strings.Split(path, "/")
	switch parts[0] {
	case "transfer":
		if len(parts) != 1 || r.Method != "POST" {
			break
		}
		if !p.CanManage {
			problem(w, 403, "仅所有者可转移项目")
			return
		}
		var in struct {
			TeamID     string `json:"teamId"`
			Visibility string `json:"visibility"`
		}
		if !body(w, r, &in) {
			return
		}
		if in.Visibility == "" {
			in.Visibility = "private"
		}
		if in.Visibility != "private" && in.Visibility != "team" {
			problem(w, 400, "可见性无效")
			return
		}
		if in.TeamID != "" {
			role, e := a.teamRole(r.Context(), u, in.TeamID)
			if e != nil || role != "owner" && role != "admin" {
				problem(w, 403, "需要目标团队管理权限")
				return
			}
		} else {
			in.Visibility = "private"
		}
		if a.execOK(w, r, `UPDATE product_projects SET team_id=NULLIF($1,''),visibility=$2,revision=revision+1,updated_at=now() WHERE id=$3`, in.TeamID, in.Visibility, p.ID) {
			a.changed(p.ID, "project.updated", map[string]any{"accessChanged": true})
			ok(w)
		}
		return
	case "members":
		a.projectMembers(w, r, u, p, parts)
		return
	case "invitations":
		if len(parts) != 1 {
			break
		}
		if !p.CanInvite {
			problem(w, 403, "没有邀请权限")
			return
		}
		a.invitations(w, r, u, "project", p.ID, p.CanManage)
		return
	case "shares":
		a.shares(w, r, u, p, parts)
		return
	case "comments":
		a.comments(w, r, u, p, parts)
		return
	case "checkpoints":
		a.checkpoints(w, r, u, p, parts)
		return
	case "collaboration":
		if len(parts) < 2 {
			break
		}
		if len(parts) == 2 && parts[1] == "events" && r.Method == "GET" {
			a.events(w, r, u, p)
			return
		}
		if parts[1] == "presence" {
			if len(parts) == 2 && r.Method == "GET" {
				respond(w, 200, a.collabHub().Peers(p.ID))
				return
			}
			if len(parts) == 2 && r.Method == "POST" {
				var in Presence
				if !body(w, r, &in) {
					return
				}
				if in.ClientID == "" || len(in.ClientID) > 100 || len(in.TargetID) > 100 || len(in.TargetLabel) > 300 {
					problem(w, 400, "在线状态无效")
					return
				}
				in.UserID = u.ID
				in.UserName = u.Name
				in.Color = "#" + digest(u.ID)[:6]
				if !a.collabHub().Touch(p.ID, in) {
					problem(w, 409, "客户端标识已使用")
					return
				}
				ok(w)
				return
			}
			if len(parts) == 3 && r.Method == "DELETE" {
				a.collabHub().Leave(p.ID, parts[2], u.ID)
				ok(w)
				return
			}
		}
	}
	problem(w, 405, "method not allowed")
}
func (a *App) projectMembers(w http.ResponseWriter, r *http.Request, u User, p Project, parts []string) {
	if len(parts) == 1 && r.Method == "GET" {
		a.jsonList(w, r, `SELECT u.id AS "userId",u.name,u.email,'owner' AS role,'owner' AS source FROM product_users u WHERE u.id=$2 UNION ALL SELECT u.id,u.name,u.email,m.role,'project' FROM product_project_members m JOIN product_users u ON u.id=m.user_id WHERE project_id=$1 AND user_id<>$2 UNION ALL SELECT u.id,u.name,u.email,CASE WHEN m.role IN ('owner','admin') THEN 'maintainer' ELSE 'viewer' END,'team' FROM product_team_members m JOIN product_users u ON u.id=m.user_id WHERE m.team_id=$3 AND u.id<>$2 AND (m.role IN ('owner','admin') OR $4='team') AND NOT EXISTS(SELECT 1 FROM product_project_members pm WHERE pm.project_id=$1 AND pm.user_id=u.id)`, p.ID, p.OwnerID, p.TeamID, p.Visibility)
		return
	}
	if !p.CanInvite {
		problem(w, 403, "没有成员管理权限")
		return
	}
	if len(parts) != 2 || parts[1] == p.OwnerID || parts[1] == u.ID {
		problem(w, 400, "不能修改项目所有者或自己")
		return
	}
	var target string
	err := a.DB.QueryRowContext(r.Context(), `SELECT role FROM product_project_members WHERE project_id=$1 AND user_id=$2`, p.ID, parts[1]).Scan(&target)
	if err != nil && !missing(err) {
		problem(w, 503, "成员读取失败")
		return
	}
	if !p.CanManage && (target == "owner" || target == "maintainer") {
		problem(w, 403, "不能修改同级成员")
		return
	}
	if r.Method == "PATCH" {
		var in struct {
			Role string `json:"role"`
		}
		if !body(w, r, &in) {
			return
		}
		if !projectRole(in.Role) && in.Role != "owner" {
			problem(w, 400, "角色无效")
			return
		}
		if !p.CanManage && (in.Role == "owner" || in.Role == "maintainer") {
			problem(w, 403, "不能授予管理权限")
			return
		}
		if a.execOK(w, r, `INSERT INTO product_project_members(project_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(project_id,user_id) DO UPDATE SET role=excluded.role,updated_at=now()`, p.ID, parts[1], in.Role) {
			a.changed(p.ID, "project.updated", map[string]bool{"accessChanged": true})
			ok(w)
		}
		return
	}
	if r.Method == "DELETE" {
		if a.execOK(w, r, `DELETE FROM product_project_members WHERE project_id=$1 AND user_id=$2`, p.ID, parts[1]) {
			a.changed(p.ID, "project.updated", map[string]bool{"accessChanged": true})
			ok(w)
		}
		return
	}
	problem(w, 405, "method not allowed")
}
func (a *App) accessRequests(w http.ResponseWriter, r *http.Request, u User, p Project, path string) {
	parts := strings.Split(path, "/")
	if len(parts) == 1 && r.Method == "POST" {
		if p.Archived {
			problem(w, 404, "项目不存在")
			return
		}
		var in struct {
			RequestedRole string `json:"requestedRole"`
			Message       string `json:"message"`
		}
		if !body(w, r, &in) {
			return
		}
		if !projectRole(in.RequestedRole) || len(in.Message) > 2000 {
			problem(w, 400, "申请无效")
			return
		}
		if a.execOK(w, r, `INSERT INTO product_access_requests(id,project_id,user_id,requested_role,message) VALUES($1,$2,$3,$4,$5) ON CONFLICT(project_id,user_id) WHERE status='pending' DO UPDATE SET requested_role=excluded.requested_role,message=excluded.message`, randomID(), p.ID, u.ID, in.RequestedRole, in.Message) {
			a.changed(p.ID, "presence", a.collabHub().Peers(p.ID))
			ok(w)
		}
		return
	}
	if !p.CanInvite {
		problem(w, 403, "需要邀请权限")
		return
	}
	if len(parts) == 1 && r.Method == "GET" {
		a.jsonList(w, r, `SELECT ar.id,ar.user_id AS "userId",u.name,u.email,ar.requested_role AS "requestedRole",ar.message,ar.status,ar.created_at AS "createdAt" FROM product_access_requests ar JOIN product_users u ON u.id=ar.user_id WHERE ar.project_id=$1 ORDER BY ar.created_at DESC`, p.ID)
		return
	}
	if len(parts) == 3 && parts[2] == "decision" && r.Method == "POST" {
		var in struct {
			Decision string `json:"decision"`
		}
		if !body(w, r, &in) {
			return
		}
		if in.Decision != "approved" && in.Decision != "rejected" {
			problem(w, 400, "决定无效")
			return
		}
		tx, err := a.DB.BeginTx(r.Context(), nil)
		if err != nil {
			problem(w, 503, "审批失败")
			return
		}
		defer tx.Rollback()
		var uid, role string
		if tx.QueryRowContext(r.Context(), `SELECT user_id,requested_role FROM product_access_requests WHERE id=$1 AND project_id=$2 AND status='pending' FOR UPDATE`, parts[1], p.ID).Scan(&uid, &role) != nil {
			problem(w, 404, "待审批申请不存在")
			return
		}
		if !p.CanManage && role == "maintainer" {
			problem(w, 403, "仅所有者可批准维护者")
			return
		}
		if in.Decision == "approved" {
			_, err = tx.ExecContext(r.Context(), `INSERT INTO product_project_members(project_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(project_id,user_id) DO UPDATE SET role=excluded.role,updated_at=now() WHERE product_project_members.role NOT IN ('owner','maintainer')`, p.ID, uid, role)
			if err != nil {
				problem(w, 503, "审批失败")
				return
			}
		}
		_, err = tx.ExecContext(r.Context(), `UPDATE product_access_requests SET status=$1,decided_by=$2,decided_at=now() WHERE id=$3`, in.Decision, u.ID, parts[1])
		if err != nil || tx.Commit() != nil {
			problem(w, 503, "审批失败")
			return
		}
		a.changed(p.ID, "project.updated", map[string]bool{"accessChanged": true})
		ok(w)
		return
	}
	problem(w, 405, "method not allowed")
}
func (a *App) events(w http.ResponseWriter, r *http.Request, u User, p Project) {
	f, ok := w.(http.Flusher)
	if !ok {
		problem(w, 500, "不支持事件流")
		return
	}
	ch, cancel := a.collabHub().Subscribe(p.ID)
	defer cancel()
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	send := func(name string, data any) bool {
		b, _ := json.Marshal(data)
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(10 * time.Second))
		_, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", name, b)
		f.Flush()
		return err == nil
	}
	if !send("connected", map[string]any{"projectId": p.ID, "revision": p.Revision}) || !send("presence", a.collabHub().Peers(p.ID)) {
		return
	}
	heartbeat := time.NewTicker(20 * time.Second)
	defer heartbeat.Stop()
	valid := func() bool {
		current, _, err := a.authenticate(r)
		if err != nil {
			return false
		}
		latest, e := a.project(r.Context(), p.ID, "")
		if e != nil {
			return false
		}
		ac, e := a.access(r.Context(), current, latest)
		return e == nil && ac.CanRead && !latest.Archived
	}
	for {
		select {
		case <-r.Context().Done():
			return
		case e := <-ch:
			if !valid() {
				return
			}
			if !send(e.Name, e.Data) {
				return
			}
		case <-heartbeat.C:
			if !valid() {
				return
			}
			_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(10 * time.Second))
			if _, err := fmt.Fprint(w, ": heartbeat\n\n"); err != nil {
				return
			}
			f.Flush()
			if !send("presence", a.collabHub().Peers(p.ID)) {
				return
			}
		}
	}
}
