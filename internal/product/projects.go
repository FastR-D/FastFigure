package product

import (
	"encoding/json"
	"net/http"
	"strings"
)

func (a *App) collabHub() *CollabHub            { a.hubOnce.Do(func() { a.hub = NewCollabHub() }); return a.hub }
func (a *App) changed(p, name string, data any) { a.collabHub().Publish(p, name, data) }
func (a *App) projects(w http.ResponseWriter, r *http.Request, u User) {
	if r.Method == "GET" {
		scope := r.URL.Query().Get("scope")
		if scope == "" {
			scope = "all"
		}
		if !strings.Contains("|all|personal|team|shared|archived|site|", "|"+scope+"|") {
			problem(w, 400, "项目范围无效")
			return
		}
		if scope == "site" && u.Role != "admin" {
			problem(w, 403, "需要管理员权限")
			return
		}
		// Filter by membership in SQL before the limit; do not leak inaccessible project payloads.
		rows, err := a.DB.QueryContext(r.Context(), `SELECT p.id FROM product_projects p WHERE ($2 OR p.owner_id=$1 OR EXISTS(SELECT 1 FROM product_project_members m WHERE m.project_id=p.id AND m.user_id=$1) OR EXISTS(SELECT 1 FROM product_team_members m WHERE m.team_id=p.team_id AND m.user_id=$1 AND (m.role IN ('owner','admin') OR p.visibility='team'))) AND ($3<>'personal' OR (p.owner_id=$1 AND p.team_id IS NULL)) AND ($3<>'team' OR p.team_id IS NOT NULL) AND ($3<>'shared' OR (p.owner_id<>$1 AND EXISTS(SELECT 1 FROM product_project_members m WHERE m.project_id=p.id AND m.user_id=$1))) AND ($3<>'archived' OR p.archived) ORDER BY p.updated_at DESC LIMIT 500`, u.ID, u.Role == "admin" && scope == "site", scope)
		if err != nil {
			problem(w, 503, "无法读取项目")
			return
		}
		ids := []string{}
		for rows.Next() {
			var id string
			if rows.Scan(&id) != nil {
				rows.Close()
				problem(w, 503, "读取失败")
				return
			}
			ids = append(ids, id)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			problem(w, 503, "读取失败")
			return
		}
		items := []Project{}
		for _, id := range ids {
			p, e := a.project(r.Context(), id, "")
			if e != nil || a.enrich(r.Context(), u, &p) != nil {
				problem(w, 503, "读取失败")
				return
			}
			p.Payload = nil
			items = append(items, p)
		}
		respond(w, 200, items)
		return
	}
	if r.Method == "POST" {
		var in struct {
			Name       string `json:"name"`
			TeamID     string `json:"teamId"`
			Visibility string `json:"visibility"`
		}
		if !body(w, r, &in) {
			return
		}
		in.Name = strings.TrimSpace(in.Name)
		if in.Visibility == "" {
			in.Visibility = "private"
		}
		if in.Name == "" || len(in.Name) > 200 || in.Visibility != "private" && in.Visibility != "team" {
			problem(w, 400, "项目参数无效")
			return
		}
		if in.TeamID != "" {
			role, err := a.teamRole(r.Context(), u, in.TeamID)
			if err != nil || role != "owner" && role != "admin" {
				problem(w, 403, "需要团队管理权限")
				return
			}
		} else {
			in.Visibility = "private"
		}
		id := randomID()
		res, err := a.DB.ExecContext(r.Context(), `INSERT INTO product_projects(id,owner_id,name,team_id,visibility) SELECT $1,$2,$3,NULLIF($4,''),$5 WHERE (SELECT count(*) FROM product_projects WHERE owner_id=$2)<500`, id, u.ID, in.Name, in.TeamID, in.Visibility)
		if err != nil {
			problem(w, 503, "创建失败")
			return
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			problem(w, 409, "项目数量已达上限")
			return
		}
		a.track(u, "portal", "documents_created", 1, id)
		p, err := a.project(r.Context(), id, "")
		if err != nil || a.enrich(r.Context(), u, &p) != nil {
			problem(w, 503, "读取失败")
			return
		}
		respond(w, 201, p)
		return
	}
	problem(w, 405, "method not allowed")
}
func (a *App) projectRoute(w http.ResponseWriter, r *http.Request, u User, p Project) {
	if r.Method == "GET" {
		respond(w, 200, p)
		return
	}
	if r.Method == "DELETE" {
		if !p.CanManage {
			problem(w, 403, "仅所有者可删除项目")
			return
		}
		tx, err := a.DB.BeginTx(r.Context(), nil)
		if err != nil {
			problem(w, 503, "删除失败")
			return
		}
		defer tx.Rollback()
		// Legacy tables have restrictive FKs. New collaboration tables cascade.
		for _, q := range []string{`DELETE FROM product_records WHERE project_id=$1`, `DELETE FROM product_harness_resources WHERE project_id=$1`, `DELETE FROM product_invitations WHERE resource_type='project' AND resource_id=$1`, `DELETE FROM product_projects WHERE id=$1`} {
			if _, err = tx.ExecContext(r.Context(), q, p.ID); err != nil {
				problem(w, 503, "删除失败")
				return
			}
		}
		if tx.Commit() != nil {
			problem(w, 503, "删除失败")
			return
		}
		a.changed(p.ID, "project.updated", map[string]any{"deleted": true})
		respond(w, 200, map[string]bool{"ok": true})
		return
	}
	if r.Method == "PUT" {
		var in struct {
			Name     string          `json:"name"`
			Revision int             `json:"revision"`
			Payload  json.RawMessage `json:"payload"`
			Archived bool            `json:"archived"`
		}
		if !body(w, r, &in) {
			return
		}
		if (!p.CanWrite && !(p.CanManage && p.Archived && !in.Archived)) || (in.Archived != p.Archived && !p.CanManage) {
			problem(w, 403, "没有项目修改权限")
			return
		}
		if strings.TrimSpace(in.Name) == "" || len(in.Name) > 200 || !validFigurePayload(in.Payload) {
			problem(w, 400, "项目内容无效")
			return
		}
		res, err := a.DB.ExecContext(r.Context(), `UPDATE product_projects SET name=$1,payload=$2,archived=$3,revision=revision+1,updated_at=now() WHERE id=$4 AND revision=$5`, in.Name, in.Payload, in.Archived, p.ID, in.Revision)
		if err != nil {
			problem(w, 503, "保存失败")
			return
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			problem(w, 409, "项目已在其他页面更新，请重新载入后保存")
			return
		}
		a.trackFigureSave(u, p, in.Payload)
		next, err := a.project(r.Context(), p.ID, "")
		if err != nil || a.enrich(r.Context(), u, &next) != nil {
			problem(w, 503, "读取失败")
			return
		}
		a.changed(p.ID, "project.updated", map[string]any{"revision": next.Revision, "userId": u.ID})
		respond(w, 200, next)
		return
	}
	problem(w, 405, "method not allowed")
}
