package product

import (
	"encoding/json"
	"net/http"
	"strings"
)

func (a *App) userRecords(w http.ResponseWriter, r *http.Request, u User) {
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/user/records/"), "/")
	kind := parts[0]
	if kind != "components" && kind != "styles" && kind != "preferences" && kind != "reference-clips" {
		problem(w, 400, "记录类型无效")
		return
	}
	if len(parts) == 1 && r.Method == "GET" {
		a.jsonList(w, r, `SELECT id,revision,data,updated_at AS "updatedAt" FROM product_user_records WHERE user_id=$1 AND kind=$2 ORDER BY updated_at DESC`, u.ID, kind)
		return
	}
	if len(parts) != 2 || parts[1] == "" || len(parts[1]) > 100 {
		problem(w, 400, "记录标识无效")
		return
	}
	if r.Method == "DELETE" {
		var in struct {
			Revision int `json:"revision"`
		}
		if !body(w, r, &in) {
			return
		}
		res, err := a.DB.ExecContext(r.Context(), `DELETE FROM product_user_records WHERE user_id=$1 AND kind=$2 AND id=$3 AND revision=$4`, u.ID, kind, parts[1], in.Revision)
		if err != nil {
			problem(w, 503, "删除失败")
			return
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			problem(w, 409, "记录已变化，请刷新")
			return
		}
		ok(w)
		return
	}
	if r.Method == "PUT" {
		var in struct {
			Revision int             `json:"revision"`
			Data     json.RawMessage `json:"data"`
		}
		if !body(w, r, &in) {
			return
		}
		if in.Revision < 0 || len(in.Data) > 4<<20 || !json.Valid(in.Data) {
			problem(w, 400, "记录无效")
			return
		}
		var next int
		var err error
		if in.Revision == 0 {
			err = a.DB.QueryRowContext(r.Context(), `INSERT INTO product_user_records(user_id,kind,id,data) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING revision`, u.ID, kind, parts[1], in.Data).Scan(&next)
		} else {
			err = a.DB.QueryRowContext(r.Context(), `UPDATE product_user_records SET data=$1,revision=revision+1,updated_at=now() WHERE user_id=$2 AND kind=$3 AND id=$4 AND revision=$5 RETURNING revision`, in.Data, u.ID, kind, parts[1], in.Revision).Scan(&next)
		}
		if err != nil {
			problem(w, 409, "记录已变化，请刷新后重试")
			return
		}
		if kind == "components" || kind == "styles" {
			a.track(u, "library", "components_reused", 1, parts[1])
		}
		respond(w, 200, map[string]any{"id": parts[1], "revision": next, "data": in.Data})
		return
	}
	problem(w, 405, "method not allowed")
}
