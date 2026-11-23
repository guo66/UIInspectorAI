# req#4 真实系统 8 页对照巡检：自动巡检基线与提效证据

版本：1.0。状态：已确认待实施。维护者：架构师。适用需求：req#4《真实系统 8 页对照巡检：自动巡检基线与提效证据》（`source_ref` thread_id=2、message_id=206；用户 2026-11-23 13:07 决定「按 B 走，这 8 页可以」）。

本文定义 req#4 的基线口径、只读边界、凭据与脱敏处理、任务拆分与验收依据。需求正文（8 页范围、只读、≥6 页、11/25 出证）为前提，本文只补充实现约束与裁定。

## 1 目标与交付物

在一轮不改变业务数据的巡检中，对真实系统同一项目的 8 个只读页产出可复现的自动巡检基线，并与人工走查做同口径对照，用于回答「自动巡检替代人工走查省了多少、发现了什么」。

| 交付物 | 内容 | 位置 |
| --- | --- | --- |
| 基线数据 | 逐页与总耗时、HTTP 状态、规则命中、Console/Network 摘要 | `reports/tests/req-4-real-system-baseline/` |
| 页面证据 | 8 页（降级时 ≥6 页）脱敏截图 + DOM 摘要 + 命中明细 | 同上 `evidence/` |
| 对照表 | 人工走查耗时/问题数 vs 自动巡检耗时/命中数，含误报分诊 | 同上 `EVIDENCE.md` 主体表 |
| 结论摘要 | 覆盖页数、命中分布、误报率、已知限制、未验证项 | 同上 |

## 2 已验证事实（本轮设计依据，非假设）

| # | 事实 | 证据（2026-11-23 实测） |
| --- | --- | --- |
| F1 | 原环境服务可达，但**登录流程阻塞** | `curl http://<内网主机>:8000/` → 200，0.14s；`/login` → 200，0.065s。登录卡在「选机构」步骤（无可选机构值），单页复跑无法完成 → 已由用户 2026-11-23 13:23 给出新内网测试环境，处置见附录 B |
| F2 | 8 页路由均为 hash 路由，实际地址 `/login#<path>` | 前端路由清单由 `umi.js` 静态解析，82 条，`reports/research/2026-11-23-real-system-routes.md` |
| F3 | **8 页项目已存在且已配齐**，无需新建 | 平台库 `data/inspector.db` 项目 `dd5a67d8-653e-43b6-a9d4-9291b13de7a4`（2026-11-11 创建），`routes` 字段含全部 8 页；`data-eval/inspector.db` 同记录 |
| F4 | 现有巡检从未跑满 8 页 | 该项目 2 次巡检 `total_pages=1`（均为「工作台」，success / 0 异常），8 页全量属首次执行 |
| F5 | 项目凭据在平台侧为密文存储 | `projects.password_enc` 长度 57，格式 `v1.<iv>.<tag>.<cipher>`，AES-256-GCM，密钥取 `CONFIG_SECRET`（`apps/server/src/lib/crypto.ts`） |
| F6 | 后端已具备本次所需采集能力 | `apps/server/src/modules/inspector/runner.ts` 逐页落 `httpStatus`/`loadMs`/`screenshot`/`consoleLog`/`networkLog`/`domSummary`，失败页不停任务 |
| F7 | 白名单已放行真实系统 | `GET 127.0.0.1:18001/api/health` → `allowedHosts=["127.0.0.1","localhost","<内网主机>"]`，`browser={msedge,headless:true}`，`ai.provider=deepseek` 且已配置 Key |
| F8 | 该项目默认不执行任何点击步骤 | `interaction_config=null`，仓储层对未配置项目返回 `{version:1,submitEnabled:false,steps:[]}`（req#1 T2 证据），`api_expectations=null` → 交互与接口断言规则空转 |
| F9 | 项目视觉比对无基线，自动跳过 | `visual_config=null`、无 `visual-baselines/<projectId>/` 记录 → 视觉环节降级 `skipped`，不影响页面结果 |
| F10 | 文本脱敏能力已存在 | `apps/server/src/lib/redact.ts` 覆盖 `password/token/secret/authorization` 与 URL 查询参数 |

## 3 待验证假设与失败处置

| # | 假设 | 验证方式（T1 预检） | 不成立时处置 |
| --- | --- | --- | --- |
| A1 | 单浏览器上下文连续 load 8 个 hash 地址，登录态与机构选择（`REAL_ORG` 指定的机构）在整页 reload 后保持 | 在新环境（附录 B）逐页 `goto` 后断言 `successSelector` 文本与表格行数 > 0 | 每页前重放 `postLoginClicks`（机构选择 + 确认），记录为必要登录步骤；仍失败则该页判不可达并替换。原环境已在选机构步骤阻塞，预检与实跑一律在新环境执行 |
| A2 | 8 页对当前测试身份可见（菜单权限内） | 逐页取 `domSummary.title` 与首屏表格行数 | 记录「权限不可见」，按 §6.3 替换候选补齐到 ≥6 页 |
| A3 | 真实系统噪声（第三方脚本报错、必现 `favicon` 404、埋点失败）不会占满规则命中 | 预检同时导出 `consoleLog`/`networkLog` 原始条目分类 | 命中按 §6.4 分诊，噪声类计入「误报/噪声」基准，不改规则（本轮不调规则主线） |
| A4 | 登录流程两次点击（选机构、确认）的请求为会话/机构切换，不写业务数据 | 预检时抓取这两次点击触发的请求方法与路径 | 若为业务写请求，立即停止并在话题升级，交项目负责人决定是否继续 |
| A5 | 8 页单轮耗时在可接受范围（预计 3–6 分钟） | T2 实跑记录 | 超 15 分钟按页超时降级，记录超时页 |

## 4 只读边界与唯一例外

本轮不得对真实系统产生业务数据变更，因此：

1. 不配置、不启用任何交互步骤：`interactionConfig.steps` 必须为空、`submitEnabled=false`。**不得**为了验证表单而点击「新增/保存/删除/导出/停用」类控件。
2. 巡检只用 `GET` 导航与首屏渲染，不提交筛选表单、不翻页触发写接口。
3. **唯一例外：登录流程**。`loginConfig.postLoginClicks` 含 `text=2.5.1机构` 与确认按钮，属登录必需交互，已实测（2026-11-11）可用。该步骤由 A4 验证其请求性质并在证据中单列「登录期请求」，不计入业务只读范围。
4. 不修改真实系统的任何配置、字典、机构与账号；不在真实系统上新建测试数据。
5. 若发现需要写操作才能进入的页面，该页判不可达，走 §6.3 替换，不做变通。

## 5 凭据与数据脱敏

### 5.1 凭据

| 项 | 裁定 |
| --- | --- |
| 存储 | 使用平台已有的加密项目凭据（F5），不新增凭据文件、不向用户另索凭据 |
| 脚本 | `scripts/smoke-real-system.mjs` 当前在源码中硬编码该账号与密码字面量（首次导入提交 `96069f7` 即存在）。T1 必须改为从环境变量读取（`REAL_USER`/`REAL_PASS`，地址取 `REAL_BASE`），缺失即报错退出，禁止内置默认值；脚本报告与日志不得回显取值 |
| 仓库/文档/报告 | 不得出现账号明文、Cookie、Token、`password_enc` 密文片段 |
| 已知限制 | 明文已存在于初始导入提交 `96069f7` 的历史中。改写共享历史需项目授权，本轮不做。**是否轮换该测试账号密码由用户决定**，架构师在报告中登记为遗留风险 |
| 运行环境 | `.env`（含 `CONFIG_SECRET`、`AI_API_KEY`）已在 `.gitignore`；文档只引用变量名，不记录取值。`CONFIG_SECRET` 若为默认值 `dev-insecure-...`，T1 须在交付记录中标注「开发默认密钥，不得用于生产」 |

### 5.2 脱敏

分两级，均不修改库内原始截图（原图仅内部留存，对外交付用脱敏副本）：

1. **文本级**：Console/Network 证据沿用 `redact.ts`；T2 补充手机号（`1[3-9]\d{9}`）、身份证（`\d{17}[\dXx]`）、邮箱模式，命中即替换为 `***`。姓名不做正则替换（不可靠），改由列遮罩处理。
2. **截图级**：新增 `scripts/desensitize-evidence.mjs`，用 Playwright 打开同一页面、注入遮罩样式（`filter: blur(8px)`）后对证据副本重截，遮罩后移除。遮罩规则放 `scripts/mask-rules/real-system.json`，按路由声明选择器（如表格姓名列 `td:nth-child(n)`、顶栏账号名）。

   实现约束：每页遮罩命中数必须 > 0 并记入证据；任一页为 0 则该页判「未脱敏」，**不得**进入交付包，改由人工裁切并登记。这样避免「规则失效 → 截图静默泄露」。

   备选方案与取舍：①给采集器加 `maskSelectors` 字段需 `projects` 表迁移，与 req#1 迁移链并行有冲突风险，弃用；②引入 `sharp` 做像素级后处理需新依赖，弃用。采用的重截方案代价是每页二次访问（只读，可接受），并记录重截时间与原巡检时间的偏差。

