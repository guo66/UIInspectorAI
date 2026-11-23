# UI Inspector AI — 测试索引

状态：已登记导入前的现有用例与命令，新增用例按下方规则补充。

| 用途/覆盖风险 | 脚本位置 | 运行命令 | 环境与前置条件 |
|---|---|---|---|
| 规则引擎与 AI 层单元测试 | `apps/server/test/` | `npm run test` | 无需服务；Node >= 20.11 |
| 增强配置契约与校验矩阵单测（req#1 T2） | `apps/server/test/enhancement-config.test.ts` | `npm run test`（按文件名 `vitest run test/enhancement-config.test.ts`） | 无需服务；覆盖交互步骤/接口期望/视觉配置 Zod 矩阵、默认值与读库归一化 |
| 交互安全门/四信号/R10 冒烟（req#1 T5） | `scripts/smoke-click.mjs` | `SMOKE_BASE=http://<后端> MOCK_BASE=http://<靶站> node scripts/smoke-click.mjs` | 后端与靶站已启动；脚本自带预热（新建实例首轮巡检可能整轮 failed/0 页面，先跑一轮丢弃）。靶站需含 `/no-response` 页（受保护，登录 demo/demo123）。脚本按 `/api/health` 的 `interactionEnabled`/`maxStepsPerPage` 自动分支：默认校验 3 轮四信号（#btn-save/network/route 判 responded、#btn-disabled 记 disabled、#btn-dead 四信号全 0 且稳定 1 条 R10）+ 路由中断 `previous_step_navigated` + 危险文案 `dangerous_selector` + 路由删除后 `route_unmatched`；`INTERACTION_ENABLED=false` 只校验 `globally_disabled`；上限 <5 只校验 `step_limit`。共 36 项断言（34 条基础 + 2 条 `expect` 语义：`#btn-save`+`expect=visible`→responded 且 visibleFeedback=true、`#btn-route`+`expect=dom`→responded 且后续 previous_step_navigated）。不写死端口，工作区用隔离端口运行 |
| 视觉布局变化规则 R9 单测（req#1 T3） | `apps/server/test/visual.test.ts` | `npm run test`（按文件名 `vitest run test/visual.test.ts`） | 无需服务与浏览器；构造 `VisualDiffSummary` 覆盖阈值边界（占比/最大聚类）、严重度、抑制与去重、证据字段与 4KB 上限、基线来源同源同路径校验 |
| 视觉基线比对冒烟（req#1 T3） | `scripts/smoke-visual.mjs` | `SMOKE_BASE=http://<后端> MOCK_BASE=http://<靶站> node scripts/smoke-visual.mjs` | 后端与靶站均已启动，且**新建实例要先预热一轮巡检再跑脚本**（未预热时首轮巡检可能 `status=failed` 且 0 个页面，该轮不建基线，随后脚本在变体 2 上建立基线，导致视觉断言成批不成立，易被误判为 R9 回归）；`SMOKE_BASE`/`MOCK_BASE` 必填（脚本不写死端口，工作区后端 18001、靶站 `MOCK_PORT` 默认 18003）；靶站需支持 `GET/POST /api/mock/layout`。40 项断言：基线自动建立、变体切换命中 1 条 visual-change（bbox 非空且按实际差异像素收紧、ratio、裁剪图 200 PNG）、同变体连续 3 轮 `diffPixels` 与 `ratio` 完全一致、/settings 零误报、§4 OR 判定（仅调高 threshold / 仅调高 minClusterPixels 各自仍上报，两项同时调高才静音，恢复后重新上报）、人工覆盖对齐后零缺陷、/orders 被 R2 抑制、跨页截图覆盖 400、项目关闭降级 skipped。脚本自建项目并在结束时删除、恢复变体 1 |
| 增强配置与基线 API 冒烟（req#1 T2） | `scripts/smoke-enhancement-config.mjs` | `SMOKE_BASE=http://<后端> [MOCK_BASE=http://<靶站>] [SMOKE_DB_FILE=<sqlite绝对路径>] node scripts/smoke-enhancement-config.mjs` | 后端已启动；`SMOKE_BASE` 必填。提供 `MOCK_BASE` 时执行真实巡检 + 基线人工覆盖/幂等/跨项目拒绝/删除全流程（T3 起首次巡检自动建立 `source=auto` 基线，脚本按 `routePath` 过滤断言，覆盖后同键仍为 1 条）；`SMOKE_DB_FILE` 缺省按 `DATA_DIR`（默认 `./data`）推导，用于核对 `user_version=2` 与新列/新表。不得写死端口，工作区后端用 18001、靶站用 `MOCK_PORT`（默认 18003） |
| 三 workspace 类型检查 | — | `npm run typecheck` | 依赖已安装 |
| 前端生产构建 | `apps/web` | `npm run build` | 依赖已安装 |
| 阶段 1 接口验收 | `scripts/smoke-stage1.mjs` | `node scripts/smoke-stage1.mjs` | 后端已启动 |
| 阶段 2 巡检验收 | `scripts/smoke-stage2.mjs` | `node scripts/smoke-stage2.mjs` | 后端与演示靶站已启动 |
| 阶段 3 规则验收 | `scripts/smoke-stage3.mjs` | `node scripts/smoke-stage3.mjs` | 后端与演示靶站已启动 |
| 阶段 4 AI 诊断链路 | `scripts/smoke-stage4.mjs` | `node scripts/smoke-stage4.mjs` | 后端已启动，默认 mock 诊断 |
| 阶段 4 AI 降级验收 | `scripts/smoke-stage4-degrade.mjs` | `node scripts/smoke-stage4-degrade.mjs` | 以无效 Key 启动独立 3002 实例 |
| 阶段 4 真实 Key 诊断 | `scripts/smoke-stage4-real.mjs` | `node scripts/smoke-stage4-real.mjs` | 配置真实 AI Key，无 Key 自动跳过 |
| 阶段 5 统计/报告/导出 | `scripts/smoke-stage5.mjs` | `node scripts/smoke-stage5.mjs` | 后端已启动且有巡检数据 |
| 真实内网系统接入验收（单页：工作台，9 项断言，req#4 R1） | `scripts/smoke-real-system.mjs` | `SMOKE_BASE=http://<后端主机>:<后端端口> REAL_BASE=https://<内网主机>:<端口> REAL_USER=<账号> REAL_PASS=<密码> [REAL_ORG=<机构名>] node scripts/smoke-real-system.mjs`（或 `REAL_USER_REF=<仓外JSON>`） | 后端已启动且 `ALLOWED_HOSTS` 包含真实系统主机（`config.ts` 默认仅本机，`security.ts` 对非白名单私网地址 403）；只读账号具备目标页菜单权限；`SMOKE_BASE`/`REAL_BASE`/凭据任一缺失即以退出码 2 结束，脚本无内置默认值、日志对主机与凭据掩码；`REAL_AI_ENABLED=1` 才校验 AI 诊断，否则第 9 项记 SKIP |
| 真实系统 8 页只读巡检（req#4 R1） | `scripts/real-system-8pages.mjs` | `SMOKE_BASE=http://<后端主机>:<后端端口> REAL_BASE=https://<内网主机>:<端口> REAL_USER=<账号> REAL_PASS=<密码> [REAL_ORG=<机构名>] node scripts/real-system-8pages.mjs [--pages all\|<页面名>[,<页面名>]] [--out reports/<路径>.json]` | 前置同上一行；脚本按项目名复用或创建项目并对齐 8 条 hash 路由（`/login#<route>`），只读口径（`steps` 空、`submitEnabled=false`、AI 默认关）；stdout 只输出 JSON（`projectId`/`inspectionId`/`runStartedAt`/`runFinishedAt`/`totalDurationMs` + 逐页 `page`/`routePath`/`status`/`durationMs`/`httpStatus`/`issueCount`/`consoleErrors`/`networkErrors`/`slowRequests`/`screenshot`），日志走 stderr；`--pages` 取子集时使用独立项目，不改主项目 routes；`--out` 仅允许写 `reports/` 下 |
| 真实系统复跑（复用项目，快速验证） | `scripts/rerun-real-system.mjs` | `SMOKE_BASE=http://<后端主机>:<后端端口> [WEB_BASE=http://<前端主机>:<前端端口>] node scripts/rerun-real-system.mjs` | 前置同真实系统验收；`SMOKE_BASE` 必填（无内置端口），未设 `WEB_BASE` 时只输出巡检 ID；新流程请优先用 8 页脚本 |
| 稳定性重复执行 | `scripts/stability-3x.mjs` | `node scripts/stability-3x.mjs` | 后端与靶站已启动 |
| 演示数据准备 | `scripts/seed-demo.mjs` | `node scripts/seed-demo.mjs` | 后端已启动；会创建项目并发起巡检 |
| 数据清理 | `scripts/reset-data.mjs` | `node scripts/reset-data.mjs [--all]` | 先确认数据归属；`--all` 连项目一起清 |
| 界面截图证据采集（req#2） | `scripts/capture-ui.mjs` | `node scripts/capture-ui.mjs --base-url http://<前端> --out <输出目录> --pages overview[,projects,…] --widths 1440,768,390 [--phase before\|after] [--scenario default\|empty\|loading\|error\|drawer\|filtered-empty\|records-empty\|issue-drawer] [--inspection-id <ID>]` | 前端与后端已启动；`--base-url` 或 `UI_BASE` 必填（缺失即退出，工作区前端 18000），`--out`、`--pages`、`--widths` 必填；`--pages` 含 `inspection-detail`/`report` 时需 `--inspection-id` 或 `UI_INSPECTION_ID`；浏览器默认系统 Edge（可用 `--browser`/`BROWSER_CHANNEL` 覆盖）。输出每张截图同时打印 `scrollWidth/clientWidth`、`h1` 数量与字号、侧栏宽度、抽屉开合等断言数据；default/drawer 场景出现 console error 时退出码为 1，`error` 场景注入了 500 响应故仅记录。三态/筛选/抽屉场景用锚定正则拦截接口（如 `/\/api\/projects(\?|$)/`），**不可用通配前缀**，否则 Vite 的 `/src/api/x.ts` 模块会被拦成 JSON 导致白屏（设计 §15）；运行结束打印「拦截记录」，应全部为 `/api/` 接口 |
| 概览 KPI 派生逻辑断言（req#2） | `scripts/check-kpi.mjs` | `node scripts/check-kpi.mjs` | 无需服务；Node >= 22.6（直接加载 `apps/web/src/utils/kpi.ts`，依赖内置类型擦除）；覆盖本地日期分组、前 7 日周期边界、环比与占比空值 |
| 令牌对比度实测（req#2） | `scripts/check-contrast.mjs` | `node scripts/check-contrast.mjs [--css <styles.css>]` | 无需服务；从 `apps/web/src/styles.css` 的 `:root` 解析令牌并按 WCAG 2.1 计算；正文/辅助文字阈值 4.5:1、控件边界 3:1，未达标退出码为 1 |

