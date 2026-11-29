package product

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"database/sql/driver"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	fastcas "github.com/FastR-D/FastCAS/sdk/go"
)

const workspacePath = "/api/integrations/fastresearch/workspace"

// Exercise the real SDK's signature, issuer, audience, expiry and scope checks.
// Only the CAS HTTP service and database are substituted in these unit tests.
type workspaceCASFixture struct {
	key                 *rsa.PrivateKey
	claims              map[string]any
	live                map[string]any
	introspectionStatus int
	introspections      int
}

func newWorkspaceFixture(t *testing.T) (*App, sqlmock.Sqlmock, *workspaceCASFixture) {
	t.Helper()
	t.Setenv("FASTFIGURE_FASTRESEARCH_CLIENT_ID", "")
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	f := &workspaceCASFixture{key: key, introspectionStatus: 200}
	var issuer string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			respond(w, 200, map[string]any{"issuer": issuer, "authorization_endpoint": issuer + "/authorize", "token_endpoint": issuer + "/token", "userinfo_endpoint": issuer + "/userinfo", "jwks_uri": issuer + "/keys", "introspection_endpoint": issuer + "/introspect", "id_token_signing_alg_values_supported": []string{"RS256"}})
		case "/keys":
			respond(w, 200, map[string]any{"keys": []any{map[string]any{"kty": "RSA", "kid": "test", "use": "sig", "alg": "RS256", "n": base64.RawURLEncoding.EncodeToString(key.N.Bytes()), "e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes())}}})
		case "/introspect":
			f.introspections++
			client, secret, ok := r.BasicAuth()
			if !ok || client != "fastfigure" || secret != "test-secret" || r.Method != "POST" {
				t.Error("invalid introspection authentication")
			}
			if err := r.ParseForm(); err != nil || r.Form.Get("token") == "" {
				t.Error("missing introspection token")
			}
			respond(w, f.introspectionStatus, f.live)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)
	issuer = server.URL
	f.claims = map[string]any{"iss": issuer, "sub": "fastresearch", "client_id": "fastresearch", "aud": []string{"fastfigure"}, "scope": "workspace:read", "service": true, "token_use": "access", "iat": time.Now().Unix(), "exp": time.Now().Add(time.Hour).Unix()}
	f.live = map[string]any{"active": true, "sub": "fastresearch", "client_id": "fastresearch", "aud": []string{"fastfigure"}, "scope": "workspace:read"}
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Error(err)
		}
		db.Close()
	})
	a := &App{DB: db, Issuer: issuer, ClientID: "fastfigure", Public: "http://127.0.0.1:5178"}
	a.CAS, err = fastcas.New(fastcas.Config{Issuer: issuer, ClientID: a.ClientID, ClientSecret: "test-secret", RedirectURI: a.Public + "/api/auth/fastcas/callback", AllowLoopbackHTTP: true, HTTPClient: server.Client()}, a)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.CAS.VerifyAccessToken(t.Context(), f.token(t), a.ClientID, "workspace:read"); err != nil {
		t.Fatalf("fixture token verification: %v", err)
	}
	return a, mock, f
}

func (f *workspaceCASFixture) token(t *testing.T) string {
	t.Helper()
	header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256","kid":"test","typ":"JWT"}`))
	payload, err := json.Marshal(f.claims)
	if err != nil {
		t.Fatal(err)
	}
	raw := header + "." + base64.RawURLEncoding.EncodeToString(payload)
	sum := sha256.Sum256([]byte(raw))
	signature, err := rsa.SignPKCS1v15(rand.Reader, f.key, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatal(err)
	}
	return raw + "." + base64.RawURLEncoding.EncodeToString(signature)
}

func workspaceCall(a *App, method, authorization, payload, origin string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, workspacePath, strings.NewReader(payload))
	r.Header.Set("Authorization", authorization)
	r.Header.Set("Content-Type", "application/json")
	if origin != "" {
		r.Header.Set("Origin", origin)
	}
	w := httptest.NewRecorder()
	a.ServeHTTP(w, r)
	return w
}