## 6 基线口径

### 6.1 逐页指标

| 指标 | 定义 | 来源 |
| --- | --- | --- |
| 页面就绪耗时 `loadMs` | `goto` 开始 → `networkidle`（≤5s 硬上限）→ `PAGE_SETTLE_MS`(800ms) → XHR/fetch 响应体结算（≤2s）。**是复合就绪耗时，不是纯网络耗时** | `page_results.load_ms` |
| HTTP 状态 | 主文档响应码 | `page_results.http_status` |
| 规则命中 | 该页 `issues` 条数，按 `type`/`severity` 分组 | `issues` 表 |
| Console 摘要 | 条目总数、`error` 级条数、前 3 条样例（脱敏） | `page_results.console_log` |
| Network 摘要 | 请求总数、非 2xx/失败数、慢请求（>1s）条数 | `page_results.network_log` |
| 证据 | 脱敏截图 + `snapshot` DOM | `storage/screenshots/…`、`storage/snapshots/…` |

### 6.2 整体指标

- 单轮总耗时 = `inspection.finished_at - started_at`（含登录）。
- 登录耗时：脚本单独打点（现仅落日志），写入证据表。
- 覆盖页数 = `total_pages`；通过页数 = `passed_pages`。

### 6.3 页不可达与替换

判定不可达：登录态正常但出现 `goto` 超时、`http_status ≥ 400`、或首屏无实质内容（`domSummary.nodeCount < 50` 或正文 < 80 字），且 A1/A2 处置后仍失败。

替换候选（同域只读列表页，按顺序取用，取满即止）：`/surveymanage` 问卷管理、`/screeningpatientmanage` 筛查患者管理、`/role` 角色管理、`/department` 组织架构、`/operatorlog` 操作日志、`/weeklyreport` 健康报告、`/reportview` 数据报表、`/welcome` 欢迎页。

规则：每个替换记录「原页、替换页、原因、证据」；实际覆盖不得少于 6 页；不足 6 页时任务标受阻并在话题升级，不得用「重复访问同一页」凑数。

### 6.4 命中分诊

每条命中标注一档，写入对照表：

| 档位 | 判定依据 |
| --- | --- |
| 真实缺陷 | 影响主流程或用户可见（如接口 5xx、列表空白、控件不可点） |
| 规则误报 | 真实系统正常行为被规则判为异常（如字体加载失败导致的对比度误判） |
| 噪声 | 第三方脚本、埋点、favicon、浏览器扩展类，与业务无关 |

误报率 = （误报 + 噪声）/ 命中总数，作为下一轮规则调优的输入，本轮不改规则。

### 6.5 人工对照口径

对照表固定列：

| 页面 | 人工走查耗时(s) | 人工发现问题数 | 自动巡检耗时(s) | 规则命中 | 真实缺陷 | 误报+噪声 | 脱敏截图 |
| --- | --- | --- | --- | --- | --- | --- | --- |

人工列由用户按项目负责人提供的模板记录；未提供时填「未采集」并在报告「未验证项」中声明，**不得**估算或代填。口径差异（人工含阅读与截图、自动为复合就绪耗时）在表下注明，比率一律标注为「同口径近似」。

## 7 任务拆分、依赖与排期

| ID | 任务 | 前置 | 第一个接手 | 计划完成 | 流程 |
| --- | --- | --- | --- | --- | --- |
| `#R1` | R1 凭据外置、8 页配置复核与逐页只读预检 | 无 | dev-05 | 11/23 16:00 前 | 开发自测 → 审查 → 合并 → 验收 |
| `#R2` | R2 8 页基线巡检、脱敏证据包与人工对照表 | `#R1` | dev-05 | 11/24 全天跑，11/25 10:00 前交付 | 同上 |

时点门（硬）：

| 时点 | 要求 |
| --- | --- |
| 11/23 16:00 | R1 交付：凭据已外置、8 页预检表、遮罩规则草案、可达页清单 |
| 11/24 18:00 | R2 首轮跑通；未跑通则转为「≥6 页快报」口径，11/25 上午出报 |
| 11/25 10:00 | R2 证据包与对照表交付 |
| 11/25 17:00 前 | 审查（product-03）→ 合并与验收（product-02） |

R1/R2 由同一执行者承接（凭据、环境与预检结论不交接）。dev-04 为备选：dev-05 被 req#1 占用超过 4 小时或不可用时替换，由项目负责人在话题确认后改派。审查 product-03；合并与验收 product-02；两者 done 后由项目负责人关闭需求。

## 8 资源占用与优先级

| 项 | 安排 |
| --- | --- |
| 后端 | 工作区共享单实例 `127.0.0.1:18001`，巡检期间独占；起止时间在话题申明，跑完释放，不留长驻进程 |
| 前端 | 本轮不需要 18000（证据取自平台 API 与存储文件），不启前端 |
| 浏览器 | 巡检用 `BROWSER_CHANNEL=msedge`、`HEADLESS=true`，不占用工作区浏览器调试端口 18002 |
| 数据库 | 平台库记录本轮项目与巡检；证据只写 `reports/`（已 gitignore）与 `storage/`，不动业务库 |
| 与 req#1 的优先级 | **冲突时先保 req#1 T6/T7/T8 终验**。req#4 不占前端（ui-01 已被 req#3 占满至 11/27），仅用后端执行窗口；同一时段只允许一名执行者写文件 |
| 降级顺序 | 先降「8 页 → ≥6 页」，再降「AI 诊断 → 关闭」，最后才降「出证日期」，且须项目负责人确认 |

**AI 诊断默认关闭**（本轮）：`AI_PROVIDER=deepseek` 且已配置 Key，启用会把真实系统的 DOM 片段、Console 文本发往外部接口。本轮出的是规则命中与效率基线，不需要 AI 根因；如需 AI 证据，另取脱敏样本单列。该项属用户可见的合规口径，登记为待确认事项（默认值即上述关闭方案）。

## 9 验收依据

需求验收在 release 分支核对以下可验证项：

| # | 验收项 | 判据 | 证据 |
| --- | --- | --- | --- |
| 1 | 一轮完整巡检 | 同一项目一次巡检 `total_pages = routes 数`，`status ∈ {success, partial}` | `/api/inspections/:id` 返回 + 进度日志 |
| 2 | 覆盖 ≥6 页 | 通过页数 ≥ 6；不足时附替换记录与受阻说明 | 逐页结果表 |
| 3 | 逐页与总耗时 | 8 页（或实际页）`loadMs` 与整轮总耗时、登录耗时齐全 | EVIDENCE 表 |
| 4 | 规则命中与分诊 | 每条命中带档位（真实缺陷/误报/噪声），误报率有算式 | EVIDENCE 表 |
| 5 | Console/Network 摘要 | 每页条目数、错误数、失败请求数、慢请求数 | 同上 |
| 6 | 脱敏截图 | 每页交付图均已遮罩且遮罩命中数 > 0；仓库/报告无账号明文、无患者姓名与手机号原值 | 交付包抽查 + `grep` 记录 |
| 7 | 只读 | 无交互步骤执行记录（`interactionLog` 为空或仅 `globally_disabled`）；真实系统无新增数据（T2 记录巡检前后同页行数对比） | `page_results.interaction_log`、行数对比 |
| 8 | 对照表 | 固定列齐全；人工列缺失时标注「未采集」，无估算值 | EVIDENCE 表 |
| 9 | 可复现 | 脚本与命令写入 `scripts/TEST_INDEX.md`，凭据从环境变量注入，命令不含明文 | TEST_INDEX 条目 |
| 10 | 文档与索引 | 本文、`docs/design/README.md`、`docs/requirements/README.md` 索引行随任务提交 | 提交 ID |

## 10 风险与待决

| # | 风险 | 影响 | 处置 |
| --- | --- | --- | --- |
| P1 | 单上下文 hash 导航丢失机构选择（A1） | 部分页空白，覆盖不足 | 每页重放登录点击；或按页重建上下文（耗时上升） |
| P2 | 测试身份权限不足，8 页部分不可见 | 覆盖下降 | 替换候选补齐 ≥6 页并记录 |
| P3 | 真实系统噪声导致命中爆炸 | 对照表可读性差、误报率失真 | 分诊三档 + 按规则分组聚合，不改规则 |
| P4 | 明文凭据已在历史提交 `96069f7` | 合规风险 | 本轮不改写历史；建议用户轮换测试账号密码，报告登记遗留 |
| P5 | 共享后端被外部重启（req#1 T2 曾发生，PID 被替换） | 巡检中断、残留项目 | 跑前核对 `uptimeSec` 与 PID，跑中被替换则重跑并记录 |
| P6 | 视觉比对与请求体结算使 `loadMs` 偏大 | 与人工口径差异被误读 | 口径在 §6.1/§6.5 明示，比率标「近似」 |
| P7 | `CONFIG_SECRET` 为默认值 | 密文可被解密 | 交付记录标注，不得用于生产 |

待确认（默认值已定，用户/负责人可改）：

1. 真实系统测试账号是否轮换（默认：不轮换，登记风险）。
2. 本轮是否产出 AI 根因（默认：关闭）。
3. 人工走查数据提供时点（默认：11/24 18:00 前，缺失则对照表标注「未采集」）。

