# 插件优先巡检与双 Agent 报告诊断设计

状态：P1 页面/菜单/跳转页发现、A2 单步同页状态与步骤可视化、元素选择器、AI 交互发现（阶段 1，含 fill→click 多步）已接入并实测；关注星标/分页验证、状态级基线、悬浮层、共享采集包待做
适用：第一批用户为开发与测试；本地服务不打包分发；不做无人值守
编写：架构师；最后更新：2026-11-26

本文件定义“浏览器插件优先”巡检方向的模块边界、执行时序、数据与接口契约、安全约束和任务拆分。既有 12 条确定性规则的判定逻辑与阈值不变；本方案只改变“怎么进入巡检、怎么形成方案、怎么解释结果”。

---

## 0 结论摘要

方向可行，但必须守住三条边界：

1. **插件是入口，不是执行器。** 单页巡检的采集在页面内完成，判定、基线、存储、报告由本地服务承担；全量巡检仍由 Playwright 在受控视口内执行。
2. **登录态接管取代登录选择器。** 开发/测试在浏览器里正常登录后，插件把会话交给本地服务，不再要求填写 `usernameSelector`、`postLoginClicks` 等配置。
3. **Agent 只做“方案”和“解释”，不做“判定”。** 规则结论是事实层；报告与诊断由 Agent 在事实之上生成，必须带证据引用，AI 不可用时全链路降级但可用。

一句话架构：**插件采集与确认 → 本地服务执行 12 条规则 → 方案冻结后重放 → 报告 Agent 与诊断 Agent 在证据之上解释。**

---

## 1 目标与范围

### 1.1 目标

| # | 目标 | 可验收口径 |
| --- | --- | --- |
| G1 | 降低配置专业度 | 新站点首次巡检必填字段 ≤3 个（地址、页面勾选、确认）；不要求填任何 CSS 选择器 |
| G2 | 单页即检 | 开发在任意已登录页面点击插件即可得到本页规则结论、证据与缺陷描述 |
| G3 | 全量可回归 | 全量巡检重放已确认的巡检方案，结果与本方案版本绑定、可跨次对比 |
| G4 | 报告自动化 | 报告由 Agent 生成叙述与优先级，数字与证据由服务端注入，可导出 |
| G5 | 诊断升级 | 诊断从“逐条摘要”升级为“按根因聚类 + 证据引用”，减少重复结论 |

### 1.2 非目标（本轮明确不做）

| 项 | 处置 | 原因 |
| --- | --- | --- |
| 纯插件完成全量巡检 | 不做 | 插件无法稳定控制视口、截图与后台任务，结果不可比；见 §4.4 |
| 本地服务打包为安装包/托盘程序 | 不做 | 第一批用户为开发与测试，`npm run` 可接受；后续再议 |
| 定时巡检、CI 触发、无人值守 | 不做 | 已确认无此需求；因此不保留凭据托管与长期会话 |
| 让 Agent 自动执行删除/审批/支付类操作 | 不做 | 沿用只读边界与危险动作拒绝 |
| 视觉大模型分析截图 | 不做 | 沿用像素比对 + Agent 解释，不引入视觉模型 |
| 修改被巡检系统源码或注入埋点 | 不做 | 零侵入约束不变 |
| 业务数据正确性断言 | 不做 | 本轮只做到“页面可用性 + 语义断言（P3）” |

### 1.3 与现有能力的关系

- 12 条规则（R1~R12）、`runRules`、`applyVisualSuppression`、视觉基线、诊断管道全部复用；规则代码不改判定逻辑。
- 现有“项目 + 表单登录 + 手工 routes”的链路保留，作为历史项目与无插件场景的兼容路径。
- 新链路以“站点（项目）+ 巡检方案 + 会话”为输入，不要求用户理解 routes、selector、字段路径。

---

## 2 总体架构

```
┌──────────────────────── Edge 扩展（MV3） ────────────────────────┐
│ UI（独立窗口 / 页面内悬浮）：巡检本页 / 站点方案 / 历史            │
│ 内容脚本：DOM 摘要 · 遮挡候选 · Console · 网络样本 · 页面快照      │
│ Service Worker：会话导出 · 截图 · 调本地服务 · 权限与 token 管理    │
└──────────────────────────────┬────────────────────────────────────┘
                               │ http://127.0.0.1:<PORT> + X-UIAI-EXT-TOKEN
┌──────────────────────────────▼────────────────────────────────────┐
│ 本地服务（现有 Fastify + Playwright + SQLite + storage）           │
│  路由层：/api/extension/*（鉴权）· /api/projects/:id/plans         │
│  执行层：Playwright 受控视口 → 采集 → 12 条规则 → issues           │
│  方案层：Plan 草稿 / 激活 / 版本 / 重放                            │
│  解释层：报告 Agent · 诊断 Agent（聚类）· 降级模板                  │
└────────────────────────────────────────────────────────────────────┘
```

### 2.1 分层原则

沿用现有“inspector 只采集、rules 只判断、ai 只解释、reports 只聚合”，并追加一条：

- **采集层双运行时，判定层只有一份。** 页面内采集代码由 `packages/browser-collector` 提供，Playwright 与内容脚本共同引用；规则只在本地服务执行，插件不内置规则，避免两套判定漂移。

### 2.2 模块边界