func expectWorkspaceUser(mock sqlmock.Sqlmock, a *App, subject string) *sqlmock.ExpectedQuery {
	return mock.ExpectQuery(regexp.QuoteMeta(`SELECT id,role,enabled FROM product_users WHERE issuer=$1 AND subject=$2`)).WithArgs(a.Issuer, subject)
}

func decodeWorkspace(t *testing.T, w *httptest.ResponseRecorder) workspaceSummary {
	t.Helper()
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	var got workspaceSummary
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.SchemaVersion != "fastresearch.workspace.v1" || got.AppID != "fast-figure" || got.Metrics == nil || got.Items == nil {
		t.Fatalf("invalid protocol: %s", w.Body.String())
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("activity must not be cached")
	}
	return got
}

func TestWorkspaceAuthentication(t *testing.T) {
	a, _, f := newWorkspaceFixture(t)
	originalClaims, originalLive := f.claims, f.live
	cases := []struct {
		name         string
		claims, live map[string]any
		header       string
		status       int
	}{
		{name: "no token", header: "-"},
		{name: "wrong scheme", header: "Basic abc"},
		{name: "empty bearer", header: "Bearer "},
		{name: "malformed token", header: "Bearer invalid"},
		{name: "extra token", header: "Bearer a b"},
		{name: "user token", claims: map[string]any{"service": false}},
		{name: "wrong client", claims: map[string]any{"client_id": "fastnews"}},
		{name: "wrong subject", claims: map[string]any{"sub": "user"}},
		{name: "wrong audience", claims: map[string]any{"aud": []string{"fastnews"}}},
		{name: "wrong issuer", claims: map[string]any{"iss": "https://wrong.test"}},
		{name: "expired", claims: map[string]any{"exp": time.Now().Add(-time.Hour).Unix()}},
		{name: "wrong token use", claims: map[string]any{"token_use": "id"}},
		{name: "missing scope", claims: map[string]any{"scope": "profile"}},
		{name: "scope substring", claims: map[string]any{"scope": "workspace:read:all"}},
		{name: "revoked", live: map[string]any{"active": false}},
		{name: "live subject mismatch", live: map[string]any{"sub": "user"}},
		{name: "live client mismatch", live: map[string]any{"client_id": "fastnews"}},
		{name: "live audience mismatch", live: map[string]any{"aud": []string{"fastnews"}}},
		{name: "live missing scope", live: map[string]any{"scope": "profile"}},
		{name: "live scope substring", live: map[string]any{"scope": "workspace:read:all"}},
		{name: "introspection unavailable", status: 503},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f.claims = map[string]any{}
			f.live = map[string]any{}
			for k, v := range originalClaims {
				f.claims[k] = v
			}
			for k, v := range originalLive {
				f.live[k] = v
			}
			for k, v := range tc.claims {
				f.claims[k] = v
			}
			for k, v := range tc.live {
				f.live[k] = v
			}
			f.introspectionStatus = 200
			if tc.status != 0 {
				f.introspectionStatus = tc.status
			}
			header := tc.header
			if header == "" {
				header = "Bearer " + f.token(t)
			}
			if header == "-" {
				header = ""
			}
			if w := workspaceCall(a, "POST", header, `{"subject":"alice"}`, ""); w.Code != 401 {
				t.Fatalf("got %d: %s", w.Code, w.Body.String())
			}
		})
	}
	// Browser cookies cannot replace the required service credential.
	r := httptest.NewRequest("POST", workspacePath, strings.NewReader(`{"subject":"alice"}`))
	r.AddCookie(&http.Cookie{Name: "fastfigure_session", Value: "alice"})
	r.Header.Set("Origin", a.Public)
	w := httptest.NewRecorder()
	a.ServeHTTP(w, r)
	if w.Code != 401 {
		t.Fatal(w.Code)
	}
}