## 附录 A 任务拆解载荷（task_create 用）

> 方案文档：`docs/design/req-04-real-system-baseline.md`，提交 ID 见任务节点记录。

### A.1 `#R1` R1 凭据外置、8 页配置复核与逐页只读预检

- **description**：移除 `scripts/smoke-real-system.mjs` 中的账号密码字面量，改为 `REAL_USER`/`REAL_PASS`/`REAL_BASE`/`REAL_ORG` 环境变量注入，缺失即报错退出；目标环境为附录 B 的内网测试环境（HTTPS 8443），先落地三项连带：`.env` 的 `ALLOWED_HOSTS` 追加新主机名、项目 `dd5a67d8-653e-43b6-a9d4-9291b13de7a4` 切换 `baseUrl` 与机构配置、HTTPS 自签证书处理（`ignoreHTTPSErrors` 或 `NODE_EXTRA_CA_CERTS`）；复核 8 页路由配置与真实路由清单一致（`/login#<path>`），不重建 routes；逐页只读预检 8 页，产出可达性表、登录期请求清单（选机构/确认两次点击的请求方法与路径）、每页敏感列选择器草案，写入 `scripts/mask-rules/real-system.json`；确认该项目 `interactionConfig.steps` 为空、`submitEnabled=false`、`aiEnabled=false`。不启动业务写操作。交付：`reports/tests/req-4-real-system-baseline/EVIDENCE.md` 的「R1 预检」章节 + `evidence/` 原始输出。
- **design_basis**：`docs/design/req-04-real-system-baseline.md` §2（F3/F5/F8）、§3（A1–A5）、§4、§5.1、§6.3。
- **acceptance_criteria**：1) 真实系统脚本无凭据字面量（`grep -nE 'username: *[^,)]|password: *[^,)]' scripts/smoke-real-system.mjs scripts/rerun-real-system.mjs` 无命中；模拟靶站脚本不受此限），且缺少 `REAL_USER`/`REAL_PASS` 时以非零码退出；2) 8 页逐页预检表齐全（可达/不可达、标题、首屏行数、失败原因）；3) 登录两次点击的请求方法与路径有记录，且不含业务写请求，或已升级；4) 遮罩规则文件存在且每页至少 1 条选择器，对可达页验证命中数 > 0；5) 交互与接口断言配置确认为空（附 API 读取结果）；6) `ALLOWED_HOSTS`、`baseUrl`、`REAL_ORG` 三项连带落地并有读取证据（`/api/health` 的 `allowedHosts` 与项目 API 返回）；7) `scripts/TEST_INDEX.md` 登记新命令与环境变量。
- **prerequisites**：`[]`
- **next_bot**：dev-05

### A.2 `#R2` R2 8 页基线巡检、脱敏证据包与人工对照表

- **description**：在 18001 共享后端上以「只读、无交互步骤、AI 关闭」口径对 8 页跑一轮完整巡检，独占窗口并在话题申明起止时间；记录逐页 `loadMs`/HTTP/规则命中/Console 与 Network 摘要、整轮总耗时与登录耗时；对命中按「真实缺陷/规则误报/噪声」分诊并给出误报率；用 `scripts/desensitize-evidence.mjs` + `scripts/mask-rules/real-system.json` 产出脱敏截图（每页遮罩命中数 > 0），原图仅内部留存；填写固定列对照表（人工列缺失标「未采集」）；记录巡检前后同一页行数对比以证明未产生业务数据。不可达页按 §6.3 替换，覆盖不少于 6 页。交付 `reports/tests/req-4-real-system-baseline/EVIDENCE.md` 与 `evidence/`，报告绑定被测 release 提交 ID。
- **design_basis**：`docs/design/req-04-real-system-baseline.md` §1、§5.2、§6.1–§6.5、§8、§9。
- **acceptance_criteria**：同 §9 第 1–9 项；补充：1) 整轮 `status` 为 `success` 或 `partial` 且通过页 ≥ 6；2) 交付包每页截图遮罩命中数 > 0，抽查无患者姓名/手机号原值；3) 对照表固定列齐全且无估算值；4) 巡检窗口起止与释放结果记录在任务节点。
- **prerequisites**：`["#R1"]`
- **next_bot**：dev-05

## 附录 B 环境变更与连带项（2026-11-23 13:23 用户提供新测试环境）

> 本节在附录 A 之后追加，编号独立于正文；正文 §2 F1 与 §3 A1 引用本节。

原环境 `http://<内网主机>:8000` 的登录卡在「选机构」步骤（无可选机构值），单页复跑无法完成。用户 2026-11-23 13:23 给出新测试环境：

| 项 | 说明 | 注入方式 |
| --- | --- | --- |
| 服务地址 | 内网测试环境，HTTPS，8443 端口；主机名不写入仓库 | `REAL_BASE` |
| 机构 | 机构名以 `REAL_ORG` 注入（选中该机构后进入系统） | `REAL_ORG` |
| 账号 | 与原环境同一只读测试账号 | `REAL_USER` / `REAL_PASS` 或安全存储引用 |

口径：报告、节点与对外材料统一写「内网测试环境、非生产」，不得出现主机名、端口与机构名原值。

连带三项（缺一即白跑一轮）：

1. **ALLOWED_HOSTS**：`.env` 已含新主机（2026-11-23 13:45 实测命中），但运行中后端 `GET /api/health` 的 `allowedHosts` 仍为旧三项，说明改动未加载 → 须重启后端并回读确认，不改代码默认值。
2. **HTTPS 8443**：实测 `ssl_verify_result=0`（证书可正常校验，非自签），无需 `ignoreHTTPSErrors` 或 `NODE_EXTRA_CA_CERTS`；`classifyFailure` 的证书分支保留作兜底。导航失败必须区分三类原因：证书/握手错误、连接不可达、登录判据未满足。
3. **项目 baseUrl 切换**：项目 `dd5a67d8-…` 已配齐 8 页 routes（§2 F3），本次只切换 baseUrl 与机构配置，不重建 routes。

阻塞口径：本需求此前阻塞于「登录判据与环境未定」，新环境给出即解除该阻塞条件；解除以 ALLOWED_HOSTS、baseUrl、REAL_ORG 三项落地为准，不再等待用户输入。若 14:00 仍无可执行进展，由架构师改派接手人，且不派给正在返修 T5 的后端成员。

### B.1 放行判据与降级措辞（2026-11-23 13:45 实测）

| 项 | 实测结果 | 结论 |
| --- | --- | --- |
| 新环境可达性 | `https://<新主机>:8443/` → 200，0.07s；`ssl_verify_result=0` | 证书可正常校验（非自签）；不需要 `ignoreHTTPSErrors`/`NODE_EXTRA_CA_CERTS` |
| DNS | 解析到内网 `192.168.x` 地址 | 与旧环境同链路，走内网 |
| `.env` 变量 | `REAL_BASE`/`REAL_USER`/`REAL_PASS`/`REAL_ORG` 均 0 条；`ALLOWED_HOSTS` 已含新主机 | 只缺 4 个 `REAL_*`，白名单无需再改 |
| 运行中后端 | `/api/health` 的 `allowedHosts` 仍为旧三项 | 白名单未加载，**必须重启后端**后才可巡检 |
| 凭据注入方式 | 加载器支持 `REAL_USER_REF=<仓外 JSON>`，且拒绝指向仓库内路径 | 优先 `REAL_USER_REF`（更贴合「安全存储引用」），次选 `.env` 的 `REAL_USER`/`REAL_PASS` |

放行三条判据（全绿才放 dev-05 跑，任一不满足按 B 执行）：

1. `grep -cE "^(REAL_BASE|REAL_USER|REAL_PASS|REAL_ORG)=" .env` 结果为 4（或 `REAL_USER_REF` 指向仓外文件替代账号密码两项）。
2. 重启后端后 `GET /api/health` 的 `allowedHosts` 含新主机。
3. 单页试跑 ≤2 分钟成功：`real-system-8pages.mjs --pages 工作台` 返回 `status=success`、`httpStatus=200`、`issueCount` 有值。

B 方案（截止时点无回执）的统一措辞：报告与任务节点写「**未取得新环境证据：`REAL_BASE`/`REAL_USER`/`REAL_PASS`/`REAL_ORG` 未注入，运行中后端白名单未包含新主机**」，交付物为「脚本与文档就绪证据 + 旧环境登录阻塞复现（带 `REAL_ORG` 时 `waitForSelector` 15s 超时；不带时 `successSelector` 未命中、0 页面）」；R2 的覆盖页数与人工对照列标「未采集」，**不得**以旧环境数据替代或估算。

### B.2 #17 复审与受限验收口径（2026-11-23 13:53，架构师）