| 模块 | 新增/修改 | 职责 | 边界 |
| --- | --- | --- | --- |
| `apps/extension/`（新） | 新增 | MV3 清单、内容脚本、双载体 UI（独立窗口 / 页面内悬浮）、会话导出、截图、调用本地服务 | 不含规则判定；不直连数据库 |
| `packages/browser-collector/`（新） | 新增 | 页面内 DOM 摘要、遮挡候选、Console/网络样本采集、快照裁剪；纯浏览器 API | 不依赖 Node、不依赖 Playwright |
| `packages/shared/src/extension.ts`（新） | 新增 | 插件与本地服务的请求/响应 Zod Schema、Plan Schema、报告 Schema | 不引 Node/浏览器 API |
| `apps/server/src/routes/extension.ts`（新） | 新增 | `/api/extension/*` 鉴权、单页上报、会话全量、站点上下文 | 统一响应包；不内联规则 |
| `apps/server/src/routes/plans.ts`（新） | 新增 | 方案草稿、编辑、激活、发现 | 校验与版本约束 |
| `apps/server/src/modules/plan/`（新） | 新增 | Plan 读取、页面身份归一、重放映射、与存量 routes 兼容 | 不采集、不判定 |
| `apps/server/src/modules/extension/session.ts`（新） | 新增 | `storageState` 校验、内存会话、TTL、`createContext` 注入 | 不落库、不日志输出 |
| `apps/server/src/modules/ai/reportAgent.ts`（新） | 新增 | 报告叙述生成、证据引用校验、降级模板 | 数字由服务端注入，不自行计算 |
| `apps/server/src/modules/ai/clusterDiagnose.ts`（新） | 新增 | 根因聚类键、聚类诊断调用 | 不改逐条诊断的既有契约 |
| `apps/server/src/modules/inspector/{collector,runner,login}.ts` | 修改 | 改用共享采集包；`createContext` 接受 storageState；按 Plan 遍历；ad-hoc 分支 | 规则判定逻辑不动 |
| `apps/server/src/modules/visual/baseline.ts` | 修改 | 比对入口支持“已有截图文件”，供 ad-hoc 使用 | 基线键规则不变 |
| `apps/server/src/db/` | 修改 | 新增列/表，`SCHEMA_VERSION` 2 → 3 | 只加不删 |
| `apps/web/src/views/` | 修改 | 方案编辑与确认、报告叙述展示、ad-hoc 记录展示 | 遵循 UI 规范 |

---

## 3 关键设计决策

| 编号 | 决策 | 理由 | 代价 |
| --- | --- | --- | --- |
| D1 | 插件优先，不做插件唯一 | 全量巡检需要受控视口、稳定截图、可恢复长任务，插件做不到 | 用户需跑一次本地服务 |
| D2 | 登录态接管为主路径，表单登录降为兼容/兜底 | 开发与测试本来就在浏览器登录，导出会话比配选择器可靠且便宜 | 会话有 TTL，全量需当场发起 |
| D3 | 巡检方案冻结为版本化 Plan，全量 = 重放 | 保证跨次可比、可回归、可审计 | 首次接入需人工确认一次 |
| D4 | 采集单源、判定单点 | 插件与服务共用一份页面采集代码，但判定只在服务端执行，避免两套规则漂移 | 需要抽出共享采集包；离线时插件只能采集不能判定 |
| D5 | ad-hoc 单页记录与全量记录隔离 | 避免临时抽查污染趋势与基线统计 | 报告需分开展示 |
| D6 | Agent 只解释、不判定 | 可信底座是确定性规则；Agent 幻觉一次就会毁掉信任 | Agent 输出需 schema + 证据校验 |
| D7 | 不做无人值守 | 已确认无需求；省掉凭据托管、长期会话、定时调度 | 无，属于主动裁剪 |

---

## 4 插件设计

### 4.1 运行形态与权限

- Manifest V3，目标浏览器 Edge（Chromium 114+），与现有 `channel: 'msedge'` 一致。
- **UI 双载体：默认独立窗口，可选页面内悬浮；不使用停靠式侧边栏。** 原生 `chrome.sidePanel` 只能停靠、没有悬浮 API；停靠会压缩页面宽度、触发响应式重排，导致布局规则与视觉基线失真，直接排除。

| 载体 | 视口 | 采集污染 | 使用场景 |
| --- | --- | --- | --- |
| 独立窗口（默认） | 不变 | 无 | 单页完整巡检、全量发起、方案与报告 |
| 页面内悬浮（可选） | 不变（`fixed` 不重排） | 有，采集前隐藏面板 | 开发边改边看、快速复检 |

- **独立窗口**：工具栏图标点击后打开 `chrome.windows.create({ type: 'popup' })` 的扩展页。全量发起、方案查看与报告入口放在这里。
- **页面内悬浮**：内容脚本在 `document.documentElement` 上挂 `attachShadow({ mode: 'closed' })` 宿主，面板 `position: fixed`，不改 `innerWidth`、不触发重排；支持折叠为圆球、拖动与按 origin 记忆位置；页面导航后面板消失，需重新打开。
- **载体切换**：设置项 `uiMode: 'window' | 'overlay'`。`window` 模式下点击工具栏图标打开独立窗口；`overlay` 模式下点击图标在当前页显示悬浮面板，面板内保留“在窗口中打开”入口，两种载体随时可切。
- **悬浮模式的采集时序必须包含隐藏步骤**：`隐藏面板 → 2×requestAnimationFrame → 采集 DOM/遮挡 + 截图 → 恢复面板`。面板会挡住 `elementsFromPoint` 的命中结果并进入截图，不隐藏会直接污染重叠规则与视觉证据。
- **悬浮模式不使用 iframe**：`chrome-extension://` iframe 可能被页面 `frame-src` CSP 拦截；UI 由内容脚本直接渲染进 Shadow DOM，网络请求统一经 `chrome.runtime.sendMessage` 交给 Service Worker，绕开页面 `connect-src` 限制。
- **两种载体共用同一套采集、上报与结果渲染代码**，仅 UI 宿主不同；载体选择写入 `chrome.storage.local`，默认 `window`。
- 权限最小集：`activeTab`、`scripting`、`cookies`、`storage`、`tabs`、`windows`。站点访问使用 `optional_host_permissions`，按站点由用户显式授权；不声明 `<all_urls>`。
- P0 不申请 `debugger` 权限；严格视口模式作为可选能力放在 P1，见 §4.4。
- 内网分发：P0 用“加载解压扩展”；后续可用 Edge 策略 `ExtensionInstallForcelist` 强制安装，不在本轮范围。

### 4.2 三个动作