func TestWorkspaceMethodAndConfiguration(t *testing.T) {
	a := &App{}
	if w := workspaceCall(a, "GET", "", "", ""); w.Code != 405 || w.Header().Get("Allow") != "POST" {
		t.Fatal(w.Code)
	}
	if w := workspaceCall(a, "POST", "Bearer token", `{"subject":"alice"}`, ""); w.Code != 503 {
		t.Fatal(w.Code)
	}
	// Other API mutations still require the browser Origin check.
	if w := call(t, a, "", "POST", "/api/projects", `{"name":"x"}`, "https://other.test"); w.Code != 403 {
		t.Fatal(w.Code)
	}
}

func TestWorkspaceRequestValidation(t *testing.T) {
	a, _, f := newWorkspaceFixture(t)
	token := "Bearer " + f.token(t)
	for _, payload := range []string{"", `{`, `null`, `{}`, `{"subject":null}`, `{"subject":3}`, `{"subject":""}`, `{"subject":"   "}`, `{"subject":"alice","extra":true}`, `{"subject":"alice"}{}`, `{"subject":"alice"} garbage`, `{"subject":"` + strings.Repeat("a", 257) + `"}`, `{"subject":"alice"}` + strings.Repeat(" ", 4096)} {
		if w := workspaceCall(a, "POST", token, payload, ""); w.Code != 400 {
			t.Errorf("payload %.80q: %d %s", payload, w.Code, w.Body.String())
		}
	}
}

func TestWorkspaceAccountStatesAndClientOverride(t *testing.T) {
	a, mock, f := newWorkspaceFixture(t)
	for _, tc := range []struct {
		state, origin string
		enabled       bool
		found         bool
	}{
		{state: "missing"}, {state: "inactive", found: true},
		{state: "missing", origin: "https://fastresearch.test"},
	} {
		rows := sqlmock.NewRows([]string{"id", "role", "enabled"})
		if tc.found {
			rows.AddRow("local-alice", "user", tc.enabled)
		}
		expectWorkspaceUser(mock, a, "cas-alice").WillReturnRows(rows)
		got := decodeWorkspace(t, workspaceCall(a, "POST", "Bearer "+f.token(t), `{"subject":"cas-alice"}`, tc.origin))
		if got.AccountState != tc.state || len(got.Metrics) != 0 || len(got.Items) != 0 {
			t.Fatalf("unexpected summary: %+v", got)
		}
	}
	t.Setenv("FASTFIGURE_FASTRESEARCH_CLIENT_ID", "research-custom")
	if w := workspaceCall(a, "POST", "Bearer "+f.token(t), `{"subject":"alice"}`, ""); w.Code != 401 {
		t.Fatal("default client accepted after override")
	}
	f.claims["sub"] = "research-custom"
	f.claims["client_id"] = "research-custom"
	f.live["sub"] = "research-custom"
	f.live["client_id"] = "research-custom"
	f.live["scope"] = "profile workspace:read other"
	expectWorkspaceUser(mock, a, "alice").WillReturnRows(sqlmock.NewRows([]string{"id", "role", "enabled"}))
	decodeWorkspace(t, workspaceCall(a, "POST", "Bearer "+f.token(t), `{"subject":"alice"}`, ""))
	if f.introspections != 4 {
		t.Fatalf("expected live introspection for each accepted credential, got %d", f.introspections)
	}
}

var workspaceColumns = []string{"id", "name", "updated_at", "owner_id", "team_id", "team_name", "visibility", "explicit", "team", "shared", "checkpoints"}

