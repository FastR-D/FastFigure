package product

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
)

func (a *App) checkpoints(w http.ResponseWriter, r *http.Request, u User, p Project, parts []string) {
	if len(parts) == 1 && r.Method == "GET" {
		a.jsonList(w, r, `SELECT id,label,note,source,summary,created_by AS "createdBy",created_at AS "createdAt" FROM product_checkpoints WHERE project_id=$1 ORDER BY created_at DESC LIMIT 500`, p.ID)
		return
	}
	if !p.CanWrite {
		problem(w, 403, "没有历史修改权限")
		return
	}
	if len(parts) == 1 && r.Method == "POST" {
		var in struct {
			Label    string          `json:"label"`
			Note     string          `json:"note"`
			Snapshot json.RawMessage `json:"snapshot"`
		}
		if !body(w, r, &in) {
			return
		}
		if strings.TrimSpace(in.Label) == "" || len(in.Label) > 200 || len(in.Note) > 2000 {
			problem(w, 400, "快照名称无效")
			return
		}
		if len(in.Snapshot) == 0 {
			in.Snapshot = p.Payload
		}
		if !validFigurePayload(in.Snapshot) {
			problem(w, 400, "快照内容无效")
			return
		}
		id := randomID()
		if a.execOK(w, r, `INSERT INTO product_checkpoints(id,project_id,label,note,created_by,source,snapshot,summary) VALUES($1,$2,$3,$4,$5,'manual',$6,$7)`, id, p.ID, in.Label, in.Note, u.ID, in.Snapshot, json.RawMessage(`{"revision":`+strconv.Itoa(p.Revision)+`}`)) {
			a.track(u, "collaboration", "checkpoints_created", 1, p.ID)
			a.changed(p.ID, "checkpoint.updated", map[string]string{"id": id})
			respond(w, 201, map[string]string{"id": id})
		}
		return
	}
	if len(parts) == 3 && parts[2] == "restore" && r.Method == "POST" {
		var in struct {
			Revision int `json:"revision"`
		}
		if !body(w, r, &in) {
			return
		}
		tx, err := a.DB.BeginTx(r.Context(), nil)
		if err != nil {
			problem(w, 503, "恢复失败")
			return
		}
		defer tx.Rollback()
		var before, snapshot json.RawMessage
		var revision int
		err = tx.QueryRowContext(r.Context(), `SELECT payload,revision FROM product_projects WHERE id=$1 AND NOT archived FOR UPDATE`, p.ID).Scan(&before, &revision)
		if err != nil {
			problem(w, 404, "项目不存在")
			return
		}
		if in.Revision != revision {
			problem(w, 409, "云端已变化，请刷新后恢复")
			return
		}
		if tx.QueryRowContext(r.Context(), `SELECT snapshot FROM product_checkpoints WHERE id=$1 AND project_id=$2`, parts[1], p.ID).Scan(&snapshot) != nil {
			problem(w, 404, "快照不存在")
			return
		}
		if !validFigurePayload(snapshot) {
			problem(w, 400, "快照不可恢复")
			return
		}
		_, err = tx.ExecContext(r.Context(), `INSERT INTO product_checkpoints(id,project_id,label,created_by,source,snapshot) VALUES($1,$2,'恢复前自动保护',$3,'pre_restore',$4)`, randomID(), p.ID, u.ID, before)
		if err == nil {
			_, err = tx.ExecContext(r.Context(), `UPDATE product_projects SET payload=$1,revision=revision+1,updated_at=now() WHERE id=$2`, snapshot, p.ID)
		}
		if err != nil || tx.Commit() != nil {
			problem(w, 503, "恢复失败")
			return
		}
		a.changed(p.ID, "checkpoint.updated", map[string]string{"id": parts[1]})
		a.changed(p.ID, "project.updated", map[string]any{"revision": revision + 1, "userId": u.ID})
		ok(w)
		return
	}
	problem(w, 405, "method not allowed")
}