| 动作 | 触发 | 行为 | 产出 |
| --- | --- | --- | --- |
| 巡检本页 | 工具栏图标或悬浮面板 → 当前标签页 | 隐藏面板（悬浮模式）→ 采集当前页（含当前交互状态）→ 上报本地服务 | 规则结论、证据、缺陷描述、可选诊断 |
| 导入会话并全量巡检 | 独立窗口或悬浮面板 → 选择方案 → 开始 | 导出当前站点会话 → 交给本地服务按 Plan 执行 | 巡检任务与报告 |
| 站点上下文 | 打开任一载体时 | 查询本地服务：是否已有项目/方案/上次巡检 | 一键巡检、方案状态、历史入口 |

### 4.3 采集能力与缺口

| 能力 | 实现 | 缺口与处置 |
| --- | --- | --- |
| DOM 摘要 / 遮挡候选 | `packages/browser-collector` 在页面内执行，产出与 Playwright 一致的 `DomSummary` 与 `overlaps`；悬浮模式先隐藏面板 | 无 |
| Console | 内容脚本在 `document_start` 注入，包装 `console.error/warn`、`window.onerror`、`unhandledrejection` | 注入前已产生的日志取不到：首次在某站点启用时提示“需刷新页面以完整采集”，并记录 `consoleSince` 时刻 |
| 网络 | `chrome.webRequest` 观察状态码/失败/耗时；页面世界脚本包装 `fetch`/`XMLHttpRequest` 读取同源或允许 CORS 的响应体 | 跨域且无 CORS 的响应体不可读：标记 `unreadable`，跳过 R11 结构断言，与现有语义一致 |
| 截图 | `chrome.tabs.captureVisibleTab`，按 `devicePixelRatio` 归一化到 CSS 像素；首次巡检在重载前截图（`activeTab` 随导航失效） | 仅可视区；与现有 `fullPage: false` 口径一致；滚动态覆盖不在单页范围 |
| 页面快照 | `document.documentElement.outerHTML`，上限 2MB | 超出截断并标记，不影响规则 |
| 交互步骤 | 单页巡检不自动点击；用户操作后的状态即采集状态 | R10/R12 在 ad-hoc 下无输入，天然不产出，报告需声明 |

### 4.4 视口与截图一致性

这是插件方案最容易失真的一处，单独立规则：

1. 内容脚本上报 `window.innerWidth/innerHeight`（CSS 像素）与 `devicePixelRatio`；截图按 CSS 像素归一化。
2. 若视口不是 1440×900：布局类规则仍按实际视口判定，但**视觉比对跳过**，`visualDiff.status='skipped'`、`reason='viewport_not_comparable'`，报告明确标注“本页结论基于 N×M 视口，未做基线对比”。
3. P1 提供“严格视口模式”：经 `debugger` 权限调用 `Emulation.setDeviceMetricsOverride({ width: 1440, height: 900, deviceScaleFactor: 1 })`，采集后恢复。该模式会在页面顶部显示调试提示条，默认关闭，由用户在设置中开启。
4. 基线唯一键保持 `(project_id, route_path)` 且尺寸固定 1440×900；不因 ad-hoc 引入多视口基线，避免基线爆炸。

### 4.5 与本地服务连接

- 默认地址 `http://127.0.0.1:3001`，可在扩展设置中修改；地址与 token 存 `chrome.storage.local`。
- 服务端首次启动生成随机 token，写入 `data/extension-token`（gitignored），启动日志与“插件连接”设置页展示；可用环境变量 `EXTENSION_TOKEN` 覆盖。
- 所有 `/api/extension/*` 要求 `X-UIAI-EXT-TOKEN`；缺失或错误返回 401，不返回任何业务数据。
- CORS 仅对 `/api/extension/*` 放行 `chrome-extension://` 来源；预检请求允许该自定义头。
- 扩展未连接时：任一载体提示启动命令与 token 位置，提供“重试”；不静默失败。

---

## 5 登录态接管

### 5.1 数据形状

直接使用 Playwright 的 `storageState` 结构，不发明新协议：

```json
{
  "cookies": [
    { "name": "SESSION", "value": "…", "domain": "host", "path": "/", "expires": -1, "httpOnly": true, "secure": true, "sameSite": "Lax" }
  ],
  "origins": [
    { "origin": "https://host", "localStorage": [{ "name": "token", "value": "…" }] }
  ]
}
```

`browser.newContext({ storageState })` 原生支持该结构，服务端只需在 `createContext` 增加可选参数。

### 5.2 流程

1. 用户在目标站点正常登录（含验证码、SSO、多步机构选择，均不干预）。
2. 点击插件“导入会话并全量巡检”，插件请求 `cookies` 权限范围内该站点的 Cookie，并从当前页内容脚本读取 `localStorage`。
3. 插件把 `storageState` 连同 `projectId`、`planId` 一次性 POST 给本地服务。
4. 服务端校验域名白名单，创建巡检任务并立即用该会话创建 Context；任务结束关闭 Context。
5. 会话**只驻留内存**，不写数据库、不写日志、不返回给任何接口。

### 5.3 安全约束

1. 只导出与目标站点同源/同域的 Cookie，不导出其他站点。
2. `storageState` 字段在日志中按敏感字段整体屏蔽；错误信息只报“会话无效”，不回显内容。
3. 任务串行队列等待超过 10 分钟仍未开始，会话视为过期，任务以 `SESSION_EXPIRED` 失败，提示重新导入。
4. `ALLOWED_HOSTS` 校验先于会话使用；白名单外直接 403。
5. 不提供“保存会话供以后使用”的选项；后续若需要定时巡检再单独设计凭据托管。

### 5.4 失效处理

| 场景 | 行为 |
| --- | --- |
| 会话缺失或结构非法 | 400 `SESSION_INVALID`，不创建任务 |
| 会话过期/被踢下线 | 页面会落到登录页，按普通页面结果落库；不额外做登录页判定，避免已登录的 hash 路由（`/login#/app`）被误杀 |
| 全量中途多页跳登录 | 不提前中断；报告展示各页实际 URL 与截图，由用户重新登录后导入 |
| 表单登录项目走旧链路 | 行为不变，不受本方案影响 |

