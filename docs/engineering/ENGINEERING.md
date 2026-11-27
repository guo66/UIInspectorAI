# UI Inspector AI — 工程约定

## 维护责任
本文由项目 Bot 随开发持续维护。架构师统筹技术方案、当前版本、基线、分支和集成记录；开发成员更新实际技术栈、运行命令、接口和数据约定；项目负责人维护版本范围、远端及发布约束。每次版本切换、方案调整、合并和发布交接时，责任成员同步更新本文并提交，交接记录文档提交 ID。方案比较与设计依据放在 docs/design/，写作要求见 [项目协作约定](../../AGENTS.md)。

## 项目背景与保护边界
目标：AI 智能 Web 页面巡检与异常诊断平台（MVP）。用 Playwright 访问被巡检系统，采集截图、DOM、Console 与 Network，先由规则引擎做确定性检测，再由 AI 生成根因与修复建议，结果在 Web 管理平台展示。

业务范围：巡检项目与页面配置、巡检任务执行、问题与报告展示、统计与导出。零侵入被巡检系统，不要求其改源码。默认只读巡检，不自动执行删除、审批、支付等危险操作。

保护边界：被巡检系统的生产数据不得写入或篡改；`ALLOWED_HOSTS` 白名单外的域名拒绝执行；项目登录密码仅加密存储（AES-256-GCM），接口只返回 `hasPassword`；真实系统测试使用专用测试身份。导入前已完成阶段 0~6 的本地实测，历史结论见 [进度](../progress.md) 与 [验收标准](../acceptance.md)。

## 技术栈与运行

| 层 | 选型 |
| --- | --- |
| 前端 | Vue 3 + Vite + TypeScript + Element Plus + Vue Router + Pinia + Axios（`apps/web`） |
| 后端 | Node.js 24 + TypeScript + Fastify 5 + Zod（`apps/server`） |
| 共享契约 | Zod Schema / 类型 / 常量（`packages/shared`） |
| 浏览器自动化 | Playwright，默认使用系统 Edge（`channel: 'msedge'`），不下载 Chromium |
| 浏览器插件 | Edge MV3（`apps/extension`），单页采集后调用本地 `/api/extension/*`；构建 `npm run build:extension` |
| 页面内采集 | `packages/browser-collector`（DOM 摘要/遮挡候选），插件与服务端共用口径 |
| 数据库 | SQLite（better-sqlite3），文件 `data/inspector.db` |
| 文件存储 | 本地 `storage/` |

运行要求：Node.js >= 20.11，npm workspaces 单仓库。

| 命令 | 用途 |
| --- | --- |
| `npm install` | 安装三个 workspace 的依赖 |
| `npm run dev` | 并行启动后端与前端（前端 Vite，后端 Fastify） |
| `npm run dev:server` / `npm run dev:web` / `npm run start:server` | 单独启动 |
| `npm run typecheck` | 全部 workspace 类型检查（含插件与采集包） |
| `npm run build` | 构建前端生产包 |
| `npm run build:extension` | 构建 Edge 插件到 `apps/extension/dist` |
| `npm run test` | 规则引擎与 AI 层单元测试（Vitest） |

环境变量见 `.env.example`（模板）与 `.env`（本机，禁止提交）：`PORT`、`HOST`、`DATA_DIR`、`STORAGE_DIR`、`CONFIG_SECRET`、`ALLOWED_HOSTS`、`AI_ENABLED`、`AI_PROVIDER`、`AI_BASE_URL`、`AI_MODEL`、`AI_API_KEY`、`AI_TIMEOUT_MS`、`AI_MAX_RETRIES`、`AI_CONCURRENCY`、`BROWSER_CHANNEL`、`HEADLESS`、`NAV_TIMEOUT_MS`、`PAGE_SETTLE_MS`。req#1 新增（随任务实施登记）：`INTERACTION_ENABLED`（默认 true）、`VISUAL_COMPARE_ENABLED`（默认 true）、`INTERACTION_MAX_STEPS_PER_PAGE`（默认 5）。插件通道新增：`EXTENSION_ENABLED`（默认 true）、`EXTENSION_TOKEN`（为空时自动生成到 `data/extension-token`）、`EXTENSION_SESSION_TTL_MS`（默认 600000）。

