package product

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

type workspaceMetric struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Value int    `json:"value"`
}

type workspaceItem struct {
	ID          string    `json:"id"`
	Kind        string    `json:"kind"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Path        string    `json:"path"`
	OccurredAt  time.Time `json:"occurredAt"`
}

type workspaceSummary struct {
	SchemaVersion string            `json:"schemaVersion"`
	AppID         string            `json:"appId"`
	AccountState  string            `json:"accountState"`
	Metrics       []workspaceMetric `json:"metrics"`
	Items         []workspaceItem   `json:"items"`
}

func (a *App) workspaceActivity(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		problem(w, 405, "method not allowed")
		return
	}
	if a.CAS == nil {
		problem(w, 503, "FastCAS 未配置")
		return
	}
	authorization := strings.Fields(r.Header.Get("Authorization"))
	if len(authorization) != 2 || !strings.EqualFold(authorization[0], "Bearer") {
		problem(w, 401, "需要 FastCAS 服务令牌")
		return
	}
	token := authorization[1]
	clientID := env("FASTFIGURE_FASTRESEARCH_CLIENT_ID", "fastresearch")
	// SDK v0.1.3 has no ClientID accessor; this is the ID supplied to fastcas.New.
	claims, err := a.CAS.VerifyAccessToken(r.Context(), token, a.ClientID, "workspace:read")
	if err != nil || claims == nil || !claims.Service || claims.ClientID != clientID || claims.Subject != clientID {
		problem(w, 401, "个人摘要服务凭证无效")
		return
	}
	live, err := a.CAS.IntrospectToken(r.Context(), token)
	if err != nil || live == nil || !live.Active || live.Subject != claims.Subject || live.ClientID != claims.ClientID || !slices.Contains(live.Audience, a.ClientID) || !slices.Contains(strings.Fields(live.Scope), "workspace:read") {
		problem(w, 401, "个人摘要服务凭证已失效")
		return
	}
	var in struct {
		Subject string `json:"subject"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&in) != nil || decoder.Decode(&struct{}{}) != io.EOF || strings.TrimSpace(in.Subject) == "" || len(in.Subject) > 256 {
		problem(w, 400, "需要有效的 CAS 身份")
		return
	}
	result := workspaceSummary{
		SchemaVersion: "fastresearch.workspace.v1", AppID: "fast-figure", AccountState: "missing",
		Metrics: []workspaceMetric{}, Items: []workspaceItem{},
	}
	var u User
	err = a.DB.QueryRowContext(r.Context(), `SELECT id,role,enabled FROM product_users WHERE issuer=$1 AND subject=$2`, a.Issuer, in.Subject).Scan(&u.ID, &u.Role, &u.Enabled)
	if errors.Is(err, sql.ErrNoRows) {
		respond(w, 200, result)
		return
	}
	if err != nil {
		problem(w, 503, "无法读取账户")
		return
	}
	if !u.Enabled {
		result.AccountState = "inactive"
		respond(w, 200, result)
		return
	}
	// Match the personal project list's membership rules, including for site admins.
	// Unique membership joins avoid counting a project twice. Read only metadata,
	// and count every accessible project rather than limiting metrics to six items.
	rows, err := a.DB.QueryContext(r.Context(), `
		SELECT p.id,p.name,p.updated_at,p.owner_id,COALESCE(p.team_id,''),COALESCE(t.name,''),p.visibility,
		       COALESCE(pm.role,''),COALESCE(tm.role,''),
		       (p.team_id IS NOT NULL OR p.owner_id<>$1 OR EXISTS(
		           SELECT 1 FROM product_project_members m WHERE m.project_id=p.id AND m.user_id<>p.owner_id)),
		       (SELECT count(*) FROM product_checkpoints c WHERE c.project_id=p.id)
		FROM product_projects p
		LEFT JOIN product_teams t ON t.id=p.team_id
		LEFT JOIN product_project_members pm ON pm.project_id=p.id AND pm.user_id=$1
		LEFT JOIN product_team_members tm ON tm.team_id=p.team_id AND tm.user_id=$1
		WHERE NOT p.archived AND (p.owner_id=$1 OR pm.user_id IS NOT NULL
		    OR tm.role IN ('owner','admin') OR (tm.role='member' AND p.visibility='team'))
		ORDER BY p.updated_at DESC,p.id`, u.ID)
	if err != nil {
		problem(w, 503, "无法读取项目")
		return
	}
	defer rows.Close()
	result.AccountState = "active"
	result.Metrics = []workspaceMetric{{ID: "figures", Label: "科研图件"}, {ID: "shared", Label: "团队与协作"}, {ID: "checkpoints", Label: "云端快照"}}
	for rows.Next() {
		var p Project
		var explicit, team string
		var shared bool
		var checkpoints int
		if rows.Scan(&p.ID, &p.Name, &p.UpdatedAt, &p.OwnerID, &p.TeamID, &p.TeamName, &p.Visibility, &explicit, &team, &shared, &checkpoints) != nil {
			problem(w, 503, "读取失败")
			return
		}
		result.Metrics[0].Value++
		if shared {
			result.Metrics[1].Value++
		}
		result.Metrics[2].Value += checkpoints
		if len(result.Items) < 6 {
			label := p.TeamName
			if label == "" {
				label = "个人项目"
			}
			role := effectiveRole(u, p, explicit, team)
			roleLabel := map[string]string{"owner": "所有者", "maintainer": "维护者", "editor": "编辑者", "commenter": "评论者", "viewer": "查看者"}[role]
			result.Items = append(result.Items, workspaceItem{
				ID: p.ID, Kind: "figure", Title: p.Name, Description: label + " · " + roleLabel,
				Path: "/workspace?project=" + url.QueryEscape(p.ID), OccurredAt: p.UpdatedAt,
			})
		}
	}
	if rows.Err() != nil {
		problem(w, 503, "读取失败")
		return
	}
	respond(w, 200, result)
}