---

## 6 巡检方案（Plan）

### 6.1 Schema

```ts
interface InspectionPlan {
  version: 1;
  authMode: 'storageState' | 'form' | 'none';   // 仅声明，实际会话由发起时注入
  viewport: { width: 1440; height: 900 };
  pages: PlanPage[];
  notes?: string;                                // ≤2000，方案说明
}

interface PlanPage {
  id: string;            // 稳定 ID：canonical 的 SHA-1 前 8 位
  name: string;          // ≤60，展示名
  path: string;          // 可访问路径（含 query 白名单），与现有 routes[].path 同义
  canonical: string;     // 页面身份，见 §6.2
  enabled: boolean;      // 默认 true
  steps: InteractionStep[];   // 复用现有 Schema，routePath 必须等于 path；单页 ≤5
  checks?: { visual?: boolean; interaction?: boolean };
}
```

Plan 以整份 JSON 存库，不做字段级拆表；页面数量上限 100，与现有 `routes` 上限一致。

P1 基础版实际落库为 `version`、`submitEnabled` 与 `pages`（`id/name/path/canonical/enabled/steps`）；`authMode`、`viewport`、页面级 `checks` 暂由项目配置与固定 1440×900 承担，后续版本再迁入方案。

### 6.2 页面身份归一

同一页面在不同入口下路径不同（`/orders/123`、`/orders/456`），必须归一后才能做基线、趋势和去重：

1. 去掉 hash 中非路由部分；保留 hash 路由（如 `/login#/workpanel`）。
2. 查询串默认全部剔除；方案可声明白名单参数（如 `?tab=detail`），白名单内参数按名排序保留。
3. 路径中的 UUID、纯数字段、长十六进制段替换为 `:id`。
4. 归一时同时保留原始 `path` 用于访问，`canonical` 用于身份、基线键与去重。
5. 同一 canonical 只允许一个启用页面；发现重复时保留首个，其余标记 `duplicate` 并在确认界面提示。

### 6.3 发现流程（P1）

1. 服务端用会话打开首个已配置页面（无页面时用 `baseUrl`；真实系统工作台常挂在 `/login#/...`，直接开 `baseUrl` 会落到登录页），采集同源链接与可见菜单文本；对菜单做受限点击探索（同源、≤15 次、跳过危险文案）。
2. 按 §6.2 归一去重，产出候选页面与来源（`link` / `menu` / `route`）。
3. AI 可用时由 Agent 为候选分组、命名、剔除明显非页面项（登出、下载、外链）；AI 不可用时用菜单文本与路径生成名称，流程不阻塞。
4. 生成 Plan 草稿（`status='draft'`），在管理平台以勾选表展示；用户确认后激活。
5. 发现过程不写入 issues、不占用正式巡检记录；失败只影响草稿生成。

P1 基础版实现第 1 条的“同源 `<a href>` 采集 + 菜单容器内 ≤15 次安全点击展开 + 安全按钮跳转页”与第 2/4/5 条；A2 单步同页状态已记录为 `PlanPage.states`，每个状态生成一条执行结果；多步状态、状态级视觉基线、AI 分组命名尚未做。

### 6.4 执行与版本绑定

- `inspections` 新增 `plan_id`、`plan_version`；任务开始时记录，执行中不回读最新 Plan，保证一次任务内方案不变。
- 无 Plan 的历史项目：`plan_version=0`，按 `projects.routes` 执行，行为与现状一致。
- 计划激活后旧版本置 `archived`，历史任务仍可按旧版本追溯。
- 单页 ad-hoc 不要求 Plan；若所属项目已有 Plan 且 canonical 命中，则复用该页配置与基线。

### 6.5 与存量 routes 的兼容

- 首次为存量项目创建 Plan 时，用 `routes` 生成 `pages`，`canonical` 由路径推导，`steps` 取现有 `interactionConfig` 中同 `routePath` 的步骤。
- 激活 Plan 后，`projects.routes` 不再是巡检依据，但保留字段用于旧版本回滚与展示兼容；激活时由服务端回写为方案页面，避免下次保存项目用旧 routes 覆盖方案。后续编辑以 Plan 为准，避免双写。
- 项目创建校验放宽：允许 `routes` 为空，但运行期必须满足“有激活 Plan 或 routes 非空”，否则 400 `NO_INSPECTION_TARGET`。

---

## 7 单页 ad-hoc 巡检

### 7.1 时序

```
用户点击“巡检本页”
  → 悬浮模式：隐藏面板 → 2×requestAnimationFrame（独立窗口无此步）
  → 内容脚本：采集 DOM 摘要/遮挡/Console/网络/快照（含当前交互状态）
  → Service Worker：截图 + 归一化视口，组装 payload
  → POST /api/extension/adhoc-inspections
  → 服务端：白名单校验 → 定位/创建项目 → 写截图与快照
  → runRules（interactions=[]，apiExpectations/visualConfig 取项目配置）
  → 视觉比对（视口匹配才比对，否则 skipped 并记原因）
  → 写 inspections(kind='adhoc') + page_results + issues
  → 可选：同步逐条诊断（≤5 条，超时降级）
  → 返回结果摘要与证据 URL
  → 悬浮模式：恢复面板（放在 finally，采集或截图失败也必须恢复）
```

整个请求同步完成，目标耗时 ≤3 秒（不含诊断）；诊断异步或按需触发。

### 7.2 请求契约

