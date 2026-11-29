package product

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"
	"unicode/utf16"
)

// Go enforces the storage boundary independently of browser validators. Browser code
// owns detailed graph compilation; invalid references and unbounded figures cannot persist.
func validFigurePayload(raw json.RawMessage) bool {
	if len(raw) > 8<<20 {
		return false
	}
	var data map[string]any
	if json.Unmarshal(raw, &data) != nil || data == nil {
		return false
	}
	figure, ok := data["figure"].(map[string]any)
	if !ok {
		return len(data) == 0
	}
	if len(fmt.Sprint(figure["title"])) > 300 {
		return false
	}
	canvas, ok := figure["canvas"].(map[string]any)
	if !ok {
		return false
	}
	for _, key := range []string{"width", "height"} {
		v, ok := canvas[key].(float64)
		if !ok || math.IsNaN(v) || v < 1 || v > 100000 {
			return false
		}
	}
	ids := map[string]bool{}
	containers := map[string]bool{}
	objects := []map[string]any{}
	for _, kind := range []string{"containers", "nodes", "edges"} {
		rows, ok := figure[kind].([]any)
		if !ok || len(rows) > 2000 {
			return false
		}
		for _, raw := range rows {
			row, ok := raw.(map[string]any)
			if !ok {
				return false
			}
			id, ok := row["id"].(string)
			if !ok || len(id) == 0 || len(id) > 100 || ids[id] {
				return false
			}
			// Optional diagram fields retain compatibility with older payloads.
			if kind != "edges" {
				if !optionalFigureNumber(row, "rotation", -360, 360) {
					return false
				}
				for _, key := range []string{"locked", "visible"} {
					if v, exists := row[key]; exists {
						if _, ok := v.(bool); !ok {
							return false
						}
					}
				}
				if visual, exists := row["visual"]; exists {
					v, ok := visual.(map[string]any)
					if !ok {
						return false
					}
					if shadow, exists := v["shadow"]; exists {
						if _, ok := shadow.(bool); !ok {
							return false
						}
					}
				}
			} else {
				if !optionalFigureNumber(row, "labelPosition", .1, .9) {
					return false
				}
				if label, exists := row["label"]; exists {
					text, ok := label.(string)
					if !ok || len(utf16.Encode([]rune(text))) > 120 {
						return false
					}
				}
				if routing, exists := row["routing"]; exists {
					switch routing {
					case "orthogonal", "straight", "curved", "manual":
					default:
						return false
					}
				}
			}
			ids[id] = true
			if kind == "containers" {
				containers[id] = true
			}
			objects = append(objects, row)
		}
	}
	for _, row := range objects {
		if parent, ok := row["parentId"].(string); ok && !containers[parent] {
			return false
		}
		if source, ok := row["source"].(string); ok {
			target, ok := row["target"].(string)
			if !ok || !ids[source] || !ids[target] {
				return false
			}
		}
	}
	parents := map[string]string{}
	for _, row := range objects {
		if parent, ok := row["parentId"].(string); ok {
			parents[row["id"].(string)] = parent
		}
	}
	for id := range parents {
		seen := map[string]bool{}
		for current := id; current != ""; current = parents[current] {
			if seen[current] {
				return false
			}
			seen[current] = true
		}
	}
	return true
}
func optionalFigureNumber(row map[string]any, key string, min, max float64) bool {
	value, exists := row[key]
	if !exists {
		return true
	}
	number, ok := value.(float64)
	return ok && !math.IsNaN(number) && !math.IsInf(number, 0) && number >= min && number <= max
}

func (a *App) records(w http.ResponseWriter, r *http.Request, u User, p Project, path string) {
	parts := strings.Split(strings.TrimPrefix(path, "/"), "/")
	if len(parts) > 2 || parts[0] == "" {
		problem(w, 404, "记录类型不存在")
		return
	}
	kind := parts[0]
	if kind != "library" && kind != "history" && kind != "feedback" {
		problem(w, 400, "记录类型无效")
		return
	}
	if len(parts) == 1 && r.Method == "GET" {
		rows, err := a.DB.QueryContext(r.Context(), "SELECT id,revision,data,updated_at FROM product_records WHERE project_id=$1 AND kind=$2 ORDER BY updated_at DESC LIMIT 1000", p.ID, kind)
		if err != nil {
			problem(w, 503, "读取失败")
			return
		}
		defer rows.Close()
		items := []map[string]any{}
		for rows.Next() {
			var id string
			var revision int
			var data json.RawMessage
			var at time.Time
			if rows.Scan(&id, &revision, &data, &at) != nil {
				problem(w, 503, "读取失败")
				return
			}
			items = append(items, map[string]any{"id": id, "revision": revision, "data": data, "updatedAt": at})
		}
		respond(w, 200, items)
		return
	}
	if len(parts) != 2 || len(parts[1]) > 100 || strings.ContainsAny(parts[1], ".%\\") {
		problem(w, 400, "记录标识无效")
		return
	}
	id := parts[1]
	if r.Method == "PUT" {
		var in struct {
			Revision int             `json:"revision"`
			Data     json.RawMessage `json:"data"`
		}
		if !body(w, r, &in) {
			return
		}
		if len(in.Data) > 8<<20 || !json.Valid(in.Data) || in.Revision < 0 {
			problem(w, 400, "记录无效")
			return
		}
		var next int
		err := a.DB.QueryRowContext(r.Context(), `INSERT INTO product_records(project_id,kind,id,revision,data) SELECT $1,$2,$3,1,$4 WHERE $5=0 AND (SELECT count(*) FROM product_records WHERE project_id=$1 AND kind=$2)<1000 ON CONFLICT(project_id,kind,id) DO UPDATE SET data=excluded.data,revision=product_records.revision+1,updated_at=now() WHERE product_records.revision=$5 RETURNING revision`, p.ID, kind, id, in.Data, in.Revision).Scan(&next)
		// UPDATE must also work when the row exists and expected revision is nonzero.
		if in.Revision > 0 {
			err = a.DB.QueryRowContext(r.Context(), "UPDATE product_records SET data=$1,revision=revision+1,updated_at=now() WHERE project_id=$2 AND kind=$3 AND id=$4 AND revision=$5 RETURNING revision", in.Data, p.ID, kind, id, in.Revision).Scan(&next)
		}
		if err != nil {
			problem(w, 409, "记录已变化或达到容量限制，请刷新后重试")
			return
		}
		respond(w, 200, map[string]any{"id": id, "revision": next, "data": in.Data})
		return
	}
	problem(w, 405, "method not allowed")
}