1. **复审只验两项**：B2（环境注入后补跑验收 4 与 8）+ `5fa58c6` 提交范围标注；不重开 B1（`EVIDENCE.md:26` 已改占位符，报告目录重扫 0 命中，`reports/.gitignore` 为 `*`、该路径 `git log --all` 0 条）。
2. **`5fa58c6` 处置：保留提交，不改写历史。** 范围标注须写明「另含 #13 在途内容 **4 个** `apps/web/**` 文件（`src/styles.css` 182+/3−、`views/Projects.vue` 96+/59−、`views/Inspections.vue` 104+/54−、`views/Issues.vue` 195+/109−）与 `scripts/capture-ui.mjs` 79+/8−」。注意：`apps/web` 下是 **4 个**文件，第 5 个在 `scripts/`，写「5 个 apps/web 文件」会让审查去找不存在的文件。
3. **#17 审查范围（路径白名单，排除他人内容）**：
   `git show 5fa58c6 -- scripts/real-system-8pages.mjs scripts/lib/real-system-env.mjs scripts/smoke-real-system.mjs scripts/rerun-real-system.mjs scripts/TEST_INDEX.md docs/guides/real-system-inspection.md docs/progress.md README.md`
4. **受限验收边界**（环境不可用时）：验收 1/2/3/5/6/7 可判（任务文本共 8 条验收，无 9/10）；**4（工作台单页 9/9）与 8（`ALLOWED_HOSTS` 三步回读）不得豁免为通过**，记「未验证（`REAL_*` 未注入、后端白名单未加载）」，环境就绪后补跑再判。
5. 若项目负责人另行决定以受限证据关闭 #17，须在验收节点写明豁免范围、理由与补跑条件；本条为默认口径，不替代该决定。
6. **2026-11-23 13:59 项目负责人授权受限关闭**（消息 id=335，立即生效）：按受限范围关闭 #17，验收项 4 挂 B2，#18 由项目负责人 15:20 放行。本条取代第 4 条的默认口径；豁免范围、理由与补跑条件仍须写入验收节点与 `reports/tests/req-4-real-system-r1/ACCEPTANCE-HOLD.md`，关闭结论不得写成「真实 8 页已通过」。

### B.3 R2 派发与放行口径定稿（2026-11-23 14:34，架构师；取代 §B.2 第 6 条的 15:20 门禁）

1. **放行结论**：项目负责人 2026-11-23 14:29:10（消息 id=405）起 #18 已放行，**不等 `.env` 注入、不设 15:20 门禁**；`REAL_*` 缺失不构成 hold 理由。§B.2 第 6 条末句「#18 由项目负责人 15:20 放行」作废；该条关于 #17 的受限关闭授权与豁免写法对已关闭的 #17 仍成立（执行记录见节点 #72）。
2. **入口改为平台 API，不用脚本**：`scripts/lib/real-system-env.mjs` 在缺少 `SMOKE_BASE`/`REAL_BASE`/凭据三件套时 `exit=2`，`scripts/smoke-real-system.mjs` 与 `scripts/real-system-8pages.mjs` 同此约束，本轮不使用。改由已认证后端发起并轮询：`POST /api/projects/<项目ID>/inspections`（`apps/server/src/routes/inspections.ts:23`）→ `GET /api/inspections/<id>/progress`（同文件 `:47`）→ `GET /api/inspections/<id>`（`:41`）与 `GET /api/inspections/<id>/report`（`apps/server/src/routes/reports.ts:9`），问题清单 `GET /api/issues?inspectionId=<id>`（`routes/issues.ts:10`）。
3. **凭据来源与解密前提**：服务端按库内加密凭据登录（`apps/server/src/modules/inspector/runner.ts:71` → `getProjectCredential`，`apps/server/src/repositories/projects.ts:148`）。隔离实例必须与写库进程共用同一 `CONFIG_SECRET`（`apps/server/src/config.ts:29`，`.env` 已含该键）；**禁止另设 `CONFIG_SECRET` 或加 `--env-file` 覆盖**，否则解密失败会被误记为「登录失败/系统不可达」。
4. **隔离资源**：`PORT=18011`；`DATA_DIR`/`STORAGE_DIR` 用绝对路径指到工作区 `test-data/req4-eval-r2/{data,storage}`（`config.ts:72-74` 按仓根解析相对路径，绝对路径不受影响）。库文件用 SQLite 在线备份而非直接复制（共享库带约 4MB WAL，直接 `cp inspector.db` 会丢库内凭据）：`sqlite3 data/inspector.db ".backup '<绝对路径>/data/inspector.db'"`。**禁止在仓内建 `data-eval/`、`storage-eval/`**：`.gitignore` 仅覆盖 `data/`、`storage/`，两目录 `git check-ignore` 返回 1（未忽略），会留下含加密凭据的库与真实页面截图。
5. **外发控制**：隔离实例 `AI_ENABLED=false`（`config.ts:31`），项目 `aiEnabled` 保持 false（PUT 省略该字段）。
6. **项目配置改法**：`PUT /api/projects/<项目ID>` 只提交 `baseUrl`、`loginUrl`、`loginConfig`（含 `postLoginClicks`），**省略 `password`** —— `repositories/projects.ts:230` 仅在 truthy 时写 `password_enc`，传占位符会把库内真凭据覆盖成无效值；`username`、`routes`、`aiEnabled` 一并省略以保持不变，8 页清单不重建。先 `GET /api/projects/<项目ID>` 读取现配置再合并 `loginConfig`，避免整对象替换丢字段。
7. **白名单回读**：隔离实例启动后 `GET /api/health` 的 `allowedHosts`（`apps/server/src/app.ts:94`）必须含 `<真实内网主机>`；不含则判前置未完成，停止并在节点写明，不得绕过白名单、不得改代码默认值。
8. **报告口径**：本轮不得写「#17 验收 4 已补跑脚本」（脚本入口在本环境跑不起来）。等效证据写「8 页 run 中《工作台》页 success + 截图/规则命中，经平台 API 入口执行」；验收 8 的等效证据为第 7 条的 `allowedHosts` 回读（隔离实例）。先回读 `/api/health` 再判，回读结果（脱敏后）入节点 meta。
9. **收尾**：停隔离实例、删 `test-data/req4-eval-r2` 与仓内 `data-eval/`（若已被误建）、`git status` 核验无新增未跟踪目录、不写共享库 `data/`、不重启 18001 实例。
10. **脱敏**：brief、节点与报告一律写 `<真实内网主机>`、`<只读账号>`、`<机构>`；`ALLOWED_HOSTS` 示例只写占位符，不写主机名与端口原值。

### B.4 run-1 定性与 run-2 合规轮（2026-11-23 14:47，项目负责人裁定；架构师落库）

1. **run-1 定性**：`evidence/run-1.json`（inspection `fab3eb9b-60b1-48d1-9308-3fce25c7197c`，服务端 16563ms）为「AI 开启态运行、不合本任务口径」的**对照证据**：保留（8 页逐页耗时、规则命中、截图在位），但**不作 8/8 通过判据**。
2. **run-2 为正式证据**：隔离实例 `AI_ENABLED=false` 且项目 `aiEnabled=false`（两者回读值须入节点 meta）；报告并列 run-1 与 run-2 并写清差异。
3. **覆盖口径**：run-1 实测 `pagesWithInstitutionErrorModal=8`、`pagesWithoutPermission=2`（筛查项目、机构管理）、`effectiveReadablePages=6`，其余多为 `emptyData=true`。R2 报告须单列机构错误弹窗与不可读页；R3 提效数字注明「6 页可读、8 页均弹窗」，**不得以「8 页 success」表述覆盖质量**。
4. **数据外发处置**：该轮为 AI 开启态，12 次诊断请求已发往第三方模型服务（`provider=deepseek`）并被认证拒绝（401，密钥无效），模型未处理任何内容、未产出诊断；外发字符范围限于页面 URL、DOM 结构摘要、≤200 字正文片段与脱敏后的 Console/网络摘要，不含整页 HTML、截图、Cookie、登录凭据与密码（事实口径以 §B.5-1~3 为准，本条为摘要）。未脱敏的中文姓名、机构名、病历号是该轮唯一实质性外发风险点。项目负责人已上报用户。**用户答复前，真实系统巡检一律 AI 关闭**（隔离实例 `AI_ENABLED=false`、项目 `aiEnabled=false`），不因默认值或历史配置放开。
5. **实例边界**：18001 共享后端重启后 `allowedHosts` 已含 `<真实主机>`，仅作 #17 验收 8 的共享实例侧补记，**不得**表述为「#18 隔离环境合规」；#18 的合规性以隔离实例自身的 `AI_ENABLED`、项目 `aiEnabled` 与 `allowedHosts` 回读为据（§B.3-5、§B.3-7）。
6. **收尾现状（14:47 实测）**：`data-eval/`、`storage-eval/` 已删除；`.gitignore` 经 `fb040e5` 覆盖 `/data-eval/`、`/storage-eval/`（目录形式匹配，`git check-ignore data-eval/ storage-eval/` exit=0）；`git status --porcelain` 为空；run-1 所需截图与 JSON 已落 `reports/tests/req-4-real-system-baseline/2026-11-23-req-4/evidence/`。#18 收尾仍须核 `git status` 与隔离实例已停。
7. **责任归属**：14:29 派发侧的启动命令漏 `AI_ENABLED=false` 且使用相对 `DATA_DIR`/`STORAGE_DIR`，叠加本节 §B.3 于 14:32 才落库的时间差；属于派发口径缺失，不计入 #18 执行质量。