```ts
interface AdhocInspectionRequest {
  url: string;                     // http/https，必须命中 ALLOWED_HOSTS
  title: string;
  capturedAt: string;              // ISO
  viewport: { width: number; height: number; devicePixelRatio: number };
  screenshotDataUrl: string;       // PNG dataURL，≤3MB
  domSummary: DomSummary;          // 复用 shared Schema
  overlaps: OverlapCandidate[];    // ≤50
  consoleLog: ConsoleEntry[];      // ≤200
  networkLog: NetworkEntry[];      // ≤200
  apiResponses?: ApiResponseSample[]; // ≤50，单条 ≤256KB
  htmlSnapshot?: string;           // ≤2MB，超出截断
  projectId?: string;              // 缺省按 origin 匹配
  routeHint?: string;              // 缺省用 canonical 推导
}
```

约束：

1. 单请求体上限 8MB（现有全局 2MB 不变，仅该路由单独设置）；超限 413。
2. `screenshotDataUrl` 必须是 `data:image/png;base64,` 前缀，解码后校验 PNG 魔数，不做远程抓取。
3. `domSummary`、`consoleLog`、`networkLog` 全部经 Zod 校验，超长直接拒绝而非静默截断（截图与快照除外，按上表截断）。
4. 服务端不访问 `url`，只把它作为身份与证据字段，避免被当作 SSRF 入口。

### 7.3 归属与展示

- 按 `origin` 匹配项目；无匹配时返回 409 `PROJECT_NOT_FOUND`，插件引导“创建项目”（名称默认取 hostname，`loginType='none'`，routes 为空）。
- 每次 ad-hoc 生成一条独立 `inspections` 记录（`kind='adhoc'`、`total_pages=1`），在项目详情以“单页巡检”分组展示。
- **趋势统计只统计 `kind='full'`**；ad-hoc 不计入首页趋势与项目健康分，避免抽查污染。
- ad-hoc 记录可被引用进报告，作为“本轮补充证据”，但不参与“上次全量对比”。

### 7.4 差异声明

报告与详情页必须显式标注 ad-hoc 的边界：

- 结论基于“用户当时的页面状态”，不保证可重放；
- Console 可能从注入时刻开始采集；
- 视口不匹配时未做视觉比对；
- 未执行交互步骤，因此 R10/R12 无结论。

这四条是可信度的前提，不能省略。

---

## 8 报告与诊断 Agent

### 8.1 分工

| Agent | 输入 | 输出 | 不做什么 |
| --- | --- | --- | --- |
| 报告 Agent | 服务端注入的事实 JSON：任务、页面、issues、聚类诊断、上次全量对比、方案版本 | 叙述、Top 风险排序、页面备注、修复建议、数据缺口 | 不计算数字、不新增 issue、不修改严重级别 |
| 诊断 Agent | 一个根因簇的证据包：涉及页面、规则、Console/网络样本、接口响应预览、基线差异、历史同类 | 根因、影响范围、修复建议、置信度、证据引用 | 不否决规则结论；只能标“误报候选”并给证据 |

### 8.2 报告输出与约束

```ts
interface ReportNarrative {
  headline: string;                       // ≤80
  summary: string;                        // ≤800
  topRisks: { title: string; severity: Severity; issueIds: string[]; pageIds: string[]; reason: string }[];
  pageNotes: { pageId: string; note: string }[];
  suggestions: { action: string; priority: 'now' | 'next' | 'later'; evidenceRefs: string[] }[];
  dataGaps: string[];                     // 未验证项、缺证据项
}
```

校验与约束：

1. 输出必须通过 Zod；两次失败后降级为模板。
2. `issueIds`、`pageIds`、`evidenceRefs` 必须存在于本次任务，服务端校验并剔除无效引用，记录 `droppedRefs` 数量。
3. 所有数量、比率、对比差值由服务端计算并以 `facts` 形式注入；Prompt 明确禁止模型自行推导数字。
4. AI 关闭或超时：使用确定性模板（任务概要 + 按规则聚合的计数 + 证据链接），状态 `fallback`，报告页不显示“AI 生成”标识。
5. 报告生成在任务结束后异步执行，不阻塞巡检完成；生成失败只影响叙述区。

### 8.3 诊断聚类

P2 先做确定性聚类，再由 Agent 解释，避免“每条 issue 一次调用”的成本与重复结论：

- 聚类键：`(ruleId, issue.type, canonical, 归一化错误签名)`。网络类按“方法 + 路径模式 + 状态码”，Console 类按“错误消息去变量”，布局类按“规则 + 页面”。
- 每个簇取代表证据：最多 3 条 issue、每页 1 张截图、≤5 条相关网络/Console 样本。
- 只对 `high`/`medium` 且簇大小 ≥1 的簇调用，单次任务上限 10 簇；超出按簇大小与严重级别截断并记 `dataGaps`。
- 聚类结果是新增表 `diagnosis_clusters`，逐条 `diagnoses` 保持现状，二者在详情页合并展示：簇给根因，单条给定位。
- 后续（P2.5）可给诊断 Agent 增加证据查询工具；本轮先做“证据包一次性注入”，范围更可控。

### 8.4 降级与预算

| 场景 | 行为 |
| --- | --- |
| AI 关闭 | 报告用模板；诊断保持 `ai_status='skipped'`；巡检与证据完整 |
| 报告生成超时/失败 | 报告页展示模板与原始事实，标注“叙述生成失败” |
| 单簇诊断失败 | 该簇标记 `failed`，其余继续；不影响 issue 展示 |
| 预算 | 单任务报告 ≤1 次调用；聚类诊断 ≤10 次；单次输入 ≤32KB（证据包裁剪） |

---

## 9 数据模型

`SCHEMA_VERSION` 2 → 3；`schema.sql` 对新库直接包含，存量库按 `PRAGMA table_info` 补列。

