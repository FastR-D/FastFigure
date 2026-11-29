package product

import (
	"encoding/json"
	"net/http"
	"strings"
)

// jsonList keeps SQL aliases as the public camelCase contract and reports scan errors.
func (a *App) jsonList(w http.ResponseWriter, r *http.Request, query string, args ...any) {
	rows, err := a.DB.QueryContext(r.Context(), "SELECT row_to_json(item) FROM ("+query+") item", args...)
	if err != nil {
		problem(w, 503, "读取失败")
		return
	}
	defer rows.Close()
	items := []json.RawMessage{}
	for rows.Next() {
		var item json.RawMessage
		if rows.Scan(&item) != nil {
			problem(w, 503, "读取失败")
			return
		}
		items = append(items, item)
	}
	if rows.Err() != nil {
		problem(w, 503, "读取失败")
		return
	}
	respond(w, 200, items)
}
func (a *App) execOK(w http.ResponseWriter, r *http.Request, query string, args ...any) bool {
	res, err := a.DB.ExecContext(r.Context(), query, args...)
	if err != nil {
		problem(w, 409, "操作失败，请刷新后重试")
		return false
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		problem(w, 404, "记录不存在或已变化")
		return false
	}
	return true
}
func ok(w http.ResponseWriter) { respond(w, 200, map[string]bool{"ok": true}) }
func (a *App) teams(w http.ResponseWriter, r *http.Request, u User) {
	path := strings.TrimPrefix(r.URL.Path, "/api/teams")
	parts := strings.Split(strings.Trim(path, "/"), "/")
	if path == "" {
		if r.Method == "GET" {
			a.jsonList(w, r, `SELECT t.id,t.name,t.slug,t.created_by AS "createdBy",t.created_at AS "createdAt",CASE WHEN $2 THEN 'owner' ELSE COALESCE(m.role,'') END AS "myRole",(SELECT count(*) FROM product_team_members WHERE team_id=t.id) AS "memberCount",(SELECT count(*) FROM product_projects WHERE team_id=t.id) AS "projectCount" FROM product_teams t LEFT JOIN product_team_members m ON m.team_id=t.id AND m.user_id=$1 WHERE m.user_id IS NOT NULL OR $2 ORDER BY t.created_at DESC`, u.ID, u.Role == "admin")
			return
		}
		if r.Method == "POST" {
			var in struct {
				Name string `json:"name"`
				Slug string `json:"slug"`
			}
			if !body(w, r, &in) {
				return
			}
			in.Name = strings.TrimSpace(in.Name)
			if in.Name == "" || len(in.Name) > 200 || len(in.Slug) > 100 {
				problem(w, 400, "团队名称无效")
				return
			}
			id := randomID()
			if in.Slug == "" {
				in.Slug = id
			}
			tx, err := a.DB.BeginTx(r.Context(), nil)
			if err != nil {
				problem(w, 503, "创建失败")
				return
			}
			defer tx.Rollback()
			if _, err = tx.ExecContext(r.Context(), `INSERT INTO product_teams(id,name,slug,created_by) VALUES($1,$2,$3,$4)`, id, in.Name, in.Slug, u.ID); err == nil {
				_, err = tx.ExecContext(r.Context(), `INSERT INTO product_team_members(team_id,user_id,role) VALUES($1,$2,'owner')`, id, u.ID)
			}
			if err != nil || tx.Commit() != nil {
				problem(w, 409, "团队创建失败，标识可能已使用")
				return
			}
			respond(w, 201, map[string]string{"id": id, "name": in.Name, "slug": in.Slug, "myRole": "owner"})
			return
		}
		problem(w, 405, "method not allowed")
		return
	}
	id := parts[0]
	role, err := a.teamRole(r.Context(), u, id)
	if err != nil || role == "" {
		problem(w, 404, "团队不存在")
		return
	}
	manager := role == "owner" || role == "admin"
	if len(parts) == 2 && parts[1] == "members" && r.Method == "GET" {
		a.jsonList(w, r, `SELECT m.user_id AS "userId",u.name,u.email,m.role,m.created_at AS "createdAt" FROM product_team_members m JOIN product_users u ON u.id=m.user_id WHERE team_id=$1 ORDER BY m.created_at`, id)
		return
	}
	if !manager {
		problem(w, 403, "需要团队管理权限")
		return
	}
	if len(parts) == 2 && parts[1] == "invitations" {
		a.invitations(w, r, u, "team", id, role == "owner")
		return
	}
	if len(parts) == 1 {
		if r.Method == "PATCH" {
			var in struct {
				Name string `json:"name"`
			}
			if !body(w, r, &in) {
				return
			}
			if strings.TrimSpace(in.Name) == "" || len(in.Name) > 200 {
				problem(w, 400, "名称无效")
				return
			}
			if a.execOK(w, r, `UPDATE product_teams SET name=$1,updated_at=now() WHERE id=$2`, in.Name, id) {
				ok(w)
			}
			return
		}
		if r.Method == "DELETE" {
			if role != "owner" {
				problem(w, 403, "仅团队所有者可删除")
				return
			}
			tx, e := a.DB.BeginTx(r.Context(), nil)
			if e != nil {
				problem(w, 503, "删除失败")
				return
			}
			defer tx.Rollback()
			for _, q := range []string{`DELETE FROM product_invitations WHERE resource_type='team' AND resource_id=$1`, `UPDATE product_projects SET team_id=NULL,visibility='private',revision=revision+1,updated_at=now() WHERE team_id=$1`, `DELETE FROM product_teams WHERE id=$1`} {
				if _, e = tx.ExecContext(r.Context(), q, id); e != nil {
					problem(w, 503, "删除失败")
					return
				}
			}
			if tx.Commit() != nil {
				problem(w, 503, "删除失败")
				return
			}
			ok(w)
			return
		}
	}
	if len(parts) == 3 && parts[1] == "members" && (r.Method == "PATCH" || r.Method == "DELETE") {
		var in struct {
			Role string `json:"role"`
		}
		if r.Method == "PATCH" {
			if !body(w, r, &in) {
				return
			}
			if in.Role != "owner" && in.Role != "admin" && in.Role != "member" {
				problem(w, 400, "角色无效")
				return
			}
			if role != "owner" && in.Role != "member" {
				problem(w, 403, "仅所有者可任命管理员")
				return
			}
		}
		// Lock the team so concurrent owner demotions cannot remove the last owner.
		tx, err := a.DB.BeginTx(r.Context(), nil)
		if err != nil {
			problem(w, 503, "成员更新失败")
			return
		}
		defer tx.Rollback()
		var locked string
		if tx.QueryRowContext(r.Context(), `SELECT id FROM product_teams WHERE id=$1 FOR UPDATE`, id).Scan(&locked) != nil {
			problem(w, 404, "团队不存在")
			return
		}
		var actor, target string
		if u.Role == "admin" {
			actor = "owner"
		} else {
			_ = tx.QueryRowContext(r.Context(), `SELECT role FROM product_team_members WHERE team_id=$1 AND user_id=$2`, id, u.ID).Scan(&actor)
		}
		if tx.QueryRowContext(r.Context(), `SELECT role FROM product_team_members WHERE team_id=$1 AND user_id=$2`, id, parts[2]).Scan(&target) != nil {
			problem(w, 404, "成员不存在")
			return
		}
		if actor != "owner" && (actor != "admin" || target != "member" || (r.Method == "PATCH" && in.Role != "member")) {
			problem(w, 403, "不能修改该成员角色")
			return
		}
		if target == "owner" && (r.Method == "DELETE" || in.Role != "owner") {
			var owners int
			if tx.QueryRowContext(r.Context(), `SELECT count(*) FROM product_team_members WHERE team_id=$1 AND role='owner'`, id).Scan(&owners) != nil {
				problem(w, 503, "成员更新失败")
				return
			}
			if owners <= 1 {
				problem(w, 409, "团队必须保留至少一位所有者")
				return
			}
		}
		if r.Method == "PATCH" {
			_, err = tx.ExecContext(r.Context(), `UPDATE product_team_members SET role=$3 WHERE team_id=$1 AND user_id=$2`, id, parts[2], in.Role)
		} else {
			_, err = tx.ExecContext(r.Context(), `DELETE FROM product_team_members WHERE team_id=$1 AND user_id=$2`, id, parts[2])
		}
		if err != nil || tx.Commit() != nil {
			problem(w, 503, "成员更新失败")
			return
		}
		ok(w)
		return
	}
	problem(w, 405, "method not allowed")
}