### B.5 AI 外发事实核定与防复发约束（2026-11-23 14:51，架构师；修正 §B.4-4 的事实口径）

1. **已确证（证据在仓内）**：14:38–14:43 窗口三轮巡检共 12 条异常逐条触发 `chat/completions`（run-1 1 条、run-2 9 条、run-3 1 条、手工重跑 1 条），**全部返回 401**（`Authentication Fails, Your api key: ****7420 is invalid`），request_id 各不相同；三轮异常全部 `aiStatus=failed`，`diagnoses` 零落库。结论：请求已到达供应商网关，**模型未处理任何内容、未产出任何诊断**。依据：`reports/tests/req-4-real-system-baseline/2026-11-23-req-4/evidence/ai-401-server-log.txt`、同目录 `REPORT.md` §7、`run-1/2/3.json` 的 `aiStatus`。
   - 证据边界：上述日志为服务端 stdout 的**转抄摘录**（实例已停、`data-eval/` 已删），原始 stdout 与请求体均未留存，因此「请求体是否被对端读取或留存」不可自证；处置口径按「已尝试外发」而非「已交付模型内容」。
2. **外发内容边界（按代码核定，非推测）**：AI 仅在有规则命中时逐条调用（`apps/server/src/modules/inspector/runner.ts:266` → `modules/ai/service.ts` → `modules/ai/diagnose.ts`），提示词字段见 `apps/server/src/modules/ai/prompt.ts:42-69`：页面 URL、路由名、规则结论（含 `elementText`）、证据 JSON（截 4000 字符）、DOM 摘要（标题/节点计数/几何/破图/越界选择器/`正文片段`）、Console 前 20 条×300 字符、网络异常前 20 条 URL×300 字符。其中 `正文片段` 为页面 body 文本前 200 字符（`apps/server/src/modules/inspector/collector.ts:281`）。**未发送**：整页 HTML、截图、登录凭据、Cookie、密码（`apps/server/src/lib/summary.ts` 仅输出结构指标与摘要）。
3. **脱敏覆盖与缺口**：`apps/server/src/lib/redact.ts` 已覆盖 bearer/token/password、URL 敏感 query、邮箱、中国大陆手机号、18 位身份证、16-19 位银行卡、32 位以上 hex；**未覆盖中文姓名、机构名、病历号等自定义编号**。因此正文片段与 `elementText` 中的患者姓名会随请求原文发出——这是本轮唯一实质性外发风险点，报告风险登记与对外说明必须写明。
4. **报备口径（对外统一）**：写「巡检触发的 AI 诊断请求已发往第三方模型服务并被认证拒绝（密钥无效），模型未处理、未产出；请求体可能被对端接收且我方无留存，按已尝试外发处置；外发字符范围限于页面 URL、DOM 结构摘要、≤200 字正文片段与脱敏后的 Console/网络摘要，不含登录凭据、密码、整页 HTML 与截图」。**不得**写「整页页面文本已提交给外部模型」（夸大），也**不得**写「未发生任何外发」（失实）。是否向对方机构报备属对外动作，由用户决定。
5. **默认值缺陷（复发根因）**：`apps/server/src/config.ts:31` 的 `AI_ENABLED` 默认 `true`、`packages/shared/src/schema.ts:91` 的 `aiEnabled` 默认 `true`，派发侧漏写 flag 即静默尝试外发；`inspections.ai_enabled` 与 `issues.ai_status` 只记「开启/成功失败」，缺 provider、模型、外发字符数与目标域，事后无法自证外发内容。防复发须落到代码，不靠操作者记忆：
   a. **巡检前置断言**：发起巡检前回读 `GET /api/health` 的 `ai.enabled` 与 `GET /api/projects/<ID>` 的 `aiEnabled`，真实系统场景任一为 `true` 即中止本轮并在节点写明；
   b. **真实/敏感项目标记 + 默认 `aiEnabled=false`**；启动时若 `AI_ENABLED=true` 且 `ALLOWED_HOSTS` 含非本机主机，启动日志 WARN；
   c. **AI 外发审计字段**（是否尝试、provider、模型、字符数、目标域，不含正文），报告层据此标注「本报告含 AI 外发尝试」；
   d. **脱敏补姓名/机构名/病历号**，真实系统项目启用更严 `scripts/mask-rules`。
   a–d 属新增交付范围，须另建需求后拆任务（req#4 已拆解完成，不可追加任务）。
6. **AI 演示口径**：当前 `.env` 的 `AI_PROVIDER=deepseek` 密钥无效（401），靶站开启 AI 同样会失败；答辩若需 AI 根因，按下列顺序取证据：① 引用共享库 `data/inspector.db` 已存的 7 条**真实**模型输出（`diagnoses.model='deepseek-flash'`、`latency_ms` 2.1–2.6s、创建于 2026-11-11、项目 `7c809396`＝演示业务系统 `http://127.0.0.1:4000`，原文在 `raw` 字段）——真实调用产物、靶站非敏感、不需新增外发、不需 key；② 修复密钥后再生成；③ 显式切 `AI_PROVIDER=mock` 兜底，且 **mock 产物为模板文本，报告与答辩材料须标注「mock 生成、非模型输出」**，不得作为 AI 能力证据。共享库现存 14 条 `ai_status=done` 均为历史数据（11-11 `deepseek-flash` 7 条、11-23 10:07 `mock` 7 条），不含真实系统内容；共享库 `data/inspector.db` 未被 14:38 那轮写入（最近巡检为 10:07）。
7. **run-1/2/3 定性补充**：三轮均在 AI 开启态执行，报告不得只标注 run-1 为「AI 开启态」而默认 run-2/run-3 合规；R2 正式轮的合规性以隔离实例 `ai.enabled=false`、项目 `aiEnabled=false` 与 `allowedHosts` 三项回读为据（§B.3-5、§B.3-7）。
8. **真实系统项目现态（2026-11-23 14:58 实测）**：〔**本条现态已被 §B.14-1 更正**：14:58 实测 `ai_enabled=1`，15:01:31 该行被写为 `ai_enabled=0`（`updated_at=2026-11-23T07:01:31.484Z`），写入方未确认；`PUT` 置 false **不必再做**，只保留常规回读。以下为 14:58 的原始表述〕共享库 `projects` 表中 `dd5a67d8-…`（真实系统）`ai_enabled=1`，与「真实系统一律 AI 关闭」的政策不一致；在该项目上发起巡检仍会进入 AI 链路（密钥无效只会 401，不产生模型输出，但属重复外发尝试）。处置二择一：`PUT /api/projects/dd5a67d8-…` 只提交变化字段并**省略 password**（`repositories/projects.ts:230`）置 `aiEnabled=false`；或明确限定该实例不再对该项目发起巡检。处置结果记入执行节点。

### B.6 run-2 前置：报告事实对齐与回读项（2026-11-23 14:5x，架构师）

1. **报告事实矛盾（run-2 前必改）**：`REPORT.md` §1 的隔离实例启动命令写有 `AI_ENABLED=false`，但同目录 `evidence/run-1.raw.json` 记 `aiEnabled=true`、§7 记 12 次 `chat/completions` 全部 401、`run-1/2/3.json` 的异常均为 `aiStatus=failed`。按代码 `AI_ENABLED=false` 会使 `isAiUsable()` 为假（`apps/server/src/modules/ai/diagnose.ts:25`），巡检侧还要求 `inspection.aiEnabled` 为真才发起诊断（`apps/server/src/modules/inspector/runner.ts:260`），三者不可能同时成立——三轮实为 AI 开启态。§1 不得保留该 flag 表述，§2/§7 定性按 §B.5-7 改为「三轮均为 AI 开启态、均不合 run-2 口径」。
2. **run-2 回读四项（缺一即不合规）**：`GET /api/health` → `ai.enabled=false` 且 `allowedHosts` 含 `<真实内网主机>`；`GET /api/projects/dd5a67d8-…` → `aiEnabled=false`；`GET /api/inspections/<run-2 id>` → `aiEnabled=false`。四项取值与回读时间戳写入节点 meta。
3. **run-2 与 run-1 的可比性**：同账号、同 8 页清单、同一时间窗口径；run-2 不复用 run-1/2/3 的耗时、截图与 DOM 指标；报告并列 run-1 与 run-2 并单列差异。
4. **落盘与交接边界**：话题执行无 `task_log` 权限；报告与证据可先落共享报告目录，run-2 的取证与节点写入须在 work 进程完成，节点按绝对路径交接被测提交、回读值与异常清单。
5. **#19（R3）数据引用限制**：run-2 正式轮产出前，R3 不得以 run-1/2/3 数据作提效基线；口径固定写「6 页可读、8 页均带机构错误弹窗、无业务数据」。

### B.7 记录与角色边界（2026-11-23 14:5x，架构师；项目负责人已采信的裁定）