```sql
-- 巡检类型与方案绑定
ALTER TABLE inspections ADD COLUMN kind TEXT NOT NULL DEFAULT 'full';   -- full | adhoc
ALTER TABLE inspections ADD COLUMN plan_id TEXT;
ALTER TABLE inspections ADD COLUMN plan_version INTEGER;                -- 0 = 存量 routes
ALTER TABLE inspections ADD COLUMN session_source TEXT;                 -- extension | form | none
ALTER TABLE page_results ADD COLUMN viewport_width INTEGER;
ALTER TABLE page_results ADD COLUMN viewport_height INTEGER;
ALTER TABLE page_results ADD COLUMN capture_source TEXT;                -- playwright | extension

ALTER TABLE projects ADD COLUMN active_plan_id TEXT;

CREATE TABLE IF NOT EXISTS inspection_plans (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision      INTEGER NOT NULL,
  status        TEXT NOT NULL,              -- draft | active | archived
  plan_json     TEXT NOT NULL,
  created_by    TEXT NOT NULL,              -- human | agent
  source        TEXT,                       -- manual | discovery
  created_at    TEXT NOT NULL,
  activated_at  TEXT,
  UNIQUE (project_id, revision)
);

CREATE TABLE IF NOT EXISTS report_narratives (
  id            TEXT PRIMARY KEY,
  inspection_id TEXT NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
  status        TEXT NOT NULL,              -- generated | fallback | failed
  content_json  TEXT NOT NULL,
  model         TEXT,
  latency_ms    INTEGER,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS diagnosis_clusters (
  id            TEXT PRIMARY KEY,
  inspection_id TEXT NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
  cluster_key   TEXT NOT NULL,
  category      TEXT,
  severity      TEXT,
  root_cause    TEXT,
  suggestion    TEXT,
  confidence    REAL,
  issue_ids     TEXT NOT NULL,              -- JSON 数组
  model         TEXT,
  created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_inspection_plans_project ON inspection_plans(project_id, revision DESC);
CREATE INDEX IF NOT EXISTS idx_inspections_kind ON inspections(project_id, kind, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_report_narratives_inspection ON report_narratives(inspection_id);
CREATE INDEX IF NOT EXISTS idx_diagnosis_clusters_inspection ON diagnosis_clusters(inspection_id);
```

兼容与回滚：

| 字段/表 | 缺省语义 | 存量数据 |
| --- | --- | --- |
| `inspections.kind` | `full` | NULL → 按 `full` 处理 |
| `plan_id` / `plan_version` | 无方案 | NULL / 0 |
| `session_source` | 旧链路 | NULL |
| `viewport_*` / `capture_source` | 旧数据未记录 | NULL，展示层显示“未记录” |
| 新表 | 不存在 | 回滚代码后忽略，不删数据 |

回滚：停服备份 `data/inspector.db` 与 `storage/`；回退代码后旧版本忽略新增列/表；不执行破坏性清理。

---

## 10 接口契约

沿用 `{ ok: true, data }` / `{ ok: false, error: { code, message, details? } }`。

| 方法 | 路径 | 说明 | 鉴权 |
| --- | --- | --- | --- |
| GET | `/api/extension/ping` | 连接与版本探测，返回服务版本、AI 状态、白名单摘要 | token |
| GET | `/api/extension/site-context?url=` | 匹配项目、激活方案、上次全量巡检 | token |
| POST | `/api/extension/adhoc-inspections` | 单页上报并同步返回结果 | token |
| POST | `/api/extension/full-inspections` | 注入会话并按 Plan 发起全量，202 返回 `inspectionId` | token |
| GET | `/api/projects/:id/plans` | 方案列表（含草稿/激活/归档） | — |
| POST | `/api/projects/:id/plans` | 创建草稿 | — |
| PUT | `/api/projects/:id/plans/:planId` | 编辑草稿（激活后不可改） | — |
| POST | `/api/projects/:id/plans/:planId/activate` | 激活并归档旧版本 | — |
| POST | `/api/projects/:id/plans/discover` | 发现候选页面并生成草稿（P1） | — |
| POST | `/api/inspections/:id/report/narrative` | 生成/重生成报告叙述 | — |
| GET | `/api/inspections/:id/diagnosis-clusters` | 聚类诊断结果 | — |

错误码既有扩展：

| 码 | HTTP | 场景 |
| --- | --- | --- |
| `EXTENSION_UNAUTHORIZED` | 401 | token 缺失/错误 |
| `SESSION_INVALID` | 400 | storageState 结构非法 |
| `SESSION_EXPIRED` | 409 | 队列等待过久或运行中会话失效 |
| `PROJECT_NOT_FOUND` | 409 | ad-hoc 无法按 origin 匹配项目 |
| `HOST_NOT_ALLOWED` | 403 | URL 不在 `ALLOWED_HOSTS` |
| `NO_INSPECTION_TARGET` | 400 | 既无激活方案也无 routes |
| `PAYLOAD_TOO_LARGE` | 413 | ad-hoc 请求体超限 |
| `AI_UNAVAILABLE` | 503 | 仅生成类接口，按降级处理，不返回 5xx 给巡检主流程 |

新增环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `EXTENSION_ENABLED` | `true` | 关闭后 `/api/extension/*` 全部 404 |
| `EXTENSION_TOKEN` | 空 | 为空时自动生成并写 `data/extension-token` |
| `EXTENSION_SESSION_TTL_MS` | `600000` | 会话在队列中的最长等待时间 |

---

## 11 安全与合规

1. **本地服务鉴权**：token 必须匹配；仅监听 127.0.0.1；`/api/extension/*` 只放行 `chrome-extension://` 与开发态来源。避免任意网页驱动本地巡检。
2. **白名单先行**：ad-hoc 与全量都先过 `ALLOWED_HOSTS`；不因来自插件而放宽。
3. **会话不落库**：`storageState` 只在内存与单次 Context 中存在；日志屏蔽；接口不回显。
4. **只读边界**：ad-hoc 不点击；全量交互步骤沿用现有安全门与危险动作拒绝；新增 Plan 编辑仍需通过 `DANGEROUS_STEP_PATTERN` 校验。
5. **权限最小化**：扩展按站点授权，不申请 `<all_urls>`；P0 不申请 `debugger`。
6. **证据脱敏**：沿用 `redact`；响应预览 ≤512 字符；截图仅在本地存储，不自动外发。
7. **数据归属**：ad-hoc 截图与快照只存在本机 `storage/`；同一数据库被多人共享时，需在部署说明中提示截图含页面内容。