func TestWorkspaceMetricsAndRecentItems(t *testing.T) {
	a, mock, f := newWorkspaceFixture(t)
	expectWorkspaceUser(mock, a, "cas-alice").WillReturnRows(sqlmock.NewRows([]string{"id", "role", "enabled"}).AddRow("local-alice", "user", true))
	rows := sqlmock.NewRows(workspaceColumns)
	updated := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	for i := 0; i < 8; i++ {
		rows.AddRow(fmt.Sprintf("p%d", i), fmt.Sprintf("Figure %d", i), updated.Add(-time.Duration(i)*time.Hour), "other", "team", "研究团队", "team", "editor", "member", true, i)
	}
	mock.ExpectQuery("SELECT p.id,p.name,p.updated_at").WithArgs("local-alice").WillReturnRows(rows)
	got := decodeWorkspace(t, workspaceCall(a, "POST", "Bearer "+f.token(t), `{"subject":"cas-alice"}`, ""))
	wantMetrics := []workspaceMetric{{"figures", "科研图件", 8}, {"shared", "团队与协作", 8}, {"checkpoints", "云端快照", 28}}
	if got.AccountState != "active" || !reflect.DeepEqual(got.Metrics, wantMetrics) || len(got.Items) != 6 {
		t.Fatalf("unexpected summary: %+v", got)
	}
	for i, item := range got.Items {
		want := workspaceItem{fmt.Sprintf("p%d", i), "figure", fmt.Sprintf("Figure %d", i), "研究团队 · 编辑者", fmt.Sprintf("/workspace?project=p%d", i), updated.Add(-time.Duration(i) * time.Hour)}
		if !reflect.DeepEqual(item, want) {
			t.Fatalf("got %+v want %+v", item, want)
		}
	}
}

func TestWorkspaceEmptyAndDatabaseFailures(t *testing.T) {
	for _, stage := range []string{"empty", "user", "query", "scan", "rows"} {
		t.Run(stage, func(t *testing.T) {
			a, mock, f := newWorkspaceFixture(t)
			user := expectWorkspaceUser(mock, a, "alice")
			if stage == "user" {
				user.WillReturnError(errors.New("database unavailable"))
			} else {
				user.WillReturnRows(sqlmock.NewRows([]string{"id", "role", "enabled"}).AddRow("alice", "user", true))
				query := mock.ExpectQuery("SELECT p.id,p.name,p.updated_at").WithArgs("alice")
				if stage == "query" {
					query.WillReturnError(errors.New("query failed"))
				} else {
					rows := sqlmock.NewRows(workspaceColumns)
					if stage == "scan" || stage == "rows" {
						values := []driver.Value{"p", "Figure", time.Now(), "alice", "", "", "private", "", "", false, 1}
						if stage == "scan" {
							values[2] = "invalid time"
						}
						rows.AddRow(values...)
						if stage == "rows" {
							rows.RowError(0, errors.New("read failed"))
						}
					}
					query.WillReturnRows(rows)
				}
			}
			w := workspaceCall(a, "POST", "Bearer "+f.token(t), `{"subject":"alice"}`, "")
			if stage != "empty" {
				if w.Code != 503 {
					t.Fatalf("got %d %s", w.Code, w.Body.String())
				}
				return
			}
			got := decodeWorkspace(t, w)
			if got.AccountState != "active" || len(got.Items) != 0 || len(got.Metrics) != 3 {
				t.Fatalf("unexpected empty account: %+v", got)
			}
			for _, m := range got.Metrics {
				if m.Value != 0 {
					t.Fatal(m)
				}
			}
		})
	}
}

