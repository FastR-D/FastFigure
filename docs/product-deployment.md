# FastFigure 产品服务

主服务使用 Go 1.26，PostgreSQL 保存 FastCAS 账户、加密会话、项目版本、管理设置和审计。产品入口 `/`，登录 `/login`，管理台 `/panel`，工作区 `/workspace?project=<id>`。管理员在同一管理台管理账户、注册开关和审计。普通用户只能访问自己的项目。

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

首页、登录页与管理台沿用 FastWrite 的布局，并通过 FastUI 0.5.0 组件实现；工作台不应用产品页样式。HarmonyOS Sans SC 使用 jsDelivr 固定版本 `@lobehub/webfont-harmony-sans-sc-mini@1.0.1`，异步加载，不将字体打包到产品资源。CDN 不可用时回退到系统中文字体。浏览器流程默认验证 CDN 不可用时仍可创建、搜索、归档和恢复项目；`TEST_CDN_FONT=1 TEST_UI=1` 另行验证真实 CDN 字体加载。


## 私有浏览器缓存

工作台先验证 `/api/session` 和项目权限再初始化缓存。组件库、风格库及 Harness 偏好按用户隔离，图片草稿和原始图片 IndexedDB 按用户与项目隔离；旧的无归属全局缓存不自动迁移或读取。Portable 项目仍包含自己的有界预览。

退出或其他标签页切换账户时，旧工作台卸载并重新验证权限；缓存句柄在读写时再次核对身份，异步原图读取遇到作用域变化会丢弃结果。此命名空间机制用于防止正常账号切换串数据，不是对同源脚本/XSS 的安全沙箱。清除站点数据会清除可选缓存；持久项目以 PostgreSQL 为准。

CI 的真实浏览器流程覆盖：旧全局草稿不被读取、不同项目与用户的草稿互不串用、切回原账号恢复自己的草稿、其他标签页切换账号导致旧工作台卸载。