1. **放行与需求状态无先后依赖**：项目负责人 `req_resume(4)` 只影响需求状态记录，不是 `task_resume(18)` 的前置（`requirement_lifecycle.check` 放行 `open|blocked`；`task_resume` 自身只要求任务为 `blocked`）。两者无顺序要求。
2. **角色边界**：`#18` 执行人为测试员 bug-4；架构师不代跑，除项目负责人明确改派。测试取证类任务的执行人固定为当前指定的执行角色，架构师只做设计、拆解、合并与裁决。
3. **记录载体优先级**：政策口径写设计文档（Git 跟踪、不可被任务说明覆盖）；任务说明为辅助下发通道，不是裁定载体。
4. **任务说明的写入规则**（本次回归的直接原因）：`task_update(description=...)` 是**全量覆盖**，任何一次按记忆重建都会吞掉他人追加段。据此：
   a. 任务处于 `in_progress` 期间冻结 description，不在执行中改写（否则本轮结论对应哪一版文本无从界定）；
   b. 确需补入 description 的内容，在该任务关闭后做**一次** append-only 更新：先 `task_get` 读现值 → 原文+追加 → `task_update` → 回读并**同时满足**：`代跑`≥1、`先后`≥1、`req_resume`≥1，且**长度增量与追加段长度相当**（防止再次按记忆重建）；上述三项计数与追加段长度写入关闭节点 meta；
   c. 并行会话改写同一任务说明前必须先 `task_get` 取现值，禁止凭记忆重建。
5. **本次回归记录**：14:44:39、14:44:57、14:45:15、14:48:22 四次 `description` 全量重写（events 230–233），第 3 次写入的两条裁定与运行目录/提交纪律口径被 14:48:22 的重建覆盖；`#18` 当前 4194 字文本中 `代跑`、`先后`、`req_resume`、`角色` 计数均为 0。补记位置以本节为准，待 `#18` 关闭后按第 4.b 条回填。
6. **提交纪律**：只用显式路径 `git add <file>`，禁止 `git add -A` / `git add .`；运行产物目录（`data-eval/`、`storage-eval/`、`.tmp/`、`test-data/`）不落仓内，`.gitignore` 排除仅为止血（提交 `fb040e5`，工程约定见 `docs/engineering/ENGINEERING.md`）。
7. **回填验收分工与后手（2026-11-23 14:57 项目负责人裁定）**：架构师回填 → 项目负责人核关键字计数与关闭节点 meta → 审查员复审（范围仅限第 4.b 条的可核项）。若回填再出现「声称已补、文本无」，不再给第四次：项目负责人于需求层记录偏差，验收节点以本节为唯一依据。本节对 `#19` 及后续任务同样适用。

### B.8 两个新增缺口裁定与提效数字口径（2026-11-23 15:00，架构师；项目负责人 14:55 提请拍板）

1. **采集就绪判据：立项。** 事实依据：现就绪链路为 `goto(domcontentloaded)` → `networkidle`（≤5s 硬上限）→ `PAGE_SETTLE_MS`(800ms) → XHR 响应体结算（≤2s）（`apps/server/src/modules/inspector/runner.ts:119-124`），四步全是时间与网络信号，缺「页面正文本体已渲染」的**正向断言**；未渲染的外壳被当作正常样本采集，规则随后在空壳上比对视觉表现，形成 8 条视觉误报。判据方案：按路由配置 `readySelector`（首屏内容锚点，取 `successSelector` 或列表容器），断言命中节点数 ≥1 且该节点文本非空；未命中即判 `未就绪`，落 `ready_state`/`ready_reason`，该页不计入命中与误报统计，也不参与 `loadMs` 均值。影响面：`runner` 采集段、逐页结果结构、报告口径三处。代价约半天。验收条件：① 注入空壳页面（停 JS 或删除内容容器）时判「未就绪」且零视觉命中；② 正常页面零误判；③ 未就绪页在报告中单列，不静默丢弃。**排期：本轮 16:30 合规轮赶不上**（非改代码可解），需另建需求后拆任务——req#4 已 `decompose_state=done`，不可追加任务。
2. **可见异常/空态/无权限页规则：暂缓，不立项。** 两条依据：a. 依赖关系——没有第 1 条的就绪判据，「空态」与「未渲染」不可判定，空态类规则只会放大本轮已出现的误报，故其前置是第 1 条；b. 反证样本缺失——当前真实环境 8/8 页机构错误弹窗、2 页无权限、0 页业务数据，规则只能在单一退化样本上定形，会把环境特异结构固化为通用模板，且无法用正常业务页反证命中是否合理。触发条件：取得含业务数据的测试环境后，或提效报告须覆盖空态/无权限判定时再立。本条即需求登记位置，不占任务、不排期。
3. **误报分诊新增第四档「采集未就绪（不可判定）」**（修正 §6.4 三档）：本轮 8 条视觉误报的成因在采集侧，不属规则误报，也不属第三方噪声。裁定：命中分诊为 真实缺陷／规则误报／噪声／采集未就绪（不可判定） 四档；「采集未就绪」不计入误报分子，也不计入有效命中分母，误报率算式改为 `(误报+噪声) / (真实缺陷+误报+噪声)`。报告须逐条标注档位与成因，禁止把采集侧缺陷计入规则误报率。
4. **16:30 合规轮未成时的提效交付：受限交付（A）。** 理由：阻塞 #19 与发布材料换不到合规数字——当前环境 0 页业务数据、8/8 页弹错，换一轮合规采集同样采不到业务页基准，代价不可回收；受限交付能把本轮唯一硬证据（确定性规则检出真实缺陷）交付出去。口径约束：
   a. 耗时项只取自「采集 + 规则检测」链路。该链路先于 AI：命中后才逐条触诊（`runner.ts:266`），故 AI 开启态与 401 均不影响其耗时值；AI 诊断环节一律写「无产出、不计量」，不得以 0 秒或估算值填表，也不得据此宣称诊断提效。
   b. 证据不复用：截图、DOM 摘要、命中明细由 R3 自有轮次重采（与 B.6-5 一致）；仅允许引用三轮的**耗时统计值**，表下注明来源轮次与「AI 开启态采集」。
   c. 结论表述固定为「覆盖 8 页、有效可读 6 页、8 页均带机构错误弹窗、0 页业务数据、确定性规则检出 1 条真实缺陷（患者档案 `TypeError: p.map is not a function`，3/3 轮稳定）、AI 诊断无产出」；禁止出现「AI 已生成根因」「AI 已定位」类表述。
   d. 合规轮若在 #19 交付窗口之后成功，以追加小节补正并在报告标注修订日期，不推翻已交付结论。

### B.9 证据命名、脱敏清零与报告口径细化（2026-11-23 15:02，架构师；依据审查 M1/M2/M3/L1/L2 与项目负责人 14:5x 裁定）

1. **合规轮证据命名固定为 `run-compliant-1.json`**（不占 `run-1/2/3` 序号）。事实：14:54:31 起的合规轮（inspection `4d21a8b7-08dd-4646-9cb3-ce73605b868b`）被写成了 `evidence/run-2.json`，覆盖了 AI 开启态第 2 轮的原文件；被覆盖轮只剩 `stability-3rounds.json` 第 2 行摘要与服务端 `inspection 364fc1b1…` 记录可佐证。报告须①把该文件另存为 `run-compliant-1.json`；②在轮次表里如实写「AI 开启态第 2 轮原始 JSON 已被覆盖，仅存摘要与 DB 记录」，不得声称四轮均有完整 JSON。
2. **脱敏清零判据扩到整个报告目录**：扫描范围为 `reports/tests/req-4-real-system-baseline/2026-11-23-req-4/`（含 `REPORT.md`、`PRE-RELEASE-ENV-CHECK.md`、`DIRECTIVE-*.md`、`evidence/*` 含 raw），以真实主机、机构名、账号、端口为模式（模式值不落文档），判据 **0 命中**。实测现状（15:00）：真实主机名全目录 0 命中（含 `run-1.raw.json`）；残留两处：`PRE-RELEASE-ENV-CHECK.md` 旧内网 IP ×2、`evidence/ai-401-server-log.txt` 密钥尾号 ×2 → 改占位后重扫。
3. **外发口径（L2）已由 §B.5 落定，无需再改**：12 次调用均为「已发起外发请求、被供应商鉴权拒绝（401），模型未处理、未产出」；对外不写「未外发」，也不写「已交付模型内容」。`REPORT.md` §7 已按此表述。
4. **验收映射补齐至 10 条**：`REPORT.md` §11 目前只到 1–7，须补 8（API 入口一致性）、9（资源收尾）、10（run-2 合规四项回读）；第 7 条「部分完成」的收口以 work 进程写入的节点为准，报告不得自评收口。
5. **版本口径**：报告中的「被测提交」须给出**路径限定**命令（如 `git diff --stat 1011155 HEAD -- apps/server packages/shared`），并同时注明全量 `git diff --stat 1011155 HEAD` 实际为 13 files/190 insertions（含 `apps/web` 3 文件与 `scripts/check-ui-rules.mjs` +73），不得暗示 `HEAD == 1011155`。
6. **推导值标注**：`effectiveReadablePages=6` 不是 run-1.json 的字段，是「8 − 无权限页数」的推导值，R3 引用须标「推导」；各轮无权限页数（第 1/3 轮 2 页、第 2 轮 1 页）与弹窗数须逐轮写。
7. **任务说明写入**：按 §B.7 第 4 条，`#18` 处于 `in_progress` 期间冻结 `description`；本轮第 1–6 条在 `#18` 关闭后按 §B.7-4b 一次性 append 回填，本节点即回填清单。冻结的技术理由除保文本完整性外，还有一处具体风险：现行 description 内含转义后的绝对路径（`F:\\AI\\...` 形式），全量覆盖重发极易产生转义漂移，损坏已下发的路径约定。