// PostgreSQL validates the actual visibility predicate and counts, beyond mocked rows.
func TestWorkspaceProjectVisibility(t *testing.T) {
	dbApp, _ := fixture(t)
	a, _, f := newWorkspaceFixture(t)
	a.DB = dbApp.DB
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := a.DB.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE product_users SET issuer=$1`, a.Issuer)
	exec(`INSERT INTO product_users(id,issuer,subject,name,role) VALUES('other-issuer','https://other.test','unknown','Other','user')`)
	exec(`INSERT INTO product_teams(id,name,slug,created_by) VALUES('team','研究团队','team','bob'),('managed','管理团队','managed','bob')`)
	exec(`INSERT INTO product_team_members(team_id,user_id,role) VALUES('team','alice','member'),('managed','alice','admin')`)
	type projectCase struct {
		id, owner, team, visibility, role string
		archived                          bool
	}
	cases := []projectCase{
		{id: "own", owner: "alice", visibility: "private"},
		{id: "own-shared", owner: "alice", visibility: "private"},
		{id: "explicit", owner: "bob", visibility: "private", role: "commenter"},
		{id: "team-visible", owner: "bob", team: "team", visibility: "team"},
		{id: "team-explicit", owner: "bob", team: "team", visibility: "team", role: "editor"},
		{id: "managed-private", owner: "bob", team: "managed", visibility: "private"},
		{id: "private", owner: "bob", visibility: "private"},
		{id: "team-private", owner: "bob", team: "team", visibility: "private"},
		{id: "archived", owner: "alice", visibility: "private", archived: true},
	}
	now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	for i, p := range cases {
		exec(`INSERT INTO product_projects(id,name,owner_id,team_id,visibility,archived,updated_at) VALUES($1,$1,$2,NULLIF($3,''),$4,$5,$6)`, p.id, p.owner, p.team, p.visibility, p.archived, now.Add(time.Duration(i)*time.Hour))
		if p.role != "" {
			exec(`INSERT INTO product_project_members(project_id,user_id,role) VALUES($1,'alice',$2)`, p.id, p.role)
		}
		exec(`INSERT INTO product_checkpoints(id,project_id,label,created_by,source,snapshot) VALUES($1,$1,'Snapshot','bob','manual','{}')`, p.id)
	}
	exec(`INSERT INTO product_project_members(project_id,user_id,role) VALUES('own-shared','bob','viewer')`)
	token := "Bearer " + f.token(t)
	got := decodeWorkspace(t, workspaceCall(a, "POST", token, `{"subject":"alice"}`, ""))
	wantMetrics := []workspaceMetric{{"figures", "科研图件", 6}, {"shared", "团队与协作", 5}, {"checkpoints", "云端快照", 6}}
	if !reflect.DeepEqual(got.Metrics, wantMetrics) {
		t.Fatalf("metrics: %+v", got.Metrics)
	}
	wantIDs := []string{"managed-private", "team-explicit", "team-visible", "explicit", "own-shared", "own"}
	wantLabels := []string{"管理团队 · 维护者", "研究团队 · 编辑者", "研究团队 · 查看者", "个人项目 · 评论者", "个人项目 · 所有者", "个人项目 · 所有者"}
	if len(got.Items) != len(wantIDs) {
		t.Fatalf("items: %+v", got.Items)
	}
	for i, item := range got.Items {
		if item.ID != wantIDs[i] || item.Description != wantLabels[i] {
			t.Errorf("item %d: %+v", i, item)
		}
		parsed, err := url.Parse(item.Path)
		if err != nil || parsed.Path != "/workspace" || parsed.Query().Get("project") != item.ID {
			t.Errorf("invalid path %q", item.Path)
		}
	}
	// A matching subject from a different issuer must not resolve an account.
	missing := decodeWorkspace(t, workspaceCall(a, "POST", token, `{"subject":"unknown"}`, ""))
	if missing.AccountState != "missing" {
		t.Fatal(missing)
	}
	// Site administration is not personal workspace membership.
	admin := decodeWorkspace(t, workspaceCall(a, "POST", token, `{"subject":"admin"}`, ""))
	if admin.Metrics[0].Value != 0 || len(admin.Items) != 0 {
		t.Fatal("site projects leaked into admin's personal summary")
	}
	exec(`UPDATE product_users SET enabled=false WHERE id='alice'`)
	inactive := decodeWorkspace(t, workspaceCall(a, "POST", token, `{"subject":"alice"}`, ""))
	if inactive.AccountState != "inactive" || len(inactive.Metrics) != 0 || len(inactive.Items) != 0 {
		t.Fatal(inactive)
	}
}
