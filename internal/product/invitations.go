package product

import (
	"net/http"
	"strings"
	"time"
)

func (a *App) invitations(w http.ResponseWriter, r *http.Request, u User, kind, id string, owner bool) {
	if r.Method == "GET" {
		a.jsonList(w, r, `SELECT id,resource_type AS "resourceType",resource_id AS "resourceId",email_normalized AS email,role,message,CASE WHEN status='pending' AND expires_at<=now() THEN 'expired' ELSE status END AS status,expires_at AS "expiresAt",created_at AS "createdAt" FROM product_invitations WHERE resource_type=$1 AND resource_id=$2 ORDER BY created_at DESC`, kind, id)
		return
	}
	if r.Method == "POST" {
		var in struct {
			Email   string `json:"email"`
			Role    string `json:"role"`
			Message string `json:"message"`
		}
		if !body(w, r, &in) {
			return
		}
		in.Email = strings.ToLower(strings.TrimSpace(in.Email))
		valid := kind == "team" && (in.Role == "member" || in.Role == "admin") || kind == "project" && projectRole(in.Role)
		if !valid || len(in.Email) > 320 || len(in.Message) > 2000 {
			problem(w, 400, "邀请参数无效")
			return
		}
		if !owner && (in.Role == "admin" || in.Role == "maintainer") {
			problem(w, 403, "不能邀请同级管理员")
			return
		}
		token := randomID()
		inv := randomID()
		if !a.execOK(w, r, `INSERT INTO product_invitations(id,token_hash,resource_type,resource_id,email_normalized,role,invited_by,message,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '7 days')`, inv, digest(token), kind, id, in.Email, in.Role, u.ID, in.Message) {
			return
		}
		respond(w, 201, map[string]string{"id": inv, "token": token, "url": a.Public + "/panel?invite=" + token})
		return
	}
	problem(w, 405, "method not allowed")
}
func (a *App) invitationAction(w http.ResponseWriter, r *http.Request, u User) {
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/invitations/"), "/")
	if len(parts) == 2 && parts[1] == "accept" && r.Method == "POST" {
		tx, err := a.DB.BeginTx(r.Context(), nil)
		if err != nil {
			problem(w, 503, "接受失败")
			return
		}
		defer tx.Rollback()
		var id, kind, resource, email, role, status string
		var expires time.Time
		err = tx.QueryRowContext(r.Context(), `SELECT id,resource_type,resource_id,email_normalized,role,status,expires_at FROM product_invitations WHERE token_hash=$1 FOR UPDATE`, digest(parts[0])).Scan(&id, &kind, &resource, &email, &role, &status, &expires)
		if err != nil || status != "pending" || !expires.After(time.Now()) {
			problem(w, 410, "邀请已失效或已使用")
			return
		}
		if email != "" && email != strings.ToLower(strings.TrimSpace(u.Email)) {
			problem(w, 403, "请使用受邀邮箱登录")
			return
		}
		if kind == "team" {
			_, err = tx.ExecContext(r.Context(), `INSERT INTO product_team_members(team_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(team_id,user_id) DO NOTHING`, resource, u.ID, role)
		} else {
			var archived bool
			if tx.QueryRowContext(r.Context(), `SELECT archived FROM product_projects WHERE id=$1 FOR UPDATE`, resource).Scan(&archived) != nil || archived {
				problem(w, 410, "项目已不可用")
				return
			}
			_, err = tx.ExecContext(r.Context(), `INSERT INTO product_project_members(project_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(project_id,user_id) DO NOTHING`, resource, u.ID, role)
		}
		if err != nil {
			problem(w, 409, "邀请资源已变化")
			return
		}
		_, err = tx.ExecContext(r.Context(), `UPDATE product_invitations SET status='accepted',accepted_by=$1,accepted_at=now() WHERE id=$2`, u.ID, id)
		if err != nil || tx.Commit() != nil {
			problem(w, 503, "接受失败")
			return
		}
		a.changed(resource, "presence", a.collabHub().Peers(resource))
		respond(w, 200, map[string]string{"resourceType": kind, "resourceId": resource})
		return
	}
	if len(parts) > 2 || len(parts) == 2 && parts[1] != "resend" || r.Method != "DELETE" && r.Method != "POST" {
		problem(w, 405, "method not allowed")
		return
	}
	if (r.Method == "POST" && len(parts) != 2) || (r.Method == "DELETE" && len(parts) != 1) {
		problem(w, 405, "method not allowed")
		return
	}
	var kind, resource, role string
	if a.DB.QueryRowContext(r.Context(), `SELECT resource_type,resource_id,role FROM product_invitations WHERE id=$1`, parts[0]).Scan(&kind, &resource, &role) != nil {
		problem(w, 404, "邀请不存在")
		return
	}
	allowed := false
	if kind == "team" {
		tr, e := a.teamRole(r.Context(), u, resource)
		allowed = e == nil && (tr == "owner" || tr == "admin" && role == "member")
	} else {
		p, e := a.project(r.Context(), resource, "")
		if e == nil && a.enrich(r.Context(), u, &p) == nil {
			allowed = p.CanInvite && (p.CanManage || role != "maintainer")
		}
	}
	if !allowed {
		problem(w, 403, "没有邀请管理权限")
		return
	}
	if r.Method == "DELETE" {
		if a.execOK(w, r, `UPDATE product_invitations SET status='revoked' WHERE id=$1 AND status IN ('pending','expired')`, parts[0]) {
			ok(w)
		}
		return
	}
	token := randomID()
	if a.execOK(w, r, `UPDATE product_invitations SET token_hash=$1,status='pending',expires_at=now()+interval '7 days' WHERE id=$2 AND status IN ('pending','expired')`, digest(token), parts[0]) {
		respond(w, 200, map[string]string{"token": token, "url": a.Public + "/panel?invite=" + token})
	}
}