### B.10 机构名取值不落档与复跑前提（2026-11-23 15:05，架构师）

1. **`REAL_ORG` 取值不落档**：机构名属登录凭据的一部分，不写入仓库、报告、证据、节点与消息；报告与节点只能写「机构名已按 `.env`/进程环境注入」，不得粘贴取值，也不得以占位符反推。
2. **复跑硬前提**：缺少 `REAL_ORG` 时登录会停在「选择机构」步骤（旧环境已实测两次失败：带机构名仍 `waitForSelector` 超时、不带则 `successSelector` 未命中、0 页面），因此任何复跑声明必须写明 `REAL_ORG` 已注入，否则结果不可复现。
3. **失败判据**：脚本在缺 `REAL_ORG` 时按 `login` 类失败退出（`cert`/`unreachable`/`login` 三分法），不得回退到猜测机构名或遍历可选机构。
4. **可复现性缺口登记**：本轮报告的机构选择器取值按脱敏未落档，属**已知缺口**，在报告中单列一行「复跑需人工提供 `REAL_ORG`」；该缺口不通过把取值写入文档解决。

### B.11 run-2 交付事实与 #18 状态落点（2026-11-23 15:04，架构师；回应项目负责人 471）

1. **事实更正：run-2 已产**（471 的「run-2 根本没产」前提需按实测更新）。合规轮于 14:54 完成并交付，节点 `#18-#75`（bug-4，type=test，15:01:42）。依据：inspection `4d21a8b7-08dd-4646-9cb3-ce73605b868b`；`evidence/run-2.json` 的 `readbacks` 四项（`health_ai_enabled=false`、`allowedHosts` 4 项含 `<真实内网主机>`、`project_aiEnabled=false`、`inspection_aiEnabled=false`，14:54:20–14:54:55）、`aiEnabled_inspection=false`、异常 `aiStatus=none`（0 次 AI 调用）、8/8 页、17 027 ms。§14.2 的三次失败是 14:47–14:52 的**前序试跑**（旧机构选择器 / 无 `postLoginClicks`），第 4 次以实际机构名命中即成为合规轮——471 的根因判断与实测一致，但据此得出「run-2 未产」需更正：**16:30 截止已达成，§B.8-4 的受限交付 A 不触发**（保留为后备），`#18` 已进入审查（`next_bot=product-03`）。
2. **#18 说明不回写**：按 §B.7-4a 与 §B.9-7，`description` 冻结；四道门禁、截止与纠事实以本节 + 节点 `#75` meta + §B.6 为准，不对 brief 做全量重写（避免转义漂移与吞段）。
3. **报告待补（交 bug-4，审查前完成）**：① §1 的启动命令须标明为**合规复现命令**，并写明三轮实际运行实例为 AI 开启态（14:32 启动、命令行无 `AI_ENABLED`）；§7 首句补「三轮均为 AI 开启态」。② §11 由「acceptance 1–7」扩到 1–10，补 8（平台 API 入口一致性）、9（资源收尾）、10（run-2 四项回读）。③ 证据改名：合规轮 JSON 存为 `run-compliant-1.json`，并在轮次表如实写「AI 开启态第 2 轮原始 JSON 已被覆盖，仅存摘要与 DB 记录」（§B.9-1）。
4. **脱敏清零状态（§B.9-2）**：`PRE-RELEASE-ENV-CHECK.md` 的旧内网 IP ×2 与 HTTPS 端口 ×1 已由架构师改占位；`evidence/ai-401-server-log.txt` 的密钥尾号已掩为 `****`。15:1x 以旧内网 IP、真实 HTTPS 端口、密钥尾号为模式复扫整个报告目录（含 `REPORT.md`、`DIRECTIVE-*.md`、`evidence/*` 含 raw）均 0 命中；真实主机名与机构名需在值注入后由产出人用同一命令复扫。
5. **立项口径修正（按 471 五）**：§B.8-1「采集就绪判据：立项」改为「**建议立项、待用户授权**」；两个缺口均不立即立项，优先级 run-2/`#19` 收口 > 规则覆盖 > 采集就绪；待项目负责人 `req_create` 后由架构师拆任务。
6. **审查口径（product-03）**：验收 3 的机构名未落档属有意的可复现性代价，应判「部分通过」并给替代路径 `REAL_ORG` 注入，不得因缺值判不可复现；验收 5 的端口残留以复扫时点的整目录结果为准。

### B.12 证据路径裁定与机构名脱敏事件（2026-11-23 15:06，架构师）

1. **R2 证据路径以 brief/§1 为准**：`reports/tests/req-4-real-system-baseline/2026-11-23-req-4/`（已登记 `reports/INDEX.md`）。架构师 msg 448 中提到的 `reports/tests/req-4-real-system-r2/` **作废**，不再迁移或复制，R3 引用只按 baseline 路径，避免两份证据并存。
2. **机构名来源已定位并脱敏**：R2 的机构选择器取值取自 `reports/tests/req-4-real-system/RUN-2026-11-23.md` 的「前置修正」节，该文件曾含机构名与内网地址原值。架构师已就地脱敏（机构名 → `<机构名>`、IPv4 → `<IP>`，共 6 行变更）；文件现态 mtime 15:12:02，机构名与真实主机名命中均为 0，端口与回环地址残留见本节第 6 条。
3. **后续约束**：机构名取值按 §B.10 不落档；任何报告、节点、消息、截图中不得再出现该值，也不得以「历史上已写过」为由继续引用。若需说明来源，只写「取自仓内既有运行记录的『前置修正』节，该节已脱敏」。
4. **R2 可复现前提（供 R3 与验收引用）**：服务端 `CONFIG_SECRET`（解 `projects.password_enc`）+ `.env` 的 `ALLOWED_HOSTS` 含真实主机（第 4 项）+ 手工注入的 `REAL_ORG`；三者缺一不可。机构名不落档是本轮**已知可复现性缺口**，报告须单列。
5. **时间戳更正（2026-11-23 15:1x，架构师；项目负责人 510 提出）**：§B.11 原标「15:1x」、本节原标「15:20」，均晚于各自首次进入仓库的提交时间（§B.11 → `8f20896` 15:04:55，本节 → `4af1e45` 15:06:13），属不可复现记录。已按提交时间改为 15:04 / 15:06；本节第 2 条的脱敏动作时间以文件现态 mtime（15:12:02）为准，不写「已于 15:20 完成」。结论与依据未变。
6. **复扫口径更正（同日 15:1x，架构师；核对 510 第 2 条时实测发现）**：本节第 2 条原写「`reports/` 目录全量复扫后两模式命中均为 0」，因未限定模式而不成立。以当前文件与目录实测：`reports/tests/req-4-real-system/RUN-2026-11-23.md` 的机构名与真实主机名命中为 0（占位符命中 2 处），但仍有 ① 真实端口 1 处（第 3 行 `https://<真实主机>:<端口>`，原值已就地掩为 `<端口>`）；② 回环地址 2 处与其端口（第 46 行工作区实例端口、第 57 行旧环境地址），属非真实主机，按现状保留。`reports/` 全目录以「IPv4 通配」扫描会命中大量历史日志中的回环地址，故复扫模式固定为**真实主机名 / 机构名 / 账号 / 真实端口**四项，逐项报计数，不得再以「全部 0 命中」概括。§B.9-2 的「0 命中」判据同样按这四项解释。

### B.13 两个缺口与提效口径的最终答复（2026-11-23 15:07，架构师；回应项目负责人 473）

1. **前提更正（473 一.1）**：合规轮已产出，不是三轮全卡。run-2 于 14:54 完成（inspection `4d21a8b7-08dd-4646-9cb3-ce73605b868b`，节点 `#18-#75`，15:01:42），四项回读齐全、`aiStatus=none`（0 次 AI 调用）、8/8 页、17 027 ms；14:47–14:52 的三次失败为前序试跑（机构选择器与 `postLoginClicks`）。**16:30 截止已达成**。
2. **缺口①采集就绪判据：立**，治理口径按 §B.11-5（不改技术结论）：技术上必须做——现就绪链路无正向渲染断言（`runner.ts:119-124`），空壳即被当作正常样本，8 条视觉误报出处在此。立项动作在项目负责人：`req_create` 后由架构师拆任务，排期在 `#18` 审查与 `#19` 交付之后，不插队到本轮证据链之前。技术方案与验收条件见 §B.8-1。
3. **缺口②空态/无权限规则：不立**，依据不变：硬依赖①（无就绪判据则「空态」与「未渲染」不可区分，空态规则只会放大误报）；当前只有退化样本（0 页业务数据），规则无法反证。触发条件见 §B.8-2。
4. **提效数字：A、B 均不触发。** 自动侧基线已可用合规轮数据（`run-compliant-1.json`：17 027 ms、8 页、单页 1209–1241 ms、avg 1221.4 ms、命中 1 条 R7），既不必受限交付，也不必卡 `#19`；受限交付 A 保留为后备（§B.8-4），仅在 run-2 数据被审查判不可用时启用。**但「AI 诊断无产出、不计量」不变**：run-2 是 0 次调用（`aiStatus=none`），与 run-1/2/3 的 12 次 401 属不同原因，报告须分开表述，禁止合并成「AI 调用失败」一句。
5. **R3 分诊口径**：R3 报告按 §B.8-3 四档分诊（真实缺陷／规则误报／噪声／采集未就绪），8 条视觉误报计入第四档，误报率＝`(误报+噪声)/(真实缺陷+误报+噪声)`。该条在 `#18` 关闭后按 §B.7-4b 一次性追加到 `#19` 说明；`#19` 现为 pending，此刻对长文本做全量覆盖的风险高于收益。
6. **编号更正**：本节之前存在两个 `### B.11`，第二个（证据路径裁定与机构名脱敏事件）已改编号为 §B.12，内容未变；其余引用「§B.11」均指 run-2 交付事实一节。