| 壳层与控件规则校验（req#2 T1，req#3 R1/R2 收紧） | `scripts/check-ui-rules.mjs` | `node scripts/check-ui-rules.mjs --base-url http://<前端> --inspection-id <巡检ID>` | 前端与后端已启动；`--base-url`/`UI_BASE` 与 `--inspection-id`/`UI_INSPECTION_ID` 必填。断言：①七条路由面包屑不重复当前页标题（用 h1 或过渡期 `.page-title` 判定，已验证七路由）且详情页保留上级；②概览、项目管理、巡检任务、异常列表四页存在**唯一 h1**（28px、字重 ≥600，不用 `.page-title` 兜底），其余三页在改为 h1 前按「标题唯一 + 文本一致」过渡判定；③概览 1440/768/390 档 KPI 卡内 `.kpi-icon`/`.kpi-spark`/`.spark-bar` 数量为 0；④390 档 KPI 卡间距 16px；⑤环形图严重度色点取自 `--uiai-chart-*` 且与 `--uiai-danger`/`--uiai-warning` 解耦；⑥三档无页面级横向滚动、零 console error；⑦列表页表格规范（表头 44px/13px、行 48px、工具条在卡片首行且操作右对齐到内容边界）；⑧列表页响应式（768 隐藏次要列；390 表格仅容器内滚动或完整适配、行操作列右固定）；⑨三态（空态两型 + 清除筛选、骨架行、错误重试）；⑩弹窗两段与抽屉三段结构及宽度（720px，390 为 390px）；⑪实体按钮与输入 40px（390 档 44px）。任一项不达标退出码为 1 |
| 接口响应结构规则单测（req#1 T4） | `apps/server/test/apiStructure.test.ts` | `npm run test`（按文件名 `vitest run test/apiStructure.test.ts`） | 无需服务；覆盖 A1~A4 判定矩阵、截断/不可读跳过、期望字段路径（数组下标与 `length`）、同 URL 合并与单页 3 条上限、白屏联动、证据 ≤4KB、非 2xx 不归 R11 |
| 接口响应结构冒烟（req#1 T4） | `scripts/smoke-api-structure.mjs` | `SMOKE_BASE=http://<后端> MOCK_BASE=http://<靶站> node scripts/smoke-api-structure.mjs` | 后端与靶站已启动，`SMOKE_BASE`/`MOCK_BASE` 均必填。靶站需以 `MOCK_PORT` 启动（默认 18003，端口占用即退出）并提供 `/api-broken`、`/api-invalid`、`/api-empty-body`、`/api-html-body`、`/api-large` 缺陷页；断言 A1~A4 命中且 high、白屏联动 `blankLinked`、正常页/正常接口零误报、R8/R7 不回归、截断不误报、3 轮签名一致；脚本自建项目并在结束时删除。不得写死端口 |
新增、修改、执行测试前先读本索引及 [用例说明模板](TEST_CASE.md)。必要的可复用脚本存入 scripts；新增或调整脚本同步用途、命令、环境、前置条件与覆盖风险。缺陷修复补对应回归验证，测试规模与变更风险匹配。

本索引随源码纳入 Git，维护可复用用例的执行方法。实际执行的提交 ID、环境、命令、结果和证据记录到项目主目录 reports/tests/，并在报告索引及任务记录交付；分别标记通过、失败、受阻、未验证。项目主目录使用引擎注入的绝对路径。

工作区端口及数据目录由引擎配置并注入当前项目 JSON。测试前按 [工程约定](../docs/engineering/ENGINEERING.md)核对测试身份和环境，测试后记录验证结果、数据归属与风险。
