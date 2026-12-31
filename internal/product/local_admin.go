package product

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

type localRecord struct {
	ID        string          `json:"id"`
	Revision  int             `json:"revision"`
	Data      json.RawMessage `json:"data"`
	UpdatedAt time.Time       `json:"updatedAt"`
}

type localStore struct {
	mu      sync.Mutex
	dir     string
	admin   User
	seedFig string
}

func isLoopbackHost(host string) bool {
	h := strings.TrimSpace(host)
	if strings.HasPrefix(h, "[") {
		if i := strings.Index(h, "]"); i > 0 {
			h = h[1:i]
		}
	} else if i := strings.LastIndex(h, ":"); i > 0 {
		h = h[:i]
	}
	return h == "127.0.0.1" || h == "localhost" || h == "::1"
}

func newLocalStore(dataDir, seedFig string) (*localStore, error) {
	if strings.TrimSpace(dataDir) == "" {
		dataDir = ".fastfigure-data"
	}
	for _, sub := range []string{"projects", "user_records", "project_records", "checkpoints"} {
		if err := os.MkdirAll(filepath.Join(dataDir, sub), 0o755); err != nil {
			return nil, err
		}
	}
	s := &localStore{
		dir: dataDir,
		admin: User{
			ID:      "local-admin",
			Name:    "Local Admin",
			Email:   "admin@localhost",
			Role:    "admin",
			Enabled: true,
			Subject: "local-admin",
		},
		seedFig: strings.TrimSpace(seedFig),
	}
	if s.seedFig != "" {
		_ = s.seedFigureIfMissing(s.seedFig)
	}
	return s, nil
}

func (s *localStore) seedFigureIfMissing(figPath string) error {
	raw, err := os.ReadFile(figPath)
	if err != nil {
		return err
	}
	var fig map[string]any
	if err := json.Unmarshal(raw, &fig); err != nil {
		return err
	}
	name := strings.TrimSpace(filepath.Base(figPath))
	if t, ok := fig["title"].(string); ok && strings.TrimSpace(t) != "" {
		name = strings.TrimSpace(t)
	}
	if len(name) > 200 {
		name = name[:200]
	}
	var payload json.RawMessage
	if _, hasFig := fig["figure"]; hasFig {
		payload = raw
	} else {
		payload, _ = json.Marshal(map[string]any{"figure": fig})
	}
	if !validFigurePayload(payload) {
		return errors.New("invalid seed figure payload")
	}
	id := "evoworld-fig1"
	pPath := s.projectPath(id)
	if _, err := os.Stat(pPath); err == nil {
		return nil
	}
	now := time.Now().UTC()
	p := Project{
		ProjectAccess: s.ownerAccess(id, name),
		OwnerID:       s.admin.ID,
		OwnerName:     s.admin.Name,
		Visibility:    "private",
		MemberCount:   1,
		ID:            id,
		Name:          name,
		Revision:      1,
		Payload:       payload,
		UpdatedAt:     now,
		Archived:      false,
	}
	return s.writeJSON(pPath, p)
}

func (s *localStore) ownerAccess(id, name string) ProjectAccess {
	a := capabilities("owner")
	a.ProjectID = id
	a.ProjectName = name
	return a
}

func safeSegment(seg string) bool {
	return seg != "" && len(seg) <= 100 && !strings.ContainsAny(seg, `/\..`)
}

func (s *localStore) projectPath(id string) string {
	return filepath.Join(s.dir, "projects", id+".json")
}

func (s *localStore) writeJSON(path string, v any) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func (s *localStore) loadProject(id string) (Project, error) {
	var p Project
	if !safeSegment(id) {
		return p, os.ErrNotExist
	}
	b, err := os.ReadFile(s.projectPath(id))
	if err != nil {
		return p, err
	}
	if err := json.Unmarshal(b, &p); err != nil {
		return p, err
	}
	p.ProjectAccess = s.ownerAccess(p.ID, p.Name)
	p.OwnerID = s.admin.ID
	p.OwnerName = s.admin.Name
	if p.MemberCount < 1 {
		p.MemberCount = 1
	}
	if p.Visibility == "" {
		p.Visibility = "private"
	}
	if len(p.Payload) == 0 {
		p.Payload = json.RawMessage(`{}`)
	}
	return p, nil
}

