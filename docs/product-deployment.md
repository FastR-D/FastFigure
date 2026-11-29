# FastFigure 产品服务

主服务使用 Go 1.26，PostgreSQL 保存 FastCAS 账户、加密会话、项目版本、管理设置和审计。产品入口 `/`，登录 `/login`，管理台 `/panel`，工作区 `/workspace?project=<id>`。管理员在同一管理台管理账户、注册开关和审计。普通用户按个人所有权、显式成员角色及团队继承访问项目。

## 构建与启动

执行 `pnpm install --frozen-lockfile`。执行 `pnpm build`，发布 `bin/fastfigure` 与 `dist/`。

按根目录 `.env.example` 配置服务环境，然后执行 `bin/fastfigure`。Go 不会自动读取 dotenv；systemd 使用 EnvironmentFile 或 FastDeploy 的私密配置注入。`/api/health` 检查数据库连通性。生产域名示例必须与实际 DNS、TLS 和 FastCAS 注册值一致。

## FastCAS 与 Harness

为 `fastfigure` 注册机密 OIDC 客户端，回调地址为 `https://figure.fastrd.io/api/auth/fastcas/callback`，允许 `openid profile email offline_access harness:use`。FastCAS 的 `sub` 是唯一身份依据。注册时填写 `FASTFIGURE_ADMIN_SUBJECT` 可创建首个管理员；后续权限由本站管理员管理。

AgentHost 转发每位用户的访问令牌到 FastHarness。Runtime 的 `FASTCAS_CLIENT_IDS` 必须包含本产品 client ID；配置 profile 的 `subjects` 必须包含获准用户的准确 `issuer|sub`。FastFigure 只使用 review 环境，结构生成和图形校验在浏览器执行，Go 校验持久化边界。图片生成需要 profile 显式开启 imageGeneration。

## 部署顺序

1. 发布包含本次 `config/apps.json` 的 FastDeploy 提交。部署包携带固定提交中的 profile，部署器创建缺失的服务单元；先初始化各自的 PostgreSQL 数据库和运行目录。
2. 配置 FastCAS 客户端、服务私密环境、管理员 sub、AgentHost URL 与 Harness ACL。
3. 更新产品 workflow 中的 FastDeploy 固定提交到本次经测试的发布提交；旧 FastDeploy 提交不认识 Go 产品构建产物。
4. 在 CI 构建、测试并打包同一提交的产物，发布版本标签后由 FastDeploy 激活并执行健康检查。失败回滚代码与服务配置，不回滚 PostgreSQL 数据。
5. 验证 HTTPS 登录、普通账户项目隔离、管理员面板、真实 Harness 生成及图件保存，再开放产品入口。

本次源码变更不等于生产部署已完成。实际域名、OIDC 注册、数据库和服务器私密环境需要使用已有基础设施配置。

CI 使用仓库变量 `FASTDEPLOY_REF`（40 位已发布提交 SHA），只在标签/手动打包时要求配置；普通 PR 与主分支执行构建验证。另需变量 `FASTCAS_ISSUER`、`AGENTHOST_HARNESS_URL`，以及产品 `FASTFIGURE_RUNTIME_SECRETS` JSON secret（包含同名前缀的 FASTCAS_CLIENT_SECRET、SESSION_KEY，可包含 ADMIN_SUBJECT）。SSH 使用既有 FASTRD_SSH_* secrets，PostgreSQL 密码仅在部署主机读取。

云端 profile 的 `subjects` 使用 `issuer|sub`，例如 `https://cas.fastrd.io|<用户 sub>`；本站 `ADMIN_SUBJECT` 仍仅填写原始 sub。这样切换 issuer 不会复用另一身份源的历史工作区。

首次上线管理员按确认配置为 FastCAS 账户「霍从儒」（`sub=T4jXZawAHtC-cisKI4MRisGlxfynx7j9ljPVjdk9vWE`）。管理员绑定写入服务器私密配置与产品部署 Secret，不按显示名动态匹配，也不自动授予其他 CAS 管理员本站权限。

部署准备已在 2026-11-29 核验：独立数据库与 CAS 客户端已创建；服务器私密配置、GitHub 产品 Runtime Secret 和 SSH Secret 仓库访问已配置；`FASTDEPLOY_REF` 固定为 `ba8b974a659400a9cd8c8c1990281edd4c73da97`。使用临时监听端口的 Go 服务通过了真实数据库建表、健康检查和 CAS 登录跳转检查。这些检查不代表正式服务已激活，也不替代浏览器完成 CAS 登录后的端到端验收。