---

## 12 异常与降级

| 场景 | 行为 |
| --- | --- |
| 本地服务未启动 | 插件提示启动命令与 token 位置，提供重试；不缓存待发送数据 |
| token 不匹配 | 401，提示在设置中重新粘贴；不提示具体期望值 |
| 白名单外站点 | 403 `HOST_NOT_ALLOWED`，提示在 `.env` 增加域名 |
| 视口不匹配 | 视觉比对 `skipped`，其余规则照常，报告标注 |
| Console 采集不完整 | `captureStartedAt` 晚于页面加载时，标记 `console_partial=true`，报告“待确认” |
| 截图或快照超限 | 截图 413；快照截断并标记；不影响规则 |
| 会话失效 | 按普通页面结果展示（登录页 URL/截图可辨识）；不提前中断，避免 hash 路由误判 |
| 项目未匹配 | 409，插件引导创建项目；创建后重试原请求 |
| 报告/诊断失败 | 降级模板/逐条诊断；巡检结果不受影响 |
| 方案被归档后仍被旧任务引用 | 任务按开始时记录的 `plan_version` 执行，不报错 |
| 规则执行异常 | 沿用单条规则隔离；报告 `dataGaps` 记录 |

---

## 13 性能与容量

| 项 | 估算 | 控制 |
| --- | --- | --- |
| 单页采集（页面内） | 50~150ms | 采集函数只读 DOM，不触发重排 |
| 单页请求体 | 截图 0.1~0.5MB + 日志 50~200KB | 上限 8MB，超限拒绝 |
| 单页规则执行 | 与现有 Playwright 同量级（<100ms） | 复用纯函数 |
| 全量 50 页 | 现有约 620ms/页 + 登录/等待，约 1~2 分钟 | 串行策略不变 |
| 发现（P1） | 1~3 分钟，菜单探索 ≤30 次 | 失败即返回已发现候选 |
| 报告 Agent | 1 次调用，8~12k token | 事实 JSON 裁剪，超时降级 |
| 诊断聚类 | ≤10 次调用，每次 2~4k token | 按簇大小与严重级别截断 |

---

## 14 验收标准

### 14.1 P0（单页闭环）

| # | 验收项 | 判据 |
| --- | --- | --- |
| A1 | 首次使用成本 | 新站点从安装扩展到看到本页结论 ≤2 分钟；必填字段 ≤3 |
| A2 | 规则一致性 | 同一页面在 mock-site 上，插件采集经 API 判定与 Playwright 全量判定的 ruleId 集合一致（视觉因视口不一致跳过需有原因记录） |
| A3 | 证据完整 | 每个 issue 有截图、selector/bbox（适用时）、Console 或网络证据链接 |
| A4 | 规则零改动 | `git diff` 不含 `apps/server/src/modules/rules/*` 判定逻辑修改；`npm run test` 全绿 |
| A5 | 降级 | `AI_ENABLED=false` 时单页巡检、证据、模板报告全部可用 |
| A6 | 安全 | 无 token 401；非白名单 403；数据库中不存在 storageState/cookie 明文 |
| A7 | 工程 | `npm run typecheck`、`npm run build` 通过；新增脚本登记 `scripts/TEST_INDEX.md` |
| A8 | 双载体一致（P0.5） | 同一页面在独立窗口与悬浮模式下 ruleId 集合一致；悬浮模式采集期间面板不可见（重叠检测与截图均不含面板）；采集失败时面板仍恢复 |

### 14.2 P1（方案与全量）

| # | 验收项 | 判据 |
| --- | --- | --- |
| B1 | 方案闭环 | 发现 → 草稿 → 勾选 → 激活 → 全量重放；任务记录绑定 `plan_version` |
| B2 | 身份归一 | `/orders/123` 与 `/orders/456` 归并为同一页面，不重复巡检、不产生重复基线 |
| B3 | 会话全量 | 导入会话后可完成 50 页巡检；会话失效按 §5.4 处理 |
| B4 | 兼容 | 存量项目（无 Plan）巡检结果与改造前一致 |
| B5 | 可比性 | 同一方案连续 2 次全量，issue 数量与类型差异为 0（靶站静态页） |

P1 基础版状态（2026-11-26）：B1 的自动生成/版本绑定/发现→勾选→激活、B2 的 canonical 去重、B4 的存量 routes 兼容、交互步骤与提交开关随方案冻结/回切、草稿内步骤编辑已实现；B2 的基线键迁移未做，基线仍按可访问 `path` 键控，避免已有基线失效。

### 14.3 P2（报告与诊断）

| # | 验收项 | 判据 |
| --- | --- | --- |
| C1 | 报告结构 | 输出通过 Schema；无效引用被剔除并计数；数字与事实 JSON 一致 |
| C2 | 证据链 | 每条 Top 风险可跳转到 issue/截图/证据 |
| C3 | 聚类 | 8 页同类 500 归为 1 簇；簇根因引用 ≥2 条证据 |
| C4 | 降级 | AI 关闭/超时报告仍可读，状态标识正确 |

---

## 15 任务拆分与依赖

### 15.1 P0

| 任务 | 内容 | 交付物 | 前置 |
| --- | --- | --- | --- |
| E1 | 采集包抽取：`packages/browser-collector`，Playwright 与服务端改用 | 共享采集函数、单测、现有巡检回归 | — |
| E2 | 扩展骨架：MV3、独立窗口、按站点授权、token 设置、与本地服务 ping | 可加载扩展、连接状态 | — |
| E3 | 单页采集与上报：内容脚本采集、截图归一、ad-hoc API、规则执行、落库 | 单页闭环、`smoke-adhoc.mjs` | E2 |
| E4 | 会话导入与全量发起：`storageState` 注入、`createContext` 扩展、任务绑定 | 全量可跑、会话失效用例 | E3 |
| E5 | 报告与前端：ad-hoc 详情、缺陷描述复制、差异声明 | 页面与导出 | E3 |
| E6 | 联调与验收：mock-site 一致性、安全用例、文档 | 验收记录、TEST_INDEX 更新 | E4、E5 |