func (s *localStore) listProjects(scope string) ([]Project, error) {
	entries, err := os.ReadDir(filepath.Join(s.dir, "projects"))
	if err != nil {
		return nil, err
	}
	items := []Project{}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		id := strings.TrimSuffix(e.Name(), ".json")
		p, err := s.loadProject(id)
		if err != nil {
			continue
		}
		if scope == "archived" && !p.Archived {
			continue
		}
		if scope == "team" || scope == "shared" {
			continue
		}
		p.Payload = nil
		items = append(items, p)
	}
	sort.Slice(items, func(i, j int) bool { return items[i].UpdatedAt.After(items[j].UpdatedAt) })
	return items, nil
}

func (a *App) localOriginAllowed(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if origin == "" || origin == a.Public {
		return true
	}
	u, err := url.Parse(origin)
	return err == nil && u.Scheme == "http" && isLoopbackHost(u.Host)
}

func (a *App) serveLocalAdmin(w http.ResponseWriter, r *http.Request) {
	s := a.local
	u := s.admin
	path := r.URL.Path

	if path == "/api/health" && r.Method == "GET" {
		respond(w, 200, map[string]any{"ok": true, "runtime": "go", "storage": "local-file", "localAdmin": true})
		return
	}
	if path == "/api/product" && r.Method == "GET" {
		respond(w, 200, map[string]any{"name": "FastFigure", "hosted": true, "localAdmin": true})
		return
	}
	if !strings.HasPrefix(path, "/api/") {
		if r.Method != "GET" && r.Method != "HEAD" {
			problem(w, 405, "method not allowed")
			return
		}
		a.static(w, r)
		return
	}
	if r.Method != "GET" && r.Method != "HEAD" && !a.localOriginAllowed(r) {
		problem(w, 403, "跨站请求被拒绝")
		return
	}
	if path == "/api/session" && r.Method == "GET" {
		respond(w, 200, u)
		return
	}
	if path == "/api/auth/logout" && r.Method == "POST" {
		respond(w, 200, map[string]bool{"ok": true})
		return
	}
	if path == "/api/telemetry/activity" {
		respond(w, 200, map[string]bool{"ok": true})
		return
	}
	if path == "/api/harness-options" && r.Method == "GET" {
		respond(w, 200, map[string]any{"available": false, "providers": []any{}})
		return
	}
	if path == "/api/admin/users" && r.Method == "GET" {
		respond(w, 200, []User{u})
		return
	}
	if path == "/api/teams" && r.Method == "GET" {
		respond(w, 200, []any{})
		return
	}
	if strings.HasPrefix(path, "/api/user/records/") {
		s.serveRecordBucket(w, r, filepath.Join(s.dir, "user_records"), strings.TrimPrefix(path, "/api/user/records/"))
		return
	}
	if path == "/api/projects" {
		s.serveProjects(w, r)
		return
	}
	if strings.HasPrefix(path, "/api/projects/") {
		a.serveLocalProject(w, r, strings.TrimPrefix(path, "/api/projects/"))
		return
	}
	respond(w, 200, map[string]any{"ok": true})
}

