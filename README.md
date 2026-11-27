# UI Inspector AI

AI 智能 Web 页面巡检与异常诊断平台（MVP）。

通过 Playwright 自动访问被巡检系统，采集截图、DOM、Console、Network，先用规则引擎做确定性检测，再由 AI 生成异常根因与修复建议，最终在 Web 管理平台展示巡检报告与异常证据。

当前进度：**阶段 0~6 全部完成并实测验收（100%）**。已接入真实 DeepSeek 模型与真实内网系统，详见 `docs/progress.md` 与 `docs/acceptance.md`。

req#1「巡检增强」在既有 8 条规则之上新增四类确定性检测（R9 视觉基线差异、R10 点击无响应、R11 接口响应结构、R12 表单提交异常），四类能力的实测数据与已知限制见 [`docs/acceptance.md`](docs/acceptance.md) A7 节；设计依据见 [`docs/design/req-01-inspection-enhancement.md`](docs/design/req-01-inspection-enhancement.md) 及各分册。

---

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 | Vue 3 + Vite + TypeScript + Element Plus + Vue Router + Pinia + Axios |
| 后端 | Node.js 24 + TypeScript + Fastify 5 + Zod |
| 浏览器自动化 | Playwright（使用系统 Edge，`channel: 'msedge'`，无需下载 Chromium） |
| 数据库 | SQLite（better-sqlite3） |
| 文件存储 | 本地 `storage/` |

## 目录结构

```
apps/web       Vue 管理平台
apps/server    Fastify 服务 + 巡检执行器 + 规则引擎 + AI 诊断
apps/extension Edge MV3 扩展（单页巡检入口）
packages/shared  Zod Schema / 类型 / 常量（前后端共用）
packages/browser-collector 页面内 DOM/遮挡采集（插件使用，服务端后续接入）
scripts/       冒烟测试等辅助脚本
seed/          阶段 6 演示靶站
storage/       截图、DOM 快照、报告（运行期生成）
data/          inspector.db（运行期生成）
docs/          架构、实施计划、进度、验收标准
```

## 快速开始

```bash
# 1. 安装依赖（Node >= 20.11）
npm install

# 2. 配置环境变量
copy .env.example .env      # Windows
# 按需修改 ALLOWED_HOSTS / AI_PROVIDER / AI_API_KEY

# 3. 同时启动前后端
npm run dev
```

- 管理平台：http://localhost:5173
- 后端 API：http://127.0.0.1:3001/api/health
- 数据库文件：`data/inspector.db`

> 后端默认监听 `127.0.0.1:3001`，Vite 已配置 `/api` 代理。若仅需后端：`npm run start:server`。

## 演示靶站（可选，用于自测巡检）

```bash
node seed/mock-site/server.mjs     # http://127.0.0.1:4000，账号 demo / demo123
```

包含 7 个页面并注入 7 类缺陷：`/orders` 水平溢出、`/dashboard` 破图、`/reports` Console 报错 + 接口 500、`/empty` 白屏、`/overlap` 元素遮挡、`/slow` 20s 超时、`/settings` 正常对照页。

在管理平台「项目管理」中新建项目：访问地址 `http://127.0.0.1:4000`，登录地址 `http://127.0.0.1:4000/login`，账号 `demo` / `demo123`，然后把上面 7 个路径加成巡检页面，即可在「巡检任务」发起巡检。

## 接入真实系统（已实测：心吉康平台）

真实系统常见两类"坑"，本项目已支持：

**1. 多步登录（账号密码 → 选机构 → 确认）**
在项目编辑页「登录配置」直接填写页面上的内容，不需要写选择器：

| 字段 | 示例 | 说明 |
| --- | --- | --- |
| 机构名称 | `2.5.1机构` | 登录后弹出「选择登录机构」时填写；巡检按页面文字选中该机构并自动点确认 |
| 登录成功文字 | `工作台` | 登录后页面上会出现的文字，用于确认进入系统；留空时自动判断 |

对应的 `loginConfig` 字段为 `orgName`、`successText`。账号框、密码框和登录按钮默认自动识别（常见 id / name / placeholder / 按钮文案）；只有页面结构特殊时才展开「更多登录设置（工程师）」手填选择器或登录后点击步骤。

**2. hash 路由页面（`/login#/workpanel`）**
页面的路径名恒为 `/login`，无法用"是否离开登录页"判断登录成功：填写「登录成功文字」（如 `工作台`）最直观，留空时系统在登录表单消失后自动判定。
巡检路由直接填完整 hash 路径：`/login#/workpanel`。

当前 `.env` 已配置该真实系统：

```env
ALLOWED_HOSTS=127.0.0.1,localhost,<真实系统主机>
AI_PROVIDER=deepseek
AI_API_KEY=sk-***
```

> 真实系统的测试账号、机构名、选择器请按你的环境替换；登录后若页面被阻断弹窗覆盖，规则会命中"元素遮挡"并交由 AI 诊断（本项目在真实系统上正是这样发现了一个 `ant-modal` 全屏遮罩缺陷）。