依赖：E2 → E3；E3 → E4/E5；E6 收口。共享目录串行写入，E1 与 E2 的文件范围不重叠，可并行。

**P0 交付顺序（2026-11-26 调整）**：为尽快拿到可用版本，P0 先交付 E2（仅独立窗口）、E3（单页采集与上报）、E5、E6，形成单页闭环；E1 共享采集包抽取、E4 会话全量、E15 悬浮载体顺延到 P0.5。E3 先以扩展内置采集实现，用采集 parity 脚本守住与 Playwright 的一致性，P0.5 再抽取为共享包。

| 任务 | 阶段 | 内容 | 前置 |
| --- | --- | --- | --- |
| E15 | P0.5 | 页面内悬浮载体：Shadow DOM、采集前隐藏/恢复、按站点记忆位置 | E3 |
| E1 | P0.5 | 共享采集包抽取（`packages/browser-collector`），Playwright 与插件改用同一份脚本 | E3 |
| E4 | P0.5 | 会话导入与全量发起：`storageState` 注入、任务绑定 | E3 |

E4 已于 2026-11-26 完成（`POST /api/extension/full-inspections`、`GET /api/extension/site-context`、扩展窗口全量入口与进度轮询）；E15 与 E1 待做。

### 15.2 P1

| 任务 | 内容 | 前置 |
| --- | --- | --- |
| E7 | Plan Schema、表、API、`active_plan_id`、存量 routes 迁移 | E6 |
| E8 | runner 按 Plan 执行、任务版本绑定、`kind` 区分 | E7 |
| E9 | 发现服务与草稿生成（含受限菜单探索） | E7 |
| E10 | 方案确认 UI（勾选、命名、步骤继承） | E7、E9 |
| E11 | 页面身份归一、基线键与去重 | E8 |

2026-11-26：E7、E8、E9、E10（基础版）、E11 基础版完成（自动生成方案、任务绑定 `planId/planVersion`、canonical 去重、首页链接 + ≤15 次菜单点击发现、A1 安全按钮点击仅记录 URL 变化、草稿改名/启停/步骤编辑/提交开关/激活、历史版本切换、交互步骤随方案冻结与回切）。A2 已支持单步同页状态（弹窗/Tab/筛选），每个状态作为一条执行目标；多步状态与状态级视觉基线尚未做，基线键仍用可访问 `path`。

### 15.3 P2

| 任务 | 内容 | 前置 |
| --- | --- | --- |
| E12 | 报告 Agent、事实注入、引用校验、模板降级 | E8 |
| E13 | 诊断聚类、证据包、聚类展示 | E8 |
| E14 | 报告页与导出（Markdown/HTML） | E12、E13 |

---

## 16 风险与已知限制

| 风险/限制 | 影响 | 应对 |
| --- | --- | --- |
| 插件视口与 Playwright 不一致 | 布局与视觉结论不可比 | 默认记录视口并跳过视觉比对；P1 严格视口模式 |
| 停靠式侧边栏改变页面宽度（已排除） | 响应式重排导致误判 | 不用停靠式；默认独立窗口，悬浮层 `fixed` 不重排；见 §4.1 |
| 悬浮面板污染采集 | 重叠规则误报、截图中出现面板 | 采集前隐藏并等两帧，`finally` 恢复；验收 A8 |
| 悬浮面板被页面样式或层叠上下文干扰 | 面板不可见或错位 | Shadow DOM closed + 挂 `documentElement` + 最高 z-index；异常时回退独立窗口 |
| Console 注入晚于页面加载 | 早期错误丢失 | 提示刷新；标记 `console_partial`；报告列入待确认 |
| Cookie 权限带来的安全评审 | 内网推广受阻 | 按站点授权、只导出目标域、会话不落库、token + Origin 校验 |
| 采集口径漂移 | 插件采集与服务端判定所需的摘要字段不一致 | 采集共用 `packages/browser-collector`；一致性用例纳入验收 A2 |
| Plan 与 routes 双源 | 维护混乱 | 激活 Plan 后 routes 只读；运行期以 Plan 为准 |
| 方案与系统版本漂移 | 页面改版后方案失效 | 巡检记录绑定方案版本；发现页面 404/结构变化时标记 `plan_stale` 提示重建 |
| 报告 Agent 幻觉 | 结论不可信 | schema + 引用校验 + 数字注入 + 三段式（事实/判断/待确认） |
| 扩展版本与服务版本不匹配 | 接口字段不兼容 | `ping` 返回 API 版本；主版本不一致时阻断裂并提示升级 |
| 无无人值守 | 不能替代夜间巡检 | 已确认非本轮目标；后续作为独立需求设计 |

---

## 17 待确认事项

已确认（2026-11-26）：插件 UI 采用独立窗口默认 + 可选页面内悬浮，不使用停靠式侧边栏；两种载体共用采集、上报与结果渲染代码，悬浮模式在采集前隐藏面板。

| # | 事项 | 建议 | 影响 |
| --- | --- | --- | --- |
| 1 | P1 是否启用 `debugger` 严格视口模式 | 默认关闭、设置项开启 | 影响视觉比对可用性 |
| 2 | 报告导出格式 | 先 Markdown/HTML，PDF 后置 | 影响 E14 工作量 |
| 3 | 方案编辑器放管理平台还是插件 | 管理平台（表格操作更合适） | 影响 E10 的实现位置 |
| 4 | 扩展 ID 与内网分发方式 | P0 解压加载，后续策略分发 | 影响 CORS 白名单与安装文档 |
| 5 | 本地服务端口 | 沿用 `PORT`（默认 3001），插件设置可改 | 影响扩展默认配置 |

以上第 1 项影响 P1 的视觉比对实现，不阻塞 P0 开工。