func (s *localStore) serveProjects(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if r.Method == "GET" {
		scope := r.URL.Query().Get("scope")
		if scope == "" {
			scope = "all"
		}
		items, err := s.listProjects(scope)
		if err != nil {
			problem(w, 503, "无法读取本地项目")
			return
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
		if in.Name == "" || len(in.Name) > 200 {
			problem(w, 400, "项目参数无效")
			return
		}
		id := randomID()[:16]
		p := Project{
			ProjectAccess: s.ownerAccess(id, in.Name),
			OwnerID:       s.admin.ID,
			OwnerName:     s.admin.Name,
			Visibility:    "private",
			MemberCount:   1,
			ID:            id,
			Name:          in.Name,
			Revision:      1,
			Payload:       json.RawMessage(`{}`),
			UpdatedAt:     time.Now().UTC(),
			Archived:      false,
		}
		if err := s.writeJSON(s.projectPath(id), p); err != nil {
			problem(w, 503, "创建本地项目失败")
			return
		}
		respond(w, 201, p)
		return
	}
	problem(w, 405, "method not allowed")
}

func (a *App) serveLocalProject(w http.ResponseWriter, r *http.Request, rest string) {
	s := a.local
	parts := strings.SplitN(rest, "/", 2)
	id := parts[0]
	if !safeSegment(id) {
		problem(w, 404, "项目不存在")
		return
	}
	s.mu.Lock()
	p, err := s.loadProject(id)
	s.mu.Unlock()
	if err != nil {
		problem(w, 404, "项目不存在")
		return
	}

	if len(parts) == 1 {
		if r.Method == "GET" {
			respond(w, 200, p)
			return
		}
		if r.Method == "DELETE" {
			s.mu.Lock()
			_ = os.Remove(s.projectPath(id))
			s.mu.Unlock()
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
			if strings.TrimSpace(in.Name) == "" || len(in.Name) > 200 || !validFigurePayload(in.Payload) {
				problem(w, 400, "项目内容无效")
				return
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			cur, err := s.loadProject(id)
			if err != nil {
				problem(w, 404, "项目不存在")
				return
			}
			if in.Revision != cur.Revision {
				problem(w, 409, "项目已在其他页面更新，请重新载入后保存")
				return
			}
			cur.Name = strings.TrimSpace(in.Name)
			cur.Payload = in.Payload
			cur.Archived = in.Archived
			cur.Revision++
			cur.UpdatedAt = time.Now().UTC()
			cur.ProjectAccess = s.ownerAccess(cur.ID, cur.Name)
			if err := s.writeJSON(s.projectPath(id), cur); err != nil {
				problem(w, 503, "保存失败")
				return
			}
			a.changed(id, "project.updated", map[string]any{"revision": cur.Revision, "userId": s.admin.ID})
			respond(w, 200, cur)
			return
		}
		problem(w, 405, "method not allowed")
		return
	}

	sub := parts[1]
	switch {
	case sub == "access" && r.Method == "GET":
		respond(w, 200, p.ProjectAccess)
	case sub == "events" && r.Method == "GET":
		a.localEvents(w, r, id)
	case sub == "records" || strings.HasPrefix(sub, "records/"):
		s.serveRecordBucket(w, r, filepath.Join(s.dir, "project_records", id), strings.TrimPrefix(sub, "records"))
	case sub == "checkpoints" || strings.HasPrefix(sub, "checkpoints/"):
		if r.Method == "GET" {
			respond(w, 200, []any{})
			return
		}
		respond(w, 200, map[string]bool{"ok": true})
	case sub == "comments" || sub == "members" || sub == "access-requests":
		if r.Method == "GET" {
			respond(w, 200, []any{})
			return
		}
		respond(w, 200, map[string]bool{"ok": true})
	case sub == "share":
		respond(w, 200, map[string]any{"enabled": false})
	default:
		respond(w, 200, map[string]any{"ok": true})
	}
}

func (s *localStore) serveRecordBucket(w http.ResponseWriter, r *http.Request, baseDir, rel string) {
	rel = strings.TrimPrefix(rel, "/")
	parts := strings.Split(rel, "/")
	kind := parts[0]
	if !safeSegment(kind) {
		if r.Method == "GET" {
			respond(w, 200, []any{})
			return
		}
		problem(w, 400, "记录类型无效")
		return
	}
	bucketPath := filepath.Join(baseDir, kind+".json")
	s.mu.Lock()
	defer s.mu.Unlock()
	load := func() []localRecord {
		b, err := os.ReadFile(bucketPath)
		if err != nil {
			return []localRecord{}
		}
		var out []localRecord
		if json.Unmarshal(b, &out) != nil {
			return []localRecord{}
		}
		return out
	}
	if len(parts) == 1 && r.Method == "GET" {
		respond(w, 200, load())
		return
	}
	if len(parts) != 2 || !safeSegment(parts[1]) {
		problem(w, 400, "记录标识无效")
		return
	}
	recID := parts[1]
	items := load()
	if r.Method == "DELETE" {
		next := []localRecord{}
		for _, it := range items {
			if it.ID != recID {
				next = append(next, it)
			}
		}
		_ = s.writeJSON(bucketPath, next)
		respond(w, 200, map[string]bool{"ok": true})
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
		now := time.Now().UTC()
		updated := localRecord{ID: recID, Revision: in.Revision + 1, Data: in.Data, UpdatedAt: now}
		found := false
		for i := range items {
			if items[i].ID == recID {
				items[i] = updated
				found = true
				break
			}
		}
		if !found {
			items = append(items, updated)
		}
		if err := s.writeJSON(bucketPath, items); err != nil {
			problem(w, 503, "保存失败")
			return
		}
		respond(w, 200, updated)
		return
	}
	problem(w, 405, "method not allowed")
}

func (a *App) localEvents(w http.ResponseWriter, r *http.Request, projectID string) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		problem(w, 500, "streaming unsupported")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	_, _ = w.Write([]byte("event: connected\ndata: {\"localAdmin\":true}\n\n"))
	flusher.Flush()
	ticker := time.NewTicker(25 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
			_, _ = w.Write([]byte(": keepalive\n\n"))
			flusher.Flush()
		}
	}
}