## 常用脚本

| 命令 | 说明 |
|---|---|
| `npm run dev` | 并行启动前后端（开发） |
| `npm run dev:server` / `npm run dev:web` | 单独启动 |
| `npm run typecheck` | 全部 workspace 的类型检查 |
| `npm run build` | 构建前端生产包 |
| `npm run build:extension` | 构建 Edge 扩展（输出 `apps/extension/dist`） |
| `node scripts/smoke-stage1.mjs` | 阶段 1 接口验收（需服务已启动） |
| `node scripts/smoke-stage2.mjs` | 阶段 2 巡检验收（需服务 + 靶站已启动） |
| `node scripts/smoke-stage3.mjs` | 阶段 3 规则验收（需服务 + 靶站已启动） |
| `node scripts/smoke-stage4.mjs` | 阶段 4 AI 诊断链路（默认 mock） |
| `node scripts/smoke-stage4-degrade.mjs` | AI 不可用降级验收（需以无效 Key 启动 3002 实例） |
| `node scripts/smoke-stage4-real.mjs` | 真实 Key 诊断验收（无 Key 自动跳过） |
| `node scripts/smoke-real-system.mjs` | 真实内网系统（心吉康平台「工作台」）接入验收 |
| `node scripts/smoke-stage5.mjs` | 阶段 5 统计/报告/导出验收 |
| `SMOKE_BASE=… MOCK_BASE=… node scripts/smoke-visual.mjs` | 视觉基线差异 R9 冒烟（40 项断言，需服务 + 靶站） |
| `SMOKE_BASE=… MOCK_BASE=… node scripts/smoke-api-structure.mjs` | 接口响应结构 R11 冒烟（32 项断言） |
| `SMOKE_BASE=… MOCK_BASE=… node scripts/smoke-click.mjs` | 点击无响应 R10 冒烟（36 项断言，含安全门与四信号） |
| `SMOKE_BASE=… MOCK_BASE=… node scripts/smoke-submit.mjs` | 表单提交 R12 冒烟（49 项断言，含 M1/M2/M3 三项提交判定用例；M3 覆盖成功文案与 `explicitError` 两面） |
| `SMOKE_BASE=… MOCK_BASE=… node scripts/smoke-req1.mjs --rounds 3` | 四类能力聚合回归：一次跑通 R9~R12 并做 3 轮签名比对 |
| `SMOKE_BASE=… EXTENSION_TOKEN=… SMOKE_TARGET_URL=… node scripts/smoke-adhoc.mjs` | 插件单页巡检冒烟（15 项断言） |
| `SMOKE_BASE=… MOCK_BASE=… EXTENSION_TOKEN=… node scripts/smoke-full-session.mjs` | 插件登录态全量巡检冒烟（12 项断言） |
| `SMOKE_BASE=… MOCK_BASE=… node scripts/smoke-plan.mjs` | 巡检方案版本/执行绑定冒烟（12 项断言） |
| `SMOKE_BASE=… MOCK_BASE=… node scripts/smoke-plan-discovery.mjs` | 页面发现→草稿→激活→按方案执行冒烟（11 项断言） |
| `node scripts/seed-demo.mjs` | 准备演示数据（创建一个项目并跑完整巡检） |
| `node scripts/reset-data.mjs [--all]` | 清理巡检数据与产物（`--all` 连项目一起清） |
| `npm run test` | 规则引擎 + AI 层单元测试（Vitest） |

## 浏览器插件：单页巡检（P0）

开发/测试在任意已登录页面点一下插件，即可采集当前页并交给本地服务跑 12 条规则，无需配置选择器。

1. 启动后端：`npm run start:server`（或 `npm run dev`）。
2. 构建扩展：`npm run build:extension`。
3. Edge 打开 `edge://extensions` → 开启“开发人员模式” → “加载解压缩的扩展” → 选择 `apps/extension/dist`。更新扩展代码后需点一次“重新加载”；全量巡检需要“读取 Cookie”权限，首次会提示，选允许。
4. 打开目标页面，点击工具栏里的 UI Inspector AI 图标。首次在该站点巡检会申请站点权限并重载一次页面，以便完整采集 Console 与首屏请求。
5. 在弹窗里填写服务地址（默认 `http://127.0.0.1:3001`）、连接 token（后端启动日志或 `data/extension-token`）、管理平台地址。
6. 点“开始巡检”；结果可复制为缺陷描述，或跳转管理平台查看证据。
7. 窗口下方「全量巡检」可用当前登录态跑该项目全部页面：Cookie 与 localStorage 只在任务内存中使用，默认 10 分钟未开始即按过期处理。

约束与已知边界：

- 单页巡检按采集时的视口判定；当前没有与 1440×900 基线做视觉比对，报告会标“视觉比对未执行”。
- 单页不自动点击，因此 R10 点击无响应、R12 表单提交无结论。
- 全量巡检复用项目现有 `routes`，还没有方案（Plan）编辑与发现；页面清单仍在管理平台维护。
- 首次授权后该站点会保留轻量采集脚本（MAIN 世界 + 隔离世界），用于后续直接巡检；不再需要时可在 `edge://extensions` 的站点访问中移除。
- 插件通过 `X-UIAI-EXT-TOKEN` 访问 `/api/extension/*`，服务端只监听本机；`EXTENSION_ENABLED=false` 可整体关闭该通道。