### 产品界面与字体

首页、登录页与管理台沿用 FastWrite 的布局，并通过 FastUI 0.5.0 组件实现；工作台不应用产品页样式。HarmonyOS Sans SC 使用 jsDelivr 固定版本 `@lobehub/webfont-harmony-sans-sc-mini@1.0.1`，异步加载，不将字体打包到产品资源。CDN 不可用时回退到系统中文字体。CDN 字体加载与不可用时的回退作为人工验收项，自动化界面检查另见文末浏览器验证入口。


## 私有浏览器缓存

工作台先验证 `/api/session` 和项目权限再初始化缓存。组件库、风格库及 Harness 偏好按用户隔离，图片草稿和原始图片 IndexedDB 按用户与项目隔离；旧的无归属全局缓存不自动迁移或读取。Portable 项目仍包含自己的有界预览。

退出或其他标签页切换账户时，旧工作台卸载并重新验证权限；缓存句柄在读写时再次核对身份，异步原图读取遇到作用域变化会丢弃结果。此命名空间机制用于防止正常账号切换串数据，不是对同源脚本/XSS 的安全沙箱。清除站点数据会清除可选缓存；持久项目以 PostgreSQL 为准。

缓存作用域、旧数据不自动读取和失效句柄的回归保留在 `src/core/privateCache.test.ts`。跨标签页的完整 FastCAS 登录交互仍需在部署环境验收。

## 团队协作与云端工作台

启动时幂等应用 `internal/product/schema.sql`，新增团队、成员、邀请、访问申请、分享、评论、云端快照及用户记录表。无需新增 Go 模块。现有项目默认保持个人、私有归属。站点管理员可通过「全站项目」浏览所有项目；普通列表展示所属/受邀项目。

项目访问统一按站点管理员、项目所有者、显式项目角色、团队继承的优先级解析。项目记录写入、Harness 执行、邀请和管理操作分别检查能力。归档禁止编辑/生成，恢复归档与删除仅限有效 owner；删除事务同时清理旧记录和协作依赖。邀请令牌只存哈希，7 天有效且只能接受一次，重新发送会轮换令牌；指定邮箱的邀请必须由对应 FastCAS 邮箱接受。

`/workspace?project=<id>` 检查会话及 `/access`；无权访问时进入申请页。项目修改防抖 1.5 秒自动保存，使用 revision 乐观锁。冲突时保留当前草稿，可加载云端、将草稿保存为快照后加载云端，或保护双方版本后重试覆盖；覆盖仍受 revision 约束。历史恢复在同一事务中创建 `pre_restore` 快照并增加 revision。评论可锚定项目、节点、容器或连接。

`/shared/<token>` 无需登录，只返回当前有效分享的项目和该分享下的外部反馈，不公开内部讨论。归档项目、撤销分享和过期分享均不可访问。访客只有在分享允许评论时才能提交或回复，回复目标须属于同一分享。

SSE 路径为 `/api/projects/<id>/collaboration/events`。反向代理应禁用响应缓冲并允许持续连接（服务发送 `X-Accel-Buffering: no` 和每 20 秒心跳）。在线状态心跳为 15 秒，35 秒后过期；事件和心跳发送前重新验证会话及项目权限。当前 Hub 位于 Go 进程内，部署为单实例时可即时广播；多实例需要项目粘性路由或共享事件总线，数据库本身仍为权威数据源。重连会重新读取项目、讨论、成员及历史。

个人组件和样式以用户记录中的 `collection` 原子版本保存，初次云端初始化迁移已验证用户的隔离缓存；已有云端集合优先，避免旧缓存复活已删除项目。未经身份验证的旧全局缓存不自动归属。主题、侧栏宽度、Harness 设置和草稿表单同步到 preferences。浏览器原图/预览缓存仅用于临时处理，项目中的参考图与结构、项目素材快照和生成历史仍持久化到 PostgreSQL。

验证命令：`go test ./...`、`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build`。设置 `TEST_DATABASE_URL` 可额外执行真实 PostgreSQL 集成测试（测试使用独立 schema 并自动清理）。前端测试在 Node 25.9 上运行，避免旧 Node 22 对历史 SQLite 测试夹具的实验性警告。浏览器验证入口为 `tests/ui/product-portal.mjs` 与 `tests/ui/cloud-collaboration.mjs`，使用隔离 API 夹具覆盖浅/深色、自动保存、讨论、快照、邀请、分享、权限申请和只读交互。
