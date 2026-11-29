package product

import (
	"context"
	"database/sql"
	"errors"
)

type ProjectAccess struct {
	HasAccess        bool   `json:"hasAccess"`
	ProjectID        string `json:"projectId"`
	ProjectName      string `json:"projectName"`
	MyRole           string `json:"myRole"`
	CanRequestAccess bool   `json:"canRequestAccess"`
	CanRead          bool   `json:"canRead"`
	CanWrite         bool   `json:"canWrite"`
	CanComment       bool   `json:"canComment"`
	CanInvite        bool   `json:"canInvite"`
	CanManage        bool   `json:"canManage"`
	CanUseHarness    bool   `json:"canUseHarness"`
}

func effectiveRole(u User, p Project, explicit, team string) string {
	if u.Role == "admin" || p.OwnerID == u.ID {
		return "owner"
	}
	if explicit != "" {
		return explicit
	}
	if p.TeamID != "" {
		if team == "owner" || team == "admin" {
			return "maintainer"
		}
		if team == "member" && p.Visibility == "team" {
			return "viewer"
		}
	}
	return ""
}
func capabilities(role string) ProjectAccess {
	a := ProjectAccess{MyRole: role}
	switch role {
	case "owner":
		a.CanManage = true
		fallthrough
	case "maintainer":
		a.CanInvite = true
		fallthrough
	case "editor":
		a.CanWrite = true
		a.CanUseHarness = true
		fallthrough
	case "commenter":
		a.CanComment = true
		fallthrough
	case "viewer":
		a.CanRead = true
		a.HasAccess = true
	}
	return a
}
func (a *App) access(ctx context.Context, u User, p Project) (ProjectAccess, error) {
	var explicit, team string
	err := a.DB.QueryRowContext(ctx, `SELECT COALESCE((SELECT role FROM product_project_members WHERE project_id=$1 AND user_id=$2),''),COALESCE((SELECT role FROM product_team_members WHERE team_id=$3 AND user_id=$2),'')`, p.ID, u.ID, p.TeamID).Scan(&explicit, &team)
	ac := capabilities(effectiveRole(u, p, explicit, team))
	ac.ProjectID = p.ID
	ac.ProjectName = p.Name
	ac.CanRequestAccess = !ac.HasAccess && !p.Archived
	if p.Archived {
		ac.CanWrite = false
		ac.CanComment = false
		ac.CanUseHarness = false
	}
	return ac, err
}
func (a *App) teamRole(ctx context.Context, u User, id string) (string, error) {
	var role string
	err := a.DB.QueryRowContext(ctx, `SELECT COALESCE(m.role,'') FROM product_teams t LEFT JOIN product_team_members m ON m.team_id=t.id AND m.user_id=$2 WHERE t.id=$1`, id, u.ID).Scan(&role)
	if err == nil && u.Role == "admin" {
		role = "owner"
	}
	return role, err
}
func (a *App) enrich(ctx context.Context, u User, p *Project) error {
	ac, err := a.access(ctx, u, *p)
	p.ProjectAccess = ac
	return err
}
func (a *App) project(ctx context.Context, id, _ string) (Project, error) {
	var p Project
	err := a.DB.QueryRowContext(ctx, `SELECT p.id,p.name,p.revision,p.payload,p.updated_at,p.archived,p.owner_id,u.name,COALESCE(p.team_id,''),COALESCE(t.name,''),p.visibility,(SELECT count(*) FROM (SELECT p.owner_id AS user_id UNION SELECT m.user_id FROM product_project_members m WHERE m.project_id=p.id UNION SELECT tm.user_id FROM product_team_members tm WHERE tm.team_id=p.team_id AND (tm.role IN ('owner','admin') OR p.visibility='team')) members) FROM product_projects p JOIN product_users u ON u.id=p.owner_id LEFT JOIN product_teams t ON t.id=p.team_id WHERE p.id=$1`, id).Scan(&p.ID, &p.Name, &p.Revision, &p.Payload, &p.UpdatedAt, &p.Archived, &p.OwnerID, &p.OwnerName, &p.TeamID, &p.TeamName, &p.Visibility, &p.MemberCount)
	return p, err
}
func missing(err error) bool { return errors.Is(err, sql.ErrNoRows) }
func projectRole(role string) bool {
	return role == "maintainer" || role == "editor" || role == "commenter" || role == "viewer"
}