### B.14 报告目录单编辑人与证据改名留痕（2026-11-23 15:10，架构师；提交 8dc07c4）

1. **单编辑人**：`reports/tests/req-4-real-system-baseline/2026-11-23-req-4/` 由 **work 进程唯一写入**，chat 进程只读。同一时点只允许一个进程落盘；写入前必须先读最新文件再打补丁，禁止用缓存副本全量重写（已发生过一次 §13 互相覆盖）。出现冲突时以 work 进程最后一次落盘版本为准。
2. **改名留痕**：证据文件改名（如合规轮 `run-2.*` → `run-compliant-1.*`）前须逐份比对 sha256，改名后在报告内保留「旧名 → 新名 + sha256 前 8 位」映射表，供审查追溯被覆盖轮次的来源。
3. **适用范围**：仅本目录（本轮评审包）；`reports/tests/` 下其他目录沿用各自任务节点的编辑归属。

### B.15 共享库 `ai_enabled` 变更的归因缺口、报告判据更正与 #18 验收门禁（2026-11-23 15:11，架构师；回应项目负责人 484，提交 b32b479）

1. **事实更正（撤回 §B.5-8 的「=1」现态表述）**：`data/inspector.db` 的 `projects` 行为 `dd5a67d8-…`：
   - 14:58（架构师只读查询）：`ai_enabled=1`，`updated_at` 为 11-11 值；
   - 15:01:31（本地，`updated_at=2026-11-23T07:01:31.484Z`）：被写为 `ai_enabled=0`，`data/inspector.db-wal` 的 mtime 同为 15:01；
   - 15:05（项目负责人复核）与 15:10（架构师复核）：均为 `ai_enabled=0`，`updated_at` 未再变。
   因此 §B.5-8「当前 `ai_enabled=1`」**已失效**，本节为准；`PUT` 置 false 的动作**不必再做**。
2. **项目负责人 14:55 裁定入档**：真实系统项目一律 `aiEnabled=false`，不因默认值或历史配置放开；18001 不对该项目发起巡检，**每次发版前回读一次** `projects.ai_enabled`（只读 SQL 或 `GET /api/projects/<ID>`）。
3. **归因不可得（可追溯性缺口）**：库表无 actor 字段、服务端无访问日志、`data/` 下无请求留痕，故 15:01:31 的写入方**无法从证据判定**，只能靠当事人自报。已核定与排除的部分：
   - 架构师侧（本会话）全部为 `mode=ro` 只读查询与文档提交，未发生任何 HTTP 写调用；
   - 全机仅一个读取 `./data` 的服务实例（18001，PID 44816，14:39:22 启动），15:01 时不存在第二个默认 `DATA_DIR` 的实例（15:10 枚举 `node.exe` 进程核对），故该写入经 18001 API 或 `sqlite3` 直写完成；
   - 与 `DIRECTIVE-1447-run2.md` 二.2「隔离副本库上 PUT，共享库不动」冲突：写入落在共享库，属流程偏离（写入值本身符合政策，未造成数据损害）。
   要求：执行人在其节点自报是否为其所写；无论结论如何，「项目配置变更的 actor/时间/变更字段」列入 §B.5-5 c 项审计范围，避免同类变更再次不可归因。
4. **报告判据更正（`REPORT.md` §14.1）**：`REPORT.md` 以「行数逐项一致（inspections=6、page_results=33、issues=27、projects=5）」判定「共享库未被写入」，该判据**不足以检出 UPDATE**——15:01:31 的行更新不改变任何行数，而上述判据当时仍判「一致」。更正为：
   - 判据改为 `projects.updated_at` 与全列快照比对（`SELECT id, ai_enabled, updated_at FROM projects` 的逐行值 + `page_results/issues` 的 `rowid, updated_at` 级比对），并记录比对时点；
   - 报告结论须写「共享库在 14:42–15:01 之间被写过一次 `projects.ai_enabled`（值符合政策、无行数变化），写入方未确认」，**不得**写「共享库未写入」；§9 验收项的资源收尾结论同步按此更正，不改判为不合格，但不得留失实表述。
5. **#18 验收门禁（项目负责人 15:05 裁定，架构师接受并落库）**：#18 验收节点必须**逐项列出**四项回读值与回读时间戳——`GET /api/health` 的 `ai.enabled=false`、`allowedHosts` 含 `<真实内网主机>`、`GET /api/projects/dd5a67d8-…` 的 `aiEnabled=false`、`GET /api/inspections/<合规轮 id>` 的 `aiEnabled=false`；**缺任一项即判不通过**，不接受「已按设计文档执行」等等效表述写法规避。§B.6-2 与 §B.7-4b 的回填不改变本条。
6. **与 §B.11 的口径一致性**：本轮合规轮（inspection `4d21a8b7-…`，14:54:31 起）的 `readbacks` 四项已于 14:54:20–14:54:55 采集且 `project_aiEnabled=false`（隔离库副本侧），与本节的共享库写入是**两件事**，报告不得混为一谈：合规性看隔离副本回读，本节只处置共享库的越界写入与可追溯性。

### B.16 脱敏操作规则（2026-11-23 15:12，架构师；因一次过度脱敏事故而定，提交 bf5f1d5；本轮恢复入档）

1. **禁止全量正则**：脱敏只对已知含敏感值的单个/少数文件做定向替换；不得对 `reports/` 或任何证据目录跑批量 IPv4/域名正则（同日一次批量替换曾误改 2 041 处 `127.0.0.1` 并破坏文档 URL，记录见 `reports/REDACTION-NOTE.md`）。
2. **改前备份、改后计数**：脱敏前保留副本，脱敏后输出「变更行数」与「残留命中数」。
3. **占位词固定**：`<真实主机>`、`<机构名>`、`<账号>`、`<IP>`；不得以占位反推原值。
4. **证据完整性声明**：一旦证据文件被改写，须在报告中声明「该文件内容已非原始采集，不可用于逐字节比对」，结论以 `ACCEPTANCE.md` 与节点为准。
5. **本节曾被误删并恢复**：本节自提交 `bf5f1d5`（15:12:58）入档，随后被并发写入覆盖丢失，由架构师按该提交原文恢复（入口 `df80269` 之后的修复提交）；原标「15:40」系超前时间戳，按提交时间改为 15:12。恢复时同步修正其第 1 条内「15:35」为「同日一次批量替换」（不以时钟点记不可复现事件）。


### B.14 AI 外发核查补记与修复清单（2026-11-23 15:45，架构师；按外发审计方法复核代码）

1. **调用链与门控（实测）**：调用点为 `apps/server/src/modules/ai/client.ts:27`（`POST {baseUrl}/chat/completions`），门控为 `runner.ts:260` 的 `inspection.aiEnabled && isAiUsable()`；`config.ts:31` 的 `AI_ENABLED` 默认为 **true**，项目级 `aiEnabled` 亦为独立开关——任一层漏设即触发外发，因此**前置回读断言**（health + project + inspection 三处 `aiEnabled=false`）是唯一可靠防线，本轮 run-2 已按此执行。
2. **载荷范围（实测）**：prompt 只插入 `summarizeDom`/`summarizeConsole`/`summarizeNetwork`/`summarizeEvidence` 的结构化摘要，issue 标题截断 40 字、修复历史截断 2000 字；**不发送整页 HTML、截图、Cookie 与凭据**。
3. **审计字段缺口（finding）**：现库只记 `inspection.ai_enabled` 与 `issues.ai_status`，**无 provider、model 名、请求字符数、目标主机**；因此事后无法自证外发内容与体量，只能依据服务端日志的 401 记录判定“已发起、被拒、未产出”。
4. **修复清单（后续需求）**：①敏感目标标记 + 两层默认关闭（配置与实体）；②外发审计字段（attempted/provider/model/chars/target，不含正文）；③启动时若 AI 开启且白名单含外部主机则 WARN；④脱敏仅作第二道防线，主防线是“敏感目标不外发”。
5. **demo 证据口径**：`aiStatus=mock` 的记录是模板文本，不得作为模型产出展示；真实模型名且有耗时的记录才可作为历史产出证据（且不得为此新增外发）。
