package product

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

const threadQuery = `SELECT t.id,t.project_id AS "projectId",t.share_id AS "shareId",t.author_id AS "authorId",COALESCE(u.name,t.guest_name,'访客') AS "authorName",t.guest_name AS "guestName",t.target_type AS "targetType",t.target_ref AS "targetRef",t.status,t.created_at AS "createdAt",t.updated_at AS "updatedAt",COALESCE((SELECT jsonb_agg(jsonb_build_object('id',m.id,'authorId',m.author_id,'authorName',COALESCE(mu.name,m.guest_name,'访客'),'body',m.body,'createdAt',m.created_at) ORDER BY m.created_at) FROM product_comment_messages m LEFT JOIN product_users mu ON mu.id=m.author_id WHERE m.thread_id=t.id),'[]'::jsonb) AS messages FROM product_comment_threads t LEFT JOIN product_users u ON u.id=t.author_id WHERE t.project_id=$1`

type commentInput struct {
	Body       string          `json:"body"`
	GuestName  string          `json:"guestName"`
	ThreadID   string          `json:"threadId"`
	TargetType string          `json:"targetType"`
	TargetRef  json.RawMessage `json:"targetRef"`
}

func (a *App) addComment(w http.ResponseWriter, r *http.Request, project string, u User, share, reply string) {
	user := u.ID
	var in commentInput
	if !body(w, r, &in) {
		return
	}
	in.Body = strings.TrimSpace(in.Body)
	in.GuestName = strings.TrimSpace(in.GuestName)
	if in.Body == "" || len(in.Body) > 10000 || len(in.GuestName) > 100 {
		problem(w, 400, "评论须为 1–10000 字节")
		return
	}
	if user == "" && in.GuestName == "" {
		in.GuestName = "访客"
	}
	if reply == "" {
		reply = in.ThreadID
	}
	if in.TargetType == "" {
		in.TargetType = "project"
	}
	if len(in.TargetRef) == 0 {
		in.TargetRef = json.RawMessage(`{}`)
	}
	if in.TargetType != "project" && in.TargetType != "node" && in.TargetType != "container" && in.TargetType != "edge" || len(in.TargetRef) > 2000 || !json.Valid(in.TargetRef) {
		problem(w, 400, "评论锚点无效")
		return
	}
	tx, err := a.DB.BeginTx(r.Context(), nil)
	if err != nil {
		problem(w, 503, "评论失败")
		return
	}
	defer tx.Rollback()
	// Lock and revalidate a public share inside the same transaction as its write.
	if share != "" {
		var active bool
		err = tx.QueryRowContext(r.Context(), `SELECT permission='comment' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now()) FROM product_shares WHERE id=$1 AND project_id=$2 FOR UPDATE`, share, project).Scan(&active)
		if err != nil || !active {
			problem(w, 403, "分享不允许评论")
			return
		}
	}
	id := reply
	if id == "" {
		id = randomID()
		_, err = tx.ExecContext(r.Context(), `INSERT INTO product_comment_threads(id,project_id,share_id,author_id,guest_name,target_type,target_ref) VALUES($1,$2,NULLIF($3,''),NULLIF($4,''),NULLIF($5,''),$6,$7)`, id, project, share, user, in.GuestName, in.TargetType, in.TargetRef)
	} else {
		var exists string
		err = tx.QueryRowContext(r.Context(), `SELECT id FROM product_comment_threads WHERE id=$1 AND project_id=$2 AND ($3='' OR share_id=$3) FOR UPDATE`, id, project, share).Scan(&exists)
	}
	if err != nil {
		problem(w, 404, "讨论不存在")
		return
	}
	_, err = tx.ExecContext(r.Context(), `INSERT INTO product_comment_messages(id,thread_id,author_id,guest_name,body) VALUES($1,$2,NULLIF($3,''),NULLIF($4,''),$5)`, randomID(), id, user, in.GuestName, in.Body)
	if err == nil {
		_, err = tx.ExecContext(r.Context(), `UPDATE product_comment_threads SET updated_at=now() WHERE id=$1`, id)
	}
	if err != nil || tx.Commit() != nil {
		problem(w, 503, "评论失败")
		return
	}
	a.track(u, "collaboration", "comments_count", 1, project)
	a.changed(project, "comment.updated", map[string]string{"threadId": id})
	respond(w, 201, map[string]string{"id": id})
}
func (a *App) comments(w http.ResponseWriter, r *http.Request, u User, p Project, parts []string) {
	if len(parts) == 1 && r.Method == "GET" {
		a.jsonList(w, r, threadQuery+` ORDER BY t.created_at`, p.ID)
		return
	}
	if !p.CanComment {
		problem(w, 403, "没有评论权限")
		return
	}
	if len(parts) == 1 && r.Method == "POST" {
		a.addComment(w, r, p.ID, u, "", "")
		return
	}
	if len(parts) == 3 && parts[2] == "messages" && r.Method == "POST" {
		a.addComment(w, r, p.ID, u, "", parts[1])
		return
	}
	if len(parts) == 2 && r.Method == "PATCH" {
		var in struct {
			Status string `json:"status"`
		}
		if !body(w, r, &in) {
			return
		}
		if in.Status != "open" && in.Status != "resolved" {
			problem(w, 400, "状态无效")
			return
		}
		if a.execOK(w, r, `UPDATE product_comment_threads SET status=$1,resolved_by=CASE WHEN $1='resolved' THEN $2 ELSE NULL END,resolved_at=CASE WHEN $1='resolved' THEN now() ELSE NULL END,updated_at=now() WHERE id=$3 AND project_id=$4`, in.Status, u.ID, parts[1], p.ID) {
			a.changed(p.ID, "comment.updated", map[string]string{"threadId": parts[1]})
			ok(w)
		}
		return
	}
	problem(w, 405, "method not allowed")
}
func (a *App) shares(w http.ResponseWriter, r *http.Request, u User, p Project, parts []string) {
	if !p.CanInvite {
		problem(w, 403, "没有分享管理权限")
		return
	}
	if len(parts) == 1 && r.Method == "GET" {
		a.jsonList(w, r, `SELECT id,permission,label,created_at AS "createdAt",expires_at AS "expiresAt",revoked_at AS "revokedAt" FROM product_shares WHERE project_id=$1 ORDER BY created_at DESC`, p.ID)
		return
	}
	if len(parts) == 1 && r.Method == "POST" {
		var in struct {
			Permission string     `json:"permission"`
			Label      string     `json:"label"`
			ExpiresAt  *time.Time `json:"expiresAt"`
		}
		if !body(w, r, &in) {
			return
		}
		if in.Permission != "read" && in.Permission != "comment" || len(in.Label) > 200 || in.ExpiresAt != nil && !in.ExpiresAt.After(time.Now()) {
			problem(w, 400, "分享参数无效")
			return
		}
		id, token := randomID(), randomID()
		if a.execOK(w, r, `INSERT INTO product_shares(id,project_id,token_hash,permission,label,created_by,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)`, id, p.ID, digest(token), in.Permission, in.Label, u.ID, in.ExpiresAt) {
			a.track(u, "collaboration", "shares_created", 1, p.ID)
			respond(w, 201, map[string]string{"id": id, "token": token, "url": a.Public + "/shared/" + token})
		}
		return
	}
	if len(parts) == 2 && r.Method == "DELETE" {
		if a.execOK(w, r, `UPDATE product_shares SET revoked_at=now() WHERE id=$1 AND project_id=$2 AND revoked_at IS NULL`, parts[1], p.ID) {
			ok(w)
		}
		return
	}
	problem(w, 405, "method not allowed")
}
func (a *App) shared(w http.ResponseWriter, r *http.Request, path string) {
	parts := strings.Split(path, "/")
	if len(parts) > 2 || len(parts[0]) > 100 {
		problem(w, 404, "分享不存在")
		return
	}
	var id, project, permission, label string
	var expires sql.NullTime
	err := a.DB.QueryRowContext(r.Context(), `SELECT s.id,s.project_id,s.permission,s.label,s.expires_at FROM product_shares s JOIN product_projects p ON p.id=s.project_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at>now()) AND NOT p.archived`, digest(parts[0])).Scan(&id, &project, &permission, &label, &expires)
	if err != nil {
		problem(w, 404, "分享已失效")
		return
	}
	if len(parts) == 2 && parts[1] == "comments" && r.Method == "POST" {
		if permission != "comment" {
			problem(w, 403, "分享仅供查看")
			return
		}
		a.addComment(w, r, project, User{}, id, "")
		return
	}
	if len(parts) != 1 || r.Method != "GET" {
		problem(w, 405, "method not allowed")
		return
	}
	p, err := a.project(r.Context(), project, "")
	if err != nil {
		problem(w, 404, "项目不存在")
		return
	}
	rows, err := a.DB.QueryContext(r.Context(), `SELECT row_to_json(item) FROM (`+threadQuery+` AND t.share_id=$2 ORDER BY t.created_at) item`, project, id)
	if err != nil {
		problem(w, 503, "评论读取失败")
		return
	}
	defer rows.Close()
	comments := []json.RawMessage{}
	for rows.Next() {
		var v json.RawMessage
		if rows.Scan(&v) != nil {
			problem(w, 503, "评论读取失败")
			return
		}
		comments = append(comments, v)
	}
	if rows.Err() != nil {
		problem(w, 503, "评论读取失败")
		return
	}
	respond(w, 200, map[string]any{"share": map[string]any{"id": id, "permission": permission, "label": label, "expiresAt": expires.Time}, "project": map[string]any{"id": p.ID, "name": p.Name, "payload": p.Payload, "updatedAt": p.UpdatedAt}, "comments": comments})
}