## 巡检方案（Plan）

每个项目有一条可版本化的巡检方案，全量巡检执行的是方案快照，而不是运行时的最新页面清单。

- 项目管理 → 新增项目 / 配置进入独立编辑页；页面、登录、交互都在同一页维护，底部「保存并应用」后巡检按新方案执行。
- 方案页面带稳定身份 `canonical`：去掉查询串、把数字/UUID/长十六进制段归一为 `:id`，保留 hash 路由；同 canonical 只保留首条，避免 `/orders/1` 与 `/orders/2` 重复巡检。
- 「巡检页面」里的「自动发现页面」按项目登录配置只读扫描首页链接和菜单，并补齐**点击后 URL 变化**的跳转页；结果以系统实际菜单为准重建页面列表，同路径页面已发现的交互会保留。
- 每个页面后的「发现交互」只扫描该页面的同 URL 状态（弹窗、Tab、查询结果等），每个状态记录到达步骤并随方案冻结；执行时每个状态生成一条页面结果，视觉基线暂不比对状态变体。
- 「发现交互」优先让 AI 从页面元素清单中挑选值得巡检的交互并命名，服务端逐个点击验证后写入草稿；筛选类交互会组成「填写输入框 → 点击查询」多步，固定测试值、允许空结果；AI 未启用/失败时自动回退规则扫描。
- 分页和关注/收藏候选会单独加入；分页/星标的真实点击验证仍在完善。
- 页面卡展开「查看与编辑交互」后，每个交互显示为「点击「我的患者」」这样的步骤行，可启停/删除；「+ 手动添加交互」通过「选择页面元素」从当前页面按钮/链接/Tab 中选，直接生成独立交互，不需要业务用户写 `#selector`；页面顺序步骤收进「顺序步骤（工程师）」。
- 发现只读：跳过退出/删除/新增/保存/提交/审批/支付/下载等危险文案，单次最多 5 个页面 × 4 个控件，结果同样落草稿、人工确认后应用。
- 点「保存并应用」时服务端会把项目 `routes` 与交互配置同步为方案内容，避免之后保存项目时用旧 routes/步骤覆盖方案；全量任务始终按执行方案运行。
- 交互步骤随方案冻结：草稿内可给每页增删步骤、切换「允许提交」；「保存并应用」会生成/更新执行方案版本。
- 巡检任务记录 `planId`/`planVersion`，任务详情显示「方案 vN」；执行中不读取最新方案。
- 编辑页页头显示当前草稿版本；历史方案仍保存在数据库，可经 `GET /api/projects/:id/plans` 查询。

**限制**：页面发现只做首页链接扫描 + 最多 15 次菜单点击，仍可能漏掉懒加载/需多级悬停的入口；交互发现只支持单步到达的同 URL 状态，多步流程和状态变体的视觉基线暂不支持；查询参数目前全部剥离，依赖 query 区分页面的系统需等白名单参数；每页最多 5 步、全方案最多 80 步（同步到项目级交互配置时取前 25 步）。

## 关键配置（`.env`）

| 变量 | 说明 |
|---|---|
| `ALLOWED_HOSTS` | **必填**，可巡检域名白名单（逗号分隔）。非白名单一律拒绝 |
| `CONFIG_SECRET` | 项目密码加密密钥（AES-256-GCM），生产必须替换 |
| `AI_ENABLED` | 关闭后巡检与规则检测照常运行 |
| `AI_PROVIDER` | `mock` / `deepseek` / `openai`（后两者为 OpenAI 兼容接口） |
| `AI_API_KEY` | AI 密钥，为空时诊断/交互发现自动降级，不影响巡检 |
| `DISCOVERY_AI_ENABLED` | AI 交互发现独立开关，默认 `true`；关闭后退化为规则扫描 |
| `BROWSER_CHANNEL` | 默认 `msedge`；改为 `chromium` 需先 `npx playwright install chromium` |
| `EXTENSION_ENABLED` | 默认 `true`；关闭后不注册 `/api/extension/*` |
| `EXTENSION_TOKEN` | 插件连接 token；为空时自动生成到 `data/extension-token` |
| `EXTENSION_SESSION_TTL_MS` | 插件登录态在队列中的最长等待，默认 `600000` |

## 设计约束

- 零侵入：不要求被巡检系统改源码、不新增其后端功能。
- 默认只读巡检：不自动点击删除 / 审批 / 支付等危险操作。
- AI 可选：AI 不可用时基础巡检与规则检测必须完整可用。
- 密码不落明文：仅加密存储，接口只返回 `hasPassword`。

详细设计与分期计划见 [`docs/architecture.md`](docs/architecture.md) 与 [`docs/implementation.md`](docs/implementation.md)。
