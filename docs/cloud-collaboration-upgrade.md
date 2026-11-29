# Cloud collaboration upgrade

Implemented the FastWrite-aligned cloud collaboration blueprint without adding Go dependencies.

## Verification

- `go test ./...` — passed without a database requirement for RBAC/Hub tests.
- PostgreSQL integration plus `go test -race ./...` — passed against isolated PostgreSQL 17 schemas.
- `pnpm typecheck` — passed.
- `pnpm lint` — passed with zero warnings.
- `pnpm test` — 52 files, 706 tests passed (Node 25.9.0).
- `pnpm build` — passed with zero warnings; produced `dist/` and `bin/fastfigure`.
- `tests/ui/product-portal.mjs` and `tests/ui/cloud-collaboration.mjs` — passed in Chromium for light/dark portal and workbench flows, team management, read-only access, access requests and public sharing.
- Palette build encoding was compared to the complete source catalogue with deep equality.

Browser tests use isolated API fixtures. PostgreSQL integration tests use the real schema and SQL with a FastCAS fixture. Production FastCAS/Harness end-to-end acceptance remains a deployment check. SSE and presence use the requested in-memory per-process Hub; deployment guidance covers proxy buffering and multi-instance routing.

## Changed files (67)

### Backend

Idempotent PostgreSQL schema, centralized project RBAC, team and project management, hashed invitations/shares, access requests, SSE presence, comments, checkpoints and user records; unit and PostgreSQL integration coverage.

- `internal/product/checkpoints.go`
- `internal/product/collab_hub.go`
- `internal/product/collaboration.go`
- `internal/product/collaboration_test.go`
- `internal/product/comments.go`
- `internal/product/invitations.go`
- `internal/product/projects.go`
- `internal/product/rbac.go`
- `internal/product/rbac_test.go`
- `internal/product/schema.sql`
- `internal/product/server.go`
- `internal/product/teams.go`
- `internal/product/user_records.go`

### Portal and routing

Session/access-aware routes; workspace scopes, team management, project actions, invitation acceptance, access requests and public SVG review.

- `src/App.vue`
- `src/product/AccessRequestView.vue`
- `src/product/InvitationList.vue`
- `src/product/Portal.vue`
- `src/product/ProjectActionModal.vue`
- `src/product/SharedFigureView.vue`
- `src/product/TeamsPanel.vue`
- `src/product/api.ts`
- `src/product/context.ts`
- `src/product/portal.css`
- `src/product/workspace-loader.ts`

### Workbench UI

Cloud header/account/project controls, collaboration panel and dialogs, read-only canvas/editor controls, and removal of host-local UI terminology.

- `src/components/figure/FigureCanvas.vue`
- `src/components/figure/FigureRenderer.ts`
- `src/components/harness/HarnessPanel.vue`
- `src/components/harness/RepositoryRecall.vue`
- `src/components/library/ComponentBatchImport.vue`
- `src/components/library/ComponentContentReview.vue`
- `src/components/library/ComponentDialog.vue`
- `src/components/library/ComponentRepositoryPanel.vue`
- `src/components/library/RetrievalFeedbackDialog.vue`
- `src/components/library/RetrievalFeedbackHistory.vue`
- `src/components/references/ImageDraftPanel.vue`
- `src/components/workspace/ActivityRail.vue`
- `src/components/workspace/CollaborationPanel.vue`
- `src/components/workspace/InviteDialog.vue`
- `src/components/workspace/ProjectDialog.vue`
- `src/components/workspace/ShareDialog.vue`
- `src/components/workspace/WorkspaceAccountMenu.vue`
- `src/components/workspace/WorkspaceHeader.vue`
- `src/components/workspace/WorkspaceShell.vue`
- `src/components/workspace/WorkspaceSidebar.vue`

### Persistence and generation

Debounced revision-based saves, conflict recovery, live collaboration refresh, cloud libraries/preferences with scoped caches, and capability checks before AI orchestration.

- `src/composables/cloudPersistence.test.ts`
- `src/composables/retrievalFeedbackApi.ts`
- `src/composables/syncCloudPreference.ts`
- `src/composables/useCloudLibrary.ts`
- `src/composables/useCloudPreference.ts`
- `src/composables/useCloudTheme.ts`
- `src/composables/useCollaboration.ts`
- `src/composables/useComponentLibrary.ts`
- `src/composables/useComponentRepository.ts`
- `src/composables/useEditor.ts`
- `src/composables/useHarness.ts`
- `src/composables/useNotifications.ts`
- `src/composables/useStyleLibrary.ts`
- `src/generation/api.ts`
- `src/generation/image-service.ts`
- `src/generation/service.ts`

### Tests, build and documentation

Updated browser/unit regressions, palette catalogue compaction and splitting without data loss, deployment/SSE guidance and this complete file manifest.

- `README.md`
- `docs/cloud-collaboration-upgrade.md`
- `docs/product-deployment.md`
- `src/core/styleAsset.test.ts`
- `tests/ui/cloud-collaboration.mjs`
- `tests/ui/product-portal.mjs`
- `vite.config.ts`