端口：后端默认 `127.0.0.1:3001`，前端 Vite 默认 5173 并通过 `/api` 代理；演示靶站默认 `MOCK_PORT=18003`（不使用 4000，启动前检测占用，冲突即报错退出）。成员工作区分配后端 18001、前端 18000、浏览器调试 18002；本轮验证命令使用 `SMOKE_BASE=http://127.0.0.1:18001`、`MOCK_BASE=http://127.0.0.1:18003`。成员工作区另有引擎分配的数据目录，接入方式见 [工作区资源清单](#测试环境与资源清单)。

凭据由宿主安全配置管理（`.env` 或部署环境），不写入源码与提交。

### AI 开关与环境口径

`AI_ENABLED` 只允许单值（`true`/`false`），派工说明、handoff 与任务节点 `meta` 一律不得写成“`AI_ENABLED=false` 或 `AI_PROVIDER=mock`”这类二选一：`config.ts` 的 `AI_ENABLED` 默认为 `true`，`AI_PROVIDER=mock` 只是在开启后改为合成诊断（`diagnose.ts` 中 provider 为 mock 时恒判可用），两者不等价。

以“AI 关闭”为前提的验证须同时满足三条，缺一记“环境不合规”：① 启动环境变量单值 `AI_ENABLED=false`；② `/api/health` 回读 `ai.enabled=false`（记录读数时刻）；③ 该轮 `diagnoses` 无 `model=mock` 行。以 mock 合成输出为目的的专项实例（如阶段 4）另起端口与独立数据目录，证据统一标注「AI=mock 合成输出」，不得与“AI 无产出、不计量”的轮次并列。历史缺陷：任务节点 #115 与 #123 的 `env.ai` 曾复制同一段二选一模板，导致 13 轮巡检与 87 条合成诊断作废。

## UI 实现
前端视觉、组件状态和响应规则见 [UI 规范](../ui-spec/UI-SPEC.md)，由前端开发维护并随实现提交。组件库为 Element Plus，设计令牌与 Element Plus 覆写在 `apps/web/src/styles.css`（`:root` 下的 `--uiai-*` 变量），页面路由在 `apps/web/src/router/index.ts`，构建命令 `npm run build`。req#2 正在把令牌体系与七个视图的布局重做（方案见 [UI 重设计](../design/req-02-ui-redesign.md)），实施后 UI 规范升级到 2.0 并在同一次提交登记新令牌与页面范围。

## 接口契约
统一响应包：成功 `{ ok: true, data }`，失败 `{ ok: false, error: { code, message, details? } }`；请求体/查询参数用 Zod 校验，非法返回 400 与字段级 details。

核心接口（既有，已实测）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查（DB / AI / 浏览器 / 白名单） |
| GET/POST | `/api/projects`、`/api/projects/:id` | 项目 CRUD，密码只回 `hasPassword` |
| POST | `/api/projects/:id/inspections` | 发起巡检，202 返回 `inspectionId` |
| GET | `/api/inspections/:id`、`/progress`、`/report`、`/report/export` | 任务、进度、报告、导出 |
| GET | `/api/projects/:id/plans`、`/plans/active` | 巡检方案版本历史与当前执行方案（无方案时按 routes 自动生成） |
| POST | `/api/projects/:id/plans/draft` | 取可编辑草稿；没有草稿时从当前执行方案复制一份（编辑页入口） |
| POST | `/api/projects/:id/plans/discover` | 按项目登录配置只读扫描首页链接 + 受限菜单点击，生成草稿方案（可带 `storageState`） |
| POST | `/api/projects/:id/plans/discover-interactions` | 枚举安全按钮：URL 变化并入页面，同 URL 变化记为页面状态（弹窗/Tab/筛选）；可选 `path` 只扫指定页面（页面卡「发现交互」） |
| POST | `/api/projects/:id/element-candidates` | 返回页面可见的按钮/链接/Tab，供手动添加交互时按名称选择 |
| PUT | `/api/projects/:id/plans/:planId` | 编辑草稿：改名/启停/页面步骤/提交开关，页面身份与 path 不变 |
| PUT | `/api/projects/:id/plans/:planId/pages` | 整表保存草稿页面：支持手动新增/删除/改路径，旧页面按 id（其次 canonical）保留已发现交互 |
| POST | `/api/projects/:id/plans/:planId/activate` | 切换执行方案（旧版本归档） |
| GET | `/api/issues`、`/api/issues/:id` | 异常列表（按 inspectionId/projectId/severity/type 过滤）与详情 |
| POST | `/api/issues/:id/diagnose` | 手动重跑 AI 诊断 |
| GET | `/api/pages/:id` | 页面结果（截图地址、console/network、DOM 摘要） |
| GET | `/api/files/screenshot/:pageResultId`、`/snapshot/:pageResultId` | 截图与 DOM 快照 |

项目 `loginConfig` 的常用字段为 `orgName`（登录后机构名称）与 `successText`（登录成功文字），按页面可见内容配置；`usernameSelector` / `passwordSelector` / `submitSelector` / `postLoginClicks` / `successSelector` 保留为工程师兜底。

插件通道（P0 已实现；鉴权头 `X-UIAI-EXT-TOKEN`）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/extension/ping` | 连接探测；返回 API 版本、AI 状态与白名单 |
| GET | `/api/extension/site-context?url=` | 按页面 origin 返回项目、页面清单与上次全量巡检 |
| POST | `/api/extension/adhoc-inspections` | 单页采集上报（截图 ≤8MB 请求体），同步跑规则并返回 issues |
| POST | `/api/extension/full-inspections` | 插件导出 `storageState` 后发起全量；登录态只驻留任务内存，队列等待超 `EXTENSION_SESSION_TTL_MS` 判过期 |

req#1 增量（方案见 [req-01 总体设计](../design/req-01-inspection-enhancement.md) §6，随任务实施后更新本文实测状态）：

| 方法 | 路径 | 说明 | 幂等 |
| --- | --- | --- | --- |
| GET/POST/PUT | `/api/projects`、`/api/projects/:id` | DTO 与请求新增 `interactionConfig`、`apiExpectations`、`visualConfig` | 是 |
| GET | `/api/projects/:id/baselines` | 视觉基线列表（含 `imageUrl`） | 是 |
| POST | `/api/projects/:id/baselines` | `{routePath, pageResultId}` 人工覆盖基线，同键覆盖 | 是 |
| DELETE | `/api/projects/:id/baselines/:baselineId` | 删除基线，下次巡检重建 | 是 |
| GET | `/api/files/baseline/:baselineId` | 基线截图 PNG | 是 |
| GET | `/api/files/visual-diff/:pageResultId/:index` | 视觉差异区域裁剪图 | 是 |

错误码：`VALIDATION_ERROR`（400，含 path 级 details）、`NOT_FOUND`（404）、`BASELINE_SOURCE_INVALID`（400，页面结果不属于该项目或缺少截图）。异常证据单条 ≤4KB，不落完整响应体，响应预览 ≤512 字符且脱敏。

提交类交互步骤的结论契约（req#1 T6 建立，T8 按设计 [交互与提交](../design/req-01-interaction-rules.md) §9-8-11/§9-8-12 收口）：

| `interaction_log[].outcome` | 判定条件 | 是否产出 R12 缺陷 |
| --- | --- | --- |
| `ok` | 写方法请求 2xx 且提交前后出现可见反馈（差分） | 否 |
| `no-feedback` | 写方法请求 2xx 但无可见反馈变化 | 是（high） |
| `error-shown` | 非 2xx 且有可见反馈变化 | 否 |
| `error-no-feedback` | 非 2xx 且无可见反馈变化 | 是（high） |
| `no-request` | 窗口内无写方法请求（`reason=no-write-request` 表示只有同源 GET 弱候选） | 是（high） |
| `no-response` | 写方法请求已发出但窗口内无响应 | 是（high） |
| `request-failed` | 选中的写方法请求传输层失败 | 是（medium） |
| `unobservable` | 未观测到写方法响应且发生整页导航（`reason=navigation_after_submit`） | 否 |

请求匹配顺序：`form.action` + 方法一致的写方法请求 → 其他写方法请求 → 同源 GET 弱候选；**弱候选不继承失败语义**，其失败不产生 `request-failed`，而是按“该发写请求却没发”判 `no-request`。导航与写方法响应的优先级：已观测到写方法响应时以响应定性，导航不遮蔽判定。

## 数据与事务
SQLite（better-sqlite3），`PRAGMA journal_mode=WAL`、`foreign_keys=ON`、`busy_timeout=5000`；建表与迁移在进程启动时幂等执行（`schema.sql` + `user_version`）。

| 表 | 主键/唯一键 | 外键与索引 | 说明 |
| --- | --- | --- | --- |
| `projects` | `id` | — | 项目、登录配置、路由、AI 开关；req#1 新增 3 个 JSON 配置列 |
| `inspections` | `id` | `project_id` → projects ON DELETE CASCADE；`(project_id, started_at DESC)` | 任务状态机与计数 |
| `page_results` | `id` | `inspection_id` → inspections CASCADE；索引 `inspection_id` | 单页采集产物；req#1 新增 `interaction_log`、`visual_diff` |
| `issues` | `id` | `inspection_id`、`page_result_id`、`project_id`；索引 `inspection_id`、`(project_id, severity)` | 规则异常与证据（JSON） |
| `diagnoses` | `id` | `issue_id` → issues CASCADE；索引 `issue_id` | AI 诊断结果 |
| `visual_baselines`（req#1 新增） | `id`；唯一 `(project_id, route_path)` | `project_id` → projects CASCADE；索引 `project_id` | 基线截图相对路径、尺寸、来源 auto/manual |

迁移与回滚：本轮只加列/加表，不删改既有列；迁移步骤用 `PRAGMA table_info` 判断后 `ALTER TABLE ADD COLUMN`，`user_version` 提升到 2，重复执行无副作用。回退代码时旧版本忽略新增列；破坏性清库仅在开发环境、备份 `data/inspector.db` 与 `storage/visual-baselines` 后由项目负责人确认执行。单任务写入沿用现有同步事务语义，无跨请求长期事务；删除项目级联清理关联记录并删除基线目录。

## 专业阅读入口
后端任务先读接口和数据章节；前端任务先读交互与接口章节；测试任务先读 [测试索引](../../scripts/TEST_INDEX.md)。新增专业文档后同步 [文档索引](../INDEX.md)。

## 方案与模块边界
由 架构师在开发前维护并提交方案，登记文档路径、提交 ID、模块负责人、输入输出、依赖、异常和验收依据。设计变更记录原因、影响范围和新的提交 ID。

req#1 已采纳方案：[总体设计](../design/req-01-inspection-enhancement.md)、[视觉基线](../design/req-01-visual-baseline.md)、[接口结构](../design/req-01-api-structure.md)、[交互与提交](../design/req-01-interaction-rules.md)。分层约束不变：inspector 只采集、rules 只判断、ai 只解释；新增规则 R9~R12 均为纯函数。

req#2 已采纳方案：[UI 重设计](../design/req-02-ui-redesign.md)。约束：只改 `apps/web` 的样式、布局与展示层派生计算，不改 `apps/server` 与 `packages/shared` 契约；令牌集中在 `styles.css`，页面改动按视图独立可回退。

req#3 承接方案：[UI 承接设计](../design/req-03-ui-continuation.md)。承接 req#2 剩余六个页面重排、概览四项修订复核与全站审计（req#2 的 `#8` 不可重开、`#9`/`#10`/`#11` 已撤销且不可恢复、需求已拆解完成）。约束与 req#2 相同：只改 `apps/web` 的样式、布局与栅格结构，不改 `apps/server` 与 `packages/shared` 契约，不引入第二套组件库；六个页面每页唯一 `h1`（`/inspections/:id` 为「巡检结果」、`/reports/:id` 为「巡检报告」、`/reports` 为「报告列表」），面包屑只表达上级层级；证据写入主目录 `reports/tests/req-3-ui-continuation/`。任务链 `#12`（概览修订收口）→ `#13`（列表组）→ `#14`（详情·报告组）→ `#15`（全站审计与 UI-SPEC 2.0 定稿），`#16` 为 req#2 收尾结算；单前端串行，`#13`–`#15` 在各自前置任务关闭前不得领取（引擎可能提前派发，需人工约束）。

## 分支、合并与发布
所选目录模式：`shared`。工作区约定、角色分工与交付顺序见 [项目协作约定](../../AGENTS.md)。需求、设计和技术文档在各自工作区随代码提交和合并；测试及技术调研报告在项目主目录 reports/ 中分类读写，项目主目录使用引擎注入的绝对路径，交接记录文档路径和提交 ID。

| 项目 | 默认约定与实际值 | 维护责任及更新时机 |
|---|---|---|
| 当前版本与基线 | 本地仓库分支 `main`，基线提交 `96069f7`（导入时的初始提交）；首轮版本号待用户确认；worktree 使用 release/<版本号>，首次从 main 建立 | 架构师提出版本建议，用户确认后登记版本、实际分支和基线提交；每次换版更新 |
| 任务分支命名 | 共享目录按串行写入约定协调分支；需要独立分支时使用 feature/<任务ID>-<模块>-<功能简述>、fix/<任务ID>-<问题简述> | 开发成员创建任务分支并在交付中登记，架构师维护命名约定 |
| 集成与发布分支 | 当前 `main` 承接授权发布；worktree 模式启用后由 release/<版本号> 集成 | 架构师维护集成分支及当前提交，发布执行者登记发布提交或标签 |
| 远端 | 当前仅本地仓库，未配置远端；新增远端由用户确认后登记 | 架构师记录实际远端名称与地址、同步方向、权威分支及本地/远端分叉处理方式，凭据使用安全存储引用 |
| 合并与发布负责人 | 合并由架构师承接；发布由项目负责人依据用户授权选定执行者 | 对应责任成员按当前花名册登记具体 profile，成员或授权变化时更新 |
| Git 异常处理 | 切换和合并前检查遗留改动、未完成操作及分支占用；归属确认后处理；合并对象绑定审查通过的准确提交 | 改动负责成员处理遗留状态，架构师协调同名分支、占用移交和远端分叉；新增提交及冲突解决变更补充审查，处理结果登记在任务记录 |
| 验证、冲突及清理记录 | 开发交付记录保存在对应任务日志；版本测试报告位于项目主目录 reports/tests/<release版本>/<日期>-req-<测试需求ID>/REPORT.md | 执行者在报告索引和任务记录登记报告绝对路径、结果与被测提交 ID；项目负责人关联需求和报告 |

版本切换时由架构师更新当前值，历史版本保留在 Git 历史及相关需求、任务记录中。技术信息缺失时由责任成员检查实际工程后补齐；需要用户决定的版本范围和发布事项，由项目负责人汇总明确问题，在用户确认后更新记录。

### 共享目录串行写入规则

- 修改 `packages/shared`、共享模板、演示靶站等被多方依赖的文件时，提交前先在本地执行 `npm run typecheck`（至少覆盖 `shared` 与 `server` 两个工作区），确认引用与导出完整；提交后在交接节点写明该批文件已到达目标状态，注明提交 ID 与文件清单。
- 开始写入前在任务节点或工作群消息中登记占用者与时段；同一时段其他成员不修改被占用的文件。验收方以“占用时段结束后的提交”作为快照边界，不以占用期内的半改工作树作为缺陷判断或通过结论的依据；占用期尚未结束而需要结论时，标注为未验证并待占用结束复验。

### 文档与报告单编辑人规则

同一文件同一时段只允许一个写入者；共享目录模式下尤其适用于 `docs/design/`、`docs/engineering/` 与报告目录里的汇总文件。规则如下：

- **报告正文唯一写者**：`reports/tests/<版本>/<日期>-req-<需求ID>/REPORT.md` 由交付该报告的成员独占写入。其他成员的意见以同目录独立文件落盘（`DIRECTIVE-*.md`、`SECTION-*.md`、`ARCHITECT-NOTE-*.md` 等），由写者决定是否合入正文；审查只读，不改正文。
- **最终稿指纹**：报告定稿时由写者生成 `evidence/REPORT.sha256.txt`，记录 sha256、字节数、章节目数与生成时间；审查节点与验收节点记录该指纹。指纹变化即视为新版本，旧结论作废，需重新核验。
- **设计文档单编辑人**：同一时段由一名架构师进程写入 `docs/design/`，写入前核对 `git status` 与文件 mtime，写入后立即回读；另一进程需要补充时先发消息，由当前写者落笔。
- **覆盖事故处置**：发现整文件被旧内容覆盖（内容变少、时间戳回退）时，先用 `git diff --numstat` 确认没有新增内容，再以 `HEAD` 版本恢复；不提交恢复前的半成内容，事故与恢复结果记入任务节点。
- **改共享配置的前置**：修改共享库中的项目配置前，先核现行 policy（如真实系统项目 `aiEnabled=false`），动作内回读并记录前后值；只比对“原值”而不比对现行政策即回恢，属错误处置。

### 单 profile 单写入者

**单 profile 单写入者**：同一 bot profile 同时只允许一个会话对共享工作区执行写操作（提交、冻结件、报告目录）；其余会话只读。写入权按“已产生交付提交的会话优先”指定，并由项目负责人或其授权人在任务节点/裁定文件中落定。发现两个会话同时写同一组文件时，后写方立即停手并把未提交改动交写入方，不得自行提交或回滚他人在途改动。

2026-11-23 当日因此发生三次实质事故：双重冻结副本（1620/1621/1624/1626/1635）并存、审查对象与提交字节不一致、提交误带他人未提交改动。

### 提交与引用校验

- **提交范围**：提交前用 `git status --short` 确认暂存范围，`git add` 只给本人负责的路径。共享目录存在并行会话时，工作区里可能同时有他人未提交的改动；整文件写入会覆盖他人段落，全量 `git add` 会把他人内容串进自己的提交。
- **提交后回读**：以 `git show HEAD:<path> | grep -c <本次新增的唯一锚点>` 与工作区同值确认内容已进入提交。仅观察工作区通过不代表已提交——并行会话可能在本进程写入后整文件重写。
- **引用可达性**：任何写入设计/工程文档、任务节点、报告或对用户说明的提交 ID，须同时满足 `git log --all --format='%h' | grep -c <短哈希>` 命中、`git merge-base --is-ancestor <哈希> <目标分支>` 成立。`git show <哈希>` 对已被 amend/rebase 且尚未回收的对象同样成功，不能作为可达性证据；本仓已多次因之以失效哈希写入记录（`1df4185`、节点 #52 的占位哈希、`98debba`）。发现记录中已有失效引用时，在同一记录标注有效值并告知引用方。
- **改写已引用提交**：仅在该提交未推送、无节点引用且为本人创建时 amend，并在同一轮把新哈希告知引用方；其余情况新增提交修正，不改写历史。

### 审查后提交的采信边界

审查通过的提交之后若有新提交，验收端点默认仍取被审提交；只有在同时满足下列条件时，架构师才可把后续提交采信为验收端点，并在验收记录中**逐字保留“该提交未经审查”的说明**：

1. **范围**：仅限 `scripts/**`、`docs/**` 等不改变运行时行为的文件；任何涉及 `apps/**`、`packages/**` 的提交一律不得用此口径，必须重新送审。
2. **性质**：必须为断言收紧、文案修正或文档补充——不得删除断言、不得放宽条件、不得降级为过渡判定、不得改变业务或渲染路径。
3. **取证**：架构师逐行核对 `git show <sha> -- <path>` 的 diff，并复跑受影响门禁确认计数不劣化，将两项结果写入节点。

此口径是例外，不得扩散为惯例；同一任务内不得连续两次以“仅补强”为由跳过审查。

**证据与被验提交的关系**：报告一律写“证据采于渲染路径末次变更的提交，端点此后仅文档/脚本收紧”，把事实与等效认定分开表述；不得写成“证据采于端点”。端点若含脚本收紧，须同时给出脚本提交 ID 与证据采集提交 ID。

## 开发与版本测试
本节维护测试流程约定。每轮实际测试的指令来源、需求 ID、范围、结果和报告路径统一登记在测试报告及任务记录中。
开发任务经自测、独立审查、合并及验收后关闭。整个 release 开发合并完成后，由用户发出测试指令，项目负责人创建独立测试需求，架构师拆解，测试员执行版本测试。登记测试指令来源、测试需求 ID、release 分支和被测提交、测试范围、报告路径及遗留问题。测试流程以报告交付为止，发现问题只记录报告；修复及复测等待用户后续明确指令，再创建相应需求。测试任务及需求按报告交付验收关闭，版本质量结论单独标注。版本测试结果作为发布依据。

开发与测试按轮次交替。用户依据测试报告发出修复指令后，新建开发需求并经过拆解、开发自测、审查、合并验收；下一轮测试由用户单独发令并新建测试需求。各轮需求关联上一轮报告及对应提交，保留完整追溯关系。

## 测试环境与资源清单
工作区服务端口、监听地址、浏览器调试端口及数据目录由引擎维护，通过项目成员的“工作区”入口配置，每次唤醒随“当前项目”JSON 注入。以下清单记录项目测试环境及身份权限；账号凭据使用安全存储引用。

测试环境、账号用途及凭据引用可由用户手动编辑，也可由用户通过项目对话指示 Bot 更新；Bot 根据授权同步文档与交接记录。

| 测试环境 | 账号用途/权限/凭据引用 | 占用人/时段 | 数据保留与交接说明 |
|---|---|---|---|
| 本机开发环境（`npm run dev`） | 无外部账号；后端 `127.0.0.1:3001`，前端 Vite 5173，数据库 `data/inspector.db` | 共享目录串行占用 | 验证后按需保留 `data/` 与 `storage/`，交接时说明 |
| 演示靶站（`node seed/mock-site/server.mjs`） | 演示账号 `demo` / `demo123`，只读巡检，含 7 类内置缺陷；端口 `MOCK_PORT` 默认 18003，本轮 `MOCK_BASE=http://127.0.0.1:18003` | 与开发环境配合使用 | 靶站数据可再生，可随时重建 |
| 真实内网系统（心吉康平台） | 专用测试账号，凭据引用 `.env` 的 AI/巡检配置，勿写入文档 | 用户授权时段 | 不修改生产数据；截图与证据保存到主目录 `reports/tests/` |

成员工作区资源由引擎维护：当前分配前端 18000、后端 18001、浏览器调试 18002，浏览器数据目录与测试数据目录位于 `F:\AI\.bot-group-resources\` 下按项目与工作区哈希命名的专用子目录。实际值以每次唤醒注入的“当前项目”JSON 为准，成员在其“工作区”入口调整。

### 共享实例归属与收尾纪律

多个任务并行时，隔离实例与共享实例同时运行是常态；停错进程会中断他人正在进行的验证。停任何进程前按下列四步核对，四项缺一即停手报备：

1. **先看父子链，再看端口**：用 `wmic process where "ProcessId=<pid>" get ProcessId,ParentProcessId,CommandLine` 结合 `ParentProcessId` 回溯，确认该 pid 是隔离实例的 `tsx`/`node` 子进程还是共享实例的父进程；端口监听只能证明“有人在听”，不能证明归属。
2. **按数据目录确认主人**：根据进程命令行里的 `DATA_DIR`/`STORAGE_DIR` 判断它读写哪套库。写仓内 `data/` 的是共享实例，写工作区 `test-data/…` 的是隔离实例；可辅以 `inspector.db-wal` 的 mtime 作为“正在被使用”的旁证。
3. **对照端口归属**：共享端口为后端 18001、前端 18000、浏览器调试 18002；其余端口（如 18071/18073 等隔离实例）由发起任务自管。自管实例可自行停止，共享端口上的实例不得由非授权成员停止或重启。
4. **共享实例的重启/停止须由项目负责人或其授权人执行**，其他成员先报备并等待窗口；操作后回读 `/api/health`（含 `db`、`ai`、`enhancement`）确认恢复，并把中断时段与影响范围写入任务节点。

**停/重启执行权**：共享实例（18000/18001/18002/18003）的启停执有权在项目负责人，执行可交由架构师（product-02）代办；其他成员一律“先报不先动”。启动方式固定为仓库根 + `PORT=18001 HOST=127.0.0.1 DATA_DIR=./data STORAGE_DIR=./storage AI_ENABLED=true AI_PROVIDER=deepseek`，由 `tsx` 拉起，不改为 `npm run dev`、不引入新的 PID 管理方式。

**启停报备**：共享端口（18000/18001/18002/18003）与隔离实例的任何启停，操作前须在协作话题报「owner + 原因 + 时刻」，操作后报 `/api/health` 回读（含 `status`、`db`、`ai`）与监听 PID；未报备而发生的变动一律按事故记录。

**事故记录（2026-11-24，两起同类，均不计为产品缺陷）**：

1. 10:09–10:11，阶段 B 收尾停止隔离实例时连带终止共享 18001 的 `tsx` 父进程，中断约 2 分钟；恢复后 `/api/health` 正常、`db=true`、AI 配置与增强开关默认值未变、`data/` 库仍为原库（WAL 证明）。
2. 10:5x，审查侧为删除自己的隔离测试库而按 PID 清理了一个 `tsx apps/server/src/index.ts` 进程，其子进程即共享 18001，中断约 1 分钟，随后按原参数恢复（回读 `status=ok`、`db=true`、`projects=5`，仍读仓内原库）。**根因经当事人更正**：删库失败并非服务占用，而是其 Python 会话保留了一个未 `close()` 的 `sqlite3.connect` 句柄——Windows 下文件句柄会一直拖住文件；`con.close()` 后删除立即成功。因此那次进程终止属于**误操作**，不是排查所需。

两起事故的共同根因与处置：`tsx` 会为同一实例拉起子进程，**启动时记录的父 PID 与 `netstat` 显示的监听 PID 不同**，按 PID 直接终止进程树会连带杀掉共享实例。据此补充：

1. **删除测试库/目录前先关闭连接**：Python 使用 `with sqlite3.connect(...)` 或显式 `con.close()`；Windows 上未关闭的句柄会让目录与文件“删不掉”，此时应查自身进程的句柄而不是猜服务占用。
2. **禁止用 `taskkill /T` 处理 `tsx` 进程链**；必须终止时用 `taskkill /PID <pid>`（不带 `/T`）并先完成本节四步核对。
3. **终止前核 `CommandLine`**：包含 `DATA_DIR=./data` 或 `PORT=18001` 的进程一律不得操作；搞不清归属就先报备。
4. **PID 双写**：记录须同时写父 PID（`tsx`/`node` 宿主）与监听子 PID（`netstat` LISTENING）并注明角色。当前事实见下方“共享实例恢复入口”块的实测值；此前记录的若干组（父 `110744`/子 `121300`、子 `98456`/父 `116788`、父 `119928`/子 `119048`、父 `23208`）均已失效，仅作历史留档。
5. **重启后回读三项才算恢复**：`/api/health`（`status`/`db`/`ai`）、`/api/projects` 条目数（确认仍读仓内原库）、监听 PID。
6. **启动方式必须脱离会话**：`terminal(background=True)` 或绑定终端的会话进程会随会话回收而消失——曾据此误判“已恢复”（回读通过后进程随即死亡）。重启须用独立于会话的方式（如 `Start-Process -WindowStyle Hidden` 拉起、或服务/计划任务），并以“启动后 + ≥5 分钟”两次探活作为恢复判据。

**共享实例恢复入口（固定路径，不入 Git）**：

- 启动：`F:\AI\UIInspectorAI\reports\ops\start-backend-18001.ps1`
  `powershell -NoProfile -ExecutionPolicy Bypass -File "F:\AI\UIInspectorAI\reports\ops\start-backend-18001.ps1"`
- 停止：`F:\AI\UIInspectorAI\reports\ops\stop-backend-18001.ps1`（四道安全门：G1 打印监听子与其父的 `CommandLine`；G2 命令行必须为本仓 `apps/server/src/index.ts` 且路径含 `UIInspectorAI`，否则 `REFUSE` 并 `exit 1`；G3 父进程除监听子外仍有存活子进程则 `REFUSE`；G4 同端口 `GET /api/health` 必须返回 `ok:true` 且 `db:true` 才继续（服务活着不等于读的是我们的库）；通过后先子后父 `Stop-Process`，最后打印 `FREED`）
  - 说明：`DATA_DIR`/`PORT` 以环境变量注入，**不出现在 `CommandLine` 中**，因此身份判定用“命令行入口文件 + 仓库路径 + health 探针”三要素，而非匹配环境变量字符串。
  - 2026-11-24 门禁实测：伪实例（另一端口上的非本仓进程）→ 打印双方 `CommandLine`、输出 `REFUSE: not the shared instance`、`exit 1`、进程未被终止；正常实例 → health 探针通过、`child/parent` 打印、`FREED`。
- 脚本内容要点：`PORT=18001`、`HOST=127.0.0.1`、`DATA_DIR=./data`、`STORAGE_DIR=./storage`、`AI_ENABLED=true`、`AI_PROVIDER=deepseek`；`CONFIG_SECRET` 与 `AI_API_KEY` 来自仓根 `.env`（脚本不写死凭据）；工作目录固定仓库根；stdout 追加 `logs-18001-restart.log`、stderr 写 `logs-18001-restart.err.log`。
- **此入口仅用于共享实例 18001，不得复用于隔离实例**；隔离实例由发起任务用自有端口与自有数据目录启动。
- 2026-11-24 实测（两次探活均达标）：用该入口停止旧进程（`child=90392 parent=4884` → `FREED`）→ 启动 → **快照 1（11:18:44）** `uptimeSec=45`、`status=ok`、`db=true`；**快照 2（11:24:14）** `uptimeSec=375`、`status=ok`、`db=true`、`ai=deepseek`、`projects=5`、**监听子 PID 始终为 `112216` 未变** → 判定脱离会话且持续存活 ≥6 分钟。当前 PID 双写：父 `36528`（`node.exe` 宿主）/ 监听子 `112216`。**不用批处理 `.cmd` 作入口**：`start /b` 拉起的子进程会随其宿主 cmd 退出而终止，实测曾导致“启动无报错但端口未监听”。

**已知缺口：无存活监控（不引入自动重启）**。共享实例目前没有 watchdog 或自动拉起，进程死亡不会自愈。处置口径：

- **不引入自动重启**：自动拉起会把“为何死”掩盖成“一直活着”，本日已发生三次实例中断，再掩盖一次将无法定位根因。
- **探活前置**：任何对外演示、关键验证、发版动作，开始前 **60 秒内**探活一次并保存 `/api/health` 快照（含 `uptimeSec`，据此可判断是否被重启过）；探活失败则不得开始。
- **人工值守**：演示当日由项目负责人值守 18001；架构师保留重启执行权（授权来源：项目负责人 2026-11-24）。

上述为**已知缺口声明**，不得表述为“已监控”。

## 凭据与敏感信息约束

- 仓库、文档、任务节点与协作消息中不得出现账号、密码、令牌、内网地址等明文；测试脚本通过环境变量或安全存储引用取值，缺参时启动即报错退出，不得回退到内置默认值。
- 外部系统的地址与端口从环境变量注入（如 `REAL_BASE`、`SMOKE_BASE`、`MOCK_BASE`），不得写死在源码、脚本参数或文档示例中。
- 真实系统巡检只读；截图与报告只保存到主目录 `reports/tests/`（已被 `.gitignore` 排除，随项目备份）；对外展示的材料须对姓名、手机号、病历号等业务字段打码。
- 巡检运行数据目录（`data-eval/`、`storage-eval/`、`.tmp/`、`test-data/`）不入库：根 `.gitignore` 已显式排除（2026-11-23 添加）。这类目录含数据库副本（可能含加密凭据）与真实页面截图，因此提交一律使用显式路径 `git add <file>`，禁止 `git add -A`、`git add .`。
- 评估与取证用的仓库内运行目录在任务收尾时删除；需保留的证据先迁入主目录 `reports/tests/`（`reports/.gitignore` 为 `*`，不入库），再出报告。
- 已知事件（2026-11-23 记录，不含具体值）：`scripts/smoke-real-system.mjs` 曾将真实系统的登录账号与密码明文写入源码，且该写法自建仓初始提交起存在于版本历史。处置分工：req#4 的 R1 负责改为环境注入并清除工作树与后续提交中的明文，验收以 `git grep` 无明文为准；历史暴露与账号处置（轮换或历史重写）由项目负责人与用户决定，在决定前将该凭据视为已泄露。

## 本地验证与目录联接

临时干净检出使用 `git worktree add --detach <路径> <提交>`；依赖复用可把主目录的 `node_modules` 以目录联接（junction）挂到检出目录。

- 解除联接必须用 `cmd //c rmdir <junction>` 逐个删除，或先解除联接再 `git worktree remove --force`。
- 禁止对含联接的目录执行 `rm -rf` 或其他递归删除：删除操作会跟随联接进入目标目录，清空主工作区依赖。
- 删除后先核对主目录依赖完整性（如 `ls node_modules/vue/package.json`、`ls apps/server/node_modules/better-sqlite3/package.json`），再继续验证；缺失时用 `npm install --ignore-scripts` 恢复，并用内存库建表/插入/查询自检原生绑定。依赖恢复后必须复跑 `npm run typecheck`、`npm run build`、`npm run test` 全量回归，内存库自检不计为回归。
- worktree 的创建与清理命令一律使用 `C:/`、`F:/` 原生正斜杠路径；MSYS 风格路径（如 `/f/...`）传给原生 git 会被拼成 `F:\f\...`，产生带重复前缀的空壳检出。删除前先用 `git status` 确认该检出干净；只剩空目录链时用 `rmdir -p` 逐层删除，删完执行 `git worktree prune`，再用 `git worktree list` 确认只剩预期条目。误落目录不得按仓库删除：目录改名或残留 `.git` 都可能使其被识别为独立仓库。

## codegraph 配置
建议用户启用代码索引和工程知识图谱，供符号定位、调用关系与变更影响分析使用。安装与启用由用户选择，命令按实际工具版本核对后填写。

| 启用状态 | 工具版本 | 初始化命令 | 更新命令 | 查询命令 | 最近索引提交/时间/结果 |
|---|---|---|---|---|---|
| 待用户选择 | 待配置 | 待配置 | 待配置 | 待配置 | 待建立 |

## 交付检查
维护当前设计与 [踩坑记录](../PITFALLS.md)，Git 保存需求、设计、技术文档与可复用测试索引的变更历史。测试及技术调研报告、被测提交 ID、实际验证条件和未覆盖风险记录到主目录 reports 相应分类及任务记录。
