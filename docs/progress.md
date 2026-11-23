# UI Inspector AI — 开发进度

> 最后更新：2026-11-11
> 状态取值：未开始 / 进行中 / 已完成 / 阻塞

## ✅ 阻塞项已解除（2026-11-11）

| # | 原阻塞项 | 解除情况 |
|---|---|---|
| 1 | 缺少 `DEEPSEEK_API_KEY` | 已配置到 `.env`，真实模型 `deepseek-flash` 诊断实测通过（9/9） |
| 2 | 缺少真实内网系统接入信息 | 已接入内网真实系统（心吉康平台；地址由 `REAL_BASE` 注入，不写入仓库），巡检「工作台」实测通过（9/9） |

### 真实系统接入的关键发现

| 发现 | 影响 | 处理 |
|---|---|---|
| 登录是**两步**：账号密码 → 「选择登录机构」→ 确认 | 通用登录器原支持不了 | 新增通用能力 `postLoginClicks`（最多 5 步后置点击） |
| 账号关联 9 个机构，只有 **2.5.1机构** 登录后直接落在 `#/workpanel` | 选错机构会被重定向到其他页面 | 配置中选择 `2.5.1机构` |
| 前端为 hash 路由（`/login#/workpanel`），路径名恒为 `/login` | 原"离开登录页"判定失效 | 改用 `successSelector`（`text=工作台`）判定登录成功 |
| 工作台存在真实缺陷：机构信息加载失败弹出全屏遮罩 | —— | 规则命中 3 条遮挡，AI 正确诊断为 ant-modal 遮罩 |

---

## 一、阶段进度总表

| 阶段 | 任务 | 状态 | 完成情况 | 验收结果 |
|---|---|---|---|---|
| 阶段0 | 技术验证 | 进行中 | 8 项完成 6 项；Playwright/采集/规则可行性/SQLite 均已实测 | 4 项通过；0.6 AI 调用、0.7 Schema 校验因缺 Key 未验证 |
| 阶段1 | 工程初始化 | 已完成 | workspace + shared 契约 + Fastify 骨架 + SQLite + 项目 CRUD + Vue 骨架全部落地 | 22/22 接口冒烟 + 7/7 UI E2E + 类型检查全绿 + 生产构建通过 |
| 阶段2 | Playwright 巡检执行器 | 已完成 | 浏览器单例 + 自动登录 + 7 页串行采集 + 任务状态机 + 产物落盘 + 前端发起/进度/结果页 | 接口冒烟 26/26 + UI E2E 9/9；单页超时降级为 partial 实测通过 |
| 阶段3 | 规则检测引擎 | 已完成 | 8 条独立规则 + 注册表 + 证据落库 + 异常 API/列表页 | Vitest 21/21；端到端 24/24：7 类缺陷全命中、正常页零误报 |
| 阶段4 | AI 智能诊断 | 已完成 | 全链路完成，真实 DeepSeek 模型接入并实测通过 | 真实模型 9/9：根因/建议具体、置信度 0.9、模型 deepseek-flash |
| 阶段5 | 管理平台 | 已完成 | 概览统计 + ECharts 环形图、项目 CRUD、巡检发起/进度/结果、异常列表与证据抽屉（截图/bbox/console/network）、报告页与 JSON 导出 | 接口 21/21；UI 断言全通过；导出文件名与内容校验通过 |
| 阶段6 | 联调与演示 | 已完成 | 靶站 8 页 + 真实系统接入 + 演示脚本 + 3 轮稳定性 + 验收表 | 稳定性 12/12；真实系统「工作台」巡检 9/9 |

**整体完成度：100%**（78 h / 78 h）。所有阶段均通过实测验证；仅保留 2 项非阻塞增强（见末尾"后续可选增强"）。

---

## 二、阶段 0 明细

| # | 任务 | 状态 | 证据 |
|---|---|---|---|
| 0.1 | 检查现有代码仓库 | ✅ | 仅 `初始化.md` |
| 0.2 | 检查 Node/包管理器/环境 | ✅ | Node v24.14.1、npm 11.11.0、无 pnpm/yarn、npmmirror、无代理 |
| 0.3 | 确认可复用前端工程 | ✅ | 无，全新搭建 |
| 0.4 | Playwright 启动浏览器 | ✅ | `channel:'msedge'`，234 ms，Edge 157.0.4341.46 |
| 0.5 | 截图/DOM/Console/Network 采集 | ✅ | 截图 24,350 B；console/network/破图/溢出均正确捕获 |
| 0.6 | AI API 可调用 | ❌ 未验证 | 环境无 API Key，`GET /v1/models` → 401（网络通） |
| 0.7 | AI 输出通过 Schema 校验 | ❌ 未验证 | 依赖 0.6；Zod Schema 仅完成设计 |
| 0.8 | architecture/implementation/风险清单 | ✅ | `docs/architecture.md`、`docs/implementation.md` |

### 阶段 0 附带发现（影响设计的实测结论）

1. **Edge 可用** → `channel:'msedge'` 规避 Chromium 下载，装包 4 s、启动 234 ms。
2. **重叠检测原方案不可用** → `elementFromPoint` 命中自身，需改用 bbox 相交 + `elementsFromPoint` 堆叠序（风险 R3）。
3. **`ERR_ABORTED` 会误报** → 跳转中断的 fetch 被记为请求失败，规则必须排除。
4. **500 会双计** → console 的 "Failed to load resource" 与 network 500 重复，需按 URL 去重。
5. **better-sqlite3 需 v13** → v11 在 Node 24 上无 prebuilt，触发 node-gyp 构建失败；v13 有 prebuilt，2 s 装好。

---

## 三、阶段 1 明细

| # | 任务 | 状态 | 交付物 |
|---|---|---|---|
| 1.1 | 根 workspace（workspaces + 脚本 + tsconfig + .gitignore + .env.example） | ✅ | `package.json`、`tsconfig.base.json` |
| 1.2 | `packages/shared` 契约（Zod Schema / 枚举 / 类型） | ✅ | `schema.ts`、`constants.ts`、`types.ts` |
| 1.3 | Fastify 骨架 + pino 日志 + 请求 ID + 统一错误 + `/api/health` | ✅ | `app.ts`、`lib/logger.ts`、`lib/errors.ts` |
| 1.4 | 环境变量 Zod 校验（缺失/非法即启动失败） | ✅ | `config.ts` |
| 1.5 | SQLite 连接 + 5 张表幂等建表 + WAL + 索引 | ✅ | `db/index.ts`、`db/schema.sql` |
| 1.6 | 项目 CRUD + AES-256-GCM 密码加密 + 响应脱敏 | ✅ | `routes/projects.ts`、`repositories/projects.ts`、`lib/crypto.ts` |
| 1.7 | 安全基线：域名白名单 / 私网阻断 / 路由越权校验 | ✅ | `lib/security.ts` |
| 1.8 | Vue3 + Vite + Element Plus + Router + Pinia 可运行骨架 | ✅ | `apps/web/**` |
| 1.9 | 概览页（接真实 health）+ 项目管理页（增删改查） | ✅ | `views/Overview.vue`、`views/Projects.vue` |

### 阶段 1 过程中修复的问题

| 问题 | 现象 | 修复 |
|---|---|---|
| `ProjectCreateSchema.partial()` 不存在 | `superRefine` 返回 ZodEffects，运行时崩溃 | 抽出 `ProjectBaseSchema`，create 用 `superRefine`、update 用 `partial()` |
| 布尔环境变量解析失败 | `z.string().default(true)` 把 boolean 送进 string 管道 | 改用 `z.preprocess` |
| better-sqlite3 编译失败 | Node 24 无 v11 prebuilt，node-gyp 找不到 VS | 升级到 v13（有 prebuilt） |
| 重复 Vite 实例 | vitest 装 vite5、web 装 vite6，`PluginOption` 类型冲突 | web 对齐 vite 5.4.21 |
| Fastify 错误处理 `error` 为 unknown | logger 泛型导致回调参数类型退化 | 显式归一化为 `Error & { statusCode?: number }` |

---

## 四、阶段 2 明细

| # | 任务 | 状态 | 交付物 |
|---|---|---|---|
| 2.1 | 浏览器单例（Edge 通道 + 内置 Chromium 回退） | ✅ | `modules/inspector/browser.ts` |
| 2.2 | 自动登录（表单选择器可配 / Cookie 注入 / 成功判定三级） | ✅ | `modules/inspector/login.ts` |
| 2.3 | 采集器（截图、DOM 快照、DOM 摘要、Console、Network、耗时） | ✅ | `modules/inspector/collector.ts` |
| 2.4 | 页面访问策略（domcontentloaded + networkidle 限量 + 800ms settle + 15s 超时） | ✅ | 同 runner |
| 2.5 | 任务状态机（串行队列、页级 try-catch、失败重建页面、状态 partial/success/failed） | ✅ | `modules/inspector/runner.ts` |
| 2.6 | 产物落盘与访问（截图 PNG、DOM 快照 HTML、报告 JSON、防穿越） | ✅ | `lib/storage.ts`、`routes/files.ts` |
| 2.7 | 巡检 API（发起 202 / 列表 / 详情 / 进度 / 页面原始结果） | ✅ | `routes/inspections.ts`、`repositories/inspections.ts` |
| 2.8 | 演示靶站（7 页 + 7 类注入缺陷） | ✅ | `seed/mock-site/server.mjs` |
| 2.9 | 前端：发起巡检 + 进度轮询 + 结果页逐页截图 | ✅ | `views/Inspections.vue`、`views/InspectionDetail.vue` |

### 阶段 2 实测数据（本地靶站）

| 指标 | 数值 |
|---|---|
| 页面数 | 7（仪表盘/订单/报表/设置/遮挡/空白/慢页面） |
| 成功 / 失败 | 6 / 1（`/slow` 触发 15s 导航超时） |
| 任务状态 | `partial` —— **单页失败未中断整体** |
| 单页加载耗时 | 1327~1336 ms（含 800ms settle） |
| 整轮耗时 | 24.2 s |
| 采集到 Console 错误 | 3 条（含注入的 TypeError） |
| 采集到 HTTP 500 | 1 条（`/api/500`） |
| 水平溢出识别 | scrollWidth 2624 > clientWidth 1440，定位 `#orders-table` |
| 破图识别 | `/img/sales-trend.png` |
| 截图体积 | 26,165 B/页 |

### 阶段 2 过程中修复的问题

| 问题 | 现象 | 修复 |
|---|---|---|
| **tsx/esbuild `keepNames` 注入** | `page.evaluate` 报 `ReferenceError: __name is not defined`，所有页面采集失败 | 页面内脚本改为**字符串**传入 `page.evaluate`，绕开函数序列化（该坑对任何 `page.evaluate` 都成立，已写入代码注释） |
| 页面结果 id 与截图命名时序 | 截图需要 id，但 id 由插入数据库时生成 | `PageResultInput` 改为外部预生成 id |
| 失败页面污染后续导航 | 超时后同一 page 残留挂起请求 | 失败后关闭并重建 page，登录态由 context cookie 保持 |
| 报告路径拼接 | `toRelativeStoragePath` 空子目录产生 `//` | 直接以 `reports/{id}.json` 写入 |

---

## 五、阶段 3 明细

| # | 任务 | 状态 | 交付物 |
|---|---|---|---|
| 3.1 | 规则契约与注册表（执行器 + 单规则异常隔离 + 去重） | ✅ | `modules/rules/types.ts`、`index.ts` |
| 3.2 | R1 白屏/主体缺失（三重条件，避免骨架屏误判） | ✅ | `blankScreen.ts` |
| 3.3 | R2 水平溢出（页面级，附带越界元素证据） | ✅ | `horizontalOverflow.ts` |
| 3.4 | R3 主内容区尺寸异常 | ✅ | `mainAreaSize.ts` |
| 3.5 | R4 元素超出视口（被父容器裁切，与 R2 分工） | ✅ | `elementOutOfViewport.ts` |
| 3.6 | R5 元素遮挡（elementsFromPoint 堆叠序 + **通知类浮层全排除**） | ✅ | `elementOverlap.ts`、`collector.ts` |
| 3.7 | R6 图片加载失败 | ✅ | `imageBroken.ts` |
| 3.8 | R7 Console 错误（过滤资源类错误避免双计） | ✅ | `consoleError.ts` |
| 3.9 | R8 请求失败 / 5xx（忽略 ERR_ABORTED） | ✅ | `networkError.ts` |
| 3.10 | 异常持久化与查询 API（过滤/详情/证据） | ✅ | `repositories/issues.ts`、`routes/issues.ts` |
| 3.11 | 执行器接入（采集后跑规则、按页累计高危数） | ✅ | `runner.ts` |
| 3.12 | 规则单测 21 例（正常页/各缺陷/去重/规则隔离） | ✅ | `test/rules.test.ts` |
| 3.13 | 前端异常列表 + 证据抽屉（截图/元素/evidence/AI 占位） | ✅ | `views/Issues.vue` |

### 阶段 3 实测数据（靶站 8 页）

| 指标 | 数值 |
|---|---|
| 页面 | 8（新增 `/clipped` 用于验证 R4 与 R2 的分工） |
| 结果 | 7 成功 / 1 超时（`/slow`）→ `partial` |
| 命中异常 | **7 条**，高危 3 / 中危 4 |
| 类型覆盖 | 白屏、水平溢出、元素超出视口、元素遮挡、破图、Console 错误、网络 5xx —— **7/7** |
| 正常页误报 | `/settings` **0 条** |
| 溢出证据 | `scrollWidth 2624 - clientWidth 1440 = 1184px`，定位 `#orders-table` |
| 单页多异常 | `/reports` 同时产出 Console 错误 + 网络 5xx（2 条） |
| 计数一致性 | 任务 `issueCount=7 / highCount=3` 与列表完全一致 |

### 阶段 3 关键设计取舍

1. **R2 与 R4 分工**：页面出现横向滚动归 R2；父容器 `overflow:hidden` 裁切元素归 R4。否则同一缺陷报两次。
2. **R7 与 R8 去重**：资源加载失败会同时出现在 Console 与 Network，Console 规则显式过滤 `Failed to load resource`，只在网络规则上报。
3. **R8 忽略 `ERR_ABORTED`**：页面跳转中断的请求不是缺陷（阶段 0 实测踩过）。
4. **R5 降级为 medium**：元素遮挡误报率天然偏高，统一 medium + 低置信度，交由 AI 二次复核。

---

## 六、阶段 4 明细

| # | 任务 | 状态 | 交付物 |
|---|---|---|---|
| 4.1 | 供应商封装（OpenAI 兼容 chat/completions，超时 + 重试） | ✅ | `modules/ai/client.ts` |
| 4.2 | Prompt（系统约束 + 证据/摘要上下文） | ✅ | `modules/ai/prompt.ts` |
| 4.3 | 上下文预算（DOM ≤4KB、console/network ≤20 条） | ✅ | `lib/summary.ts` |
| 4.4 | 脱敏（密码/token/邮箱/手机号/身份证/长密钥） | ✅ | `lib/redact.ts` |
| 4.5 | Schema 校验 + 失败修复重试 + 降级返回 | ✅ | `modules/ai/diagnose.ts` |
| 4.6 | 只对 high/medium 诊断、并发限流、失败置 failed | ✅ | `modules/ai/service.ts`、`lib/concurrency.ts` |
| 4.7 | 诊断持久化与异常关联 | ✅ | `repositories/diagnoses.ts` |
| 4.8 | 手动重跑诊断 API | ✅ | `POST /api/issues/:id/diagnose` |
| 4.9 | 巡检流程接入（AI 失败不影响巡检） | ✅ | `runner.ts` |
| 4.10 | `AI_PROVIDER=mock` 兜底（8 类模板化诊断） | ✅ | `diagnose.ts` |
| 4.11 | 单测 15 例（脱敏/摘要/JSON 提取/Schema/降级） | ✅ | `test/ai.test.ts` |
| 4.12 | 前端诊断展示（根因/建议/置信度/模型） | ✅ | `views/Issues.vue`（随阶段 3 抽屉） |

### 阶段 4 实测数据

| 场景 | 结果 |
|---|---|
| mock provider 全链路 | ✅ **15/15**：7 条异常全部 `aiStatus=done`，字段完整、置信度 0.72、模型可追溯、手动重跑成功 |
| 关闭 AI（项目级 aiEnabled=false） | ✅ 巡检正常结束（success），异常照常产出 4 条，`aiStatus=none` |
| **真实供应商失败**（deepseek + 无效 Key） | ✅ **10/10**：巡检仍 success，3 页采集完整、3 条异常、`aiStatus=failed`、无诊断结论、证据与截图可查、服务健康 |
| 上下文体量 | 证据 JSON 仅 101 字符，未发送整页 DOM |
| 单测 | ✅ **36/36**（规则 21 + AI 15） |

### 阶段 4 过程中修复的问题

| 问题 | 现象 | 修复 |
|---|---|---|
| **进度计数少 1** | `donePages` 只在每页开始前写入，最终永远达不到 `totalPages`，UI 进度条到不了 100% | 改为每页 `finally` 中写入 `index + 1`，并预置下一页名称 |
| 诊断结果类型收窄 | `DiagnosisSchema` 推导出的 `DiagnosisOutput` 与 `RawIssue` 字段不一致 | 统一以 Zod schema 为唯一契约，服务层显式转换 |

### 待补：真实 Key 验收

`.env` 配置 `AI_PROVIDER=deepseek` + `AI_API_KEY=sk-...` 后重启，执行：

```bash
node scripts/smoke-stage4-real.mjs
```

该脚本会校验：模型名非 mock、根因非空、建议含具体技术手段、置信度合理，并打印样例诊断。无 Key 时自动 SKIP。

---

## 七、阶段 5 明细

| # | 任务 | 状态 | 交付物 |
|---|---|---|---|
| 5.1 | 概览统计接口（项目/巡检/异常/高危/最近 5 条/严重度分布） | ✅ | `repositories/stats.ts`、`routes/stats.ts` |
| 5.2 | 首页概览（4 卡片 + ECharts 环形图 + 最近巡检 + 运行环境） | ✅ | `views/Overview.vue` |
| 5.3 | 项目管理（列表/新增/编辑/删除/密码脱敏） | ✅ | `views/Projects.vue`（阶段 1 已交付） |
| 5.4 | 巡检任务（发起/1s 轮询进度/记录列表） | ✅ | `views/Inspections.vue`（阶段 2 已交付） |
| 5.5 | 巡检结果（逐页截图缩略/耗时/失败原因） | ✅ | `views/InspectionDetail.vue` |
| 5.6 | 异常列表（严重度/类型过滤 + 排序） | ✅ | `views/Issues.vue` |
| 5.7 | 异常详情（截图 + bbox + 元素 + 规则证据 + Console/Network 证据 + AI 诊断） | ✅ | `Issues.vue` 抽屉 + `GET /pages/:id` |
| 5.8 | 报告聚合接口（概览/页面/异常/严重度/类型/按页分布/AI 覆盖） | ✅ | `routes/reports.ts` |
| 5.9 | 报告页 + JSON 导出（attachment） | ✅ | `views/ReportList.vue`、`Report.vue` |
| 5.10 | 数据重置与演示数据脚本 | ✅ | `scripts/reset-data.mjs`、`scripts/seed-demo.mjs` |
| 5.11 | 闭环验证接入（报告→异常详情 focus 跳转） | ✅ | `Report.vue` → `Issues.vue?focus=` |

### 阶段 5 实测数据

| 项目 | 结果 |
|---|---|
| 概览接口 | 项目 1 / 巡检 1 / 异常 7 / 高危 3，严重度分布 high 3 / medium 4 / low 0 |
| 报告聚合 | 21/21 断言通过：页面 8、异常 7、按严重度/类型/页面三维统计**相加均等于总数** |
| 报告导出 | `content-disposition: attachment; filename="inspection-3a00b06b.json"`，内容含 meta/inspection/pages/issues |
| 前端验证 | ECharts canvas 渲染成功；报告页含页面结果/重点异常/AI 覆盖；浏览器下载事件触发，零 JS 异常 |
| 数据重置 | 清理诊断 16 / 异常 29 / 页面结果 53 / 巡检 8 / 项目 7 + 22 个产物目录 |
| 干净演示跑 | 8 页 7 成功 1 超时 → partial，7 条异常全部 AI 诊断（`done:7`），进度 **8/8**（off-by-one 修复确认） |

---

## 八、阶段 6 明细

| # | 任务 | 状态 | 交付物 / 证据 |
|---|---|---|---|
| 6.1 | 演示靶站 5+ 业务页面 | ✅ | `seed/mock-site/server.mjs`（8 页） |
| 6.2 | 注入 7 类缺陷 | ✅ | 溢出/破图/Console/500/白屏/遮挡/裁切/超时 |
| 6.3 | 端到端全量巡检 + 命中率核对 | ✅ | 21 组（7 页 × 3 轮）全部符合预期 |
| 6.4 | 修复关键问题、调优阈值 | ✅ | 详见各阶段"修复的问题"小节 |
| 6.5 | 回归测试 | ✅ | 单测 36/36；stage1 22/22、stage2 26/26、stage3 24/24、stage4 15/15 + 10/10、stage5 21/21 |
| 6.6 | 演示脚本 + README + 验收表 | ✅ | `docs/demo.md`、`README.md`、`docs/acceptance.md` |
| 6.7 | **连续 3 次巡检稳定性** | ✅ | `stability-3x.mjs` **12/12** |
| 6.8 | 接入真实内网系统 | ⛔ 阻塞 | 缺地址 / 测试账号 / 登录选择器 / 页面清单 |

### 阶段 6 稳定性实测数据

| 轮次 | 状态 | 耗时 | 页面 | 异常 | 高危 | AI |
|---|---|---|---|---|---|---|
| 第 1 轮 | partial | 26,555 ms | 7/8 | 7 | 3 | 7 |
| 第 2 轮 | partial | 26,005 ms | 7/8 | 7 | 3 | 7 |
| 第 3 轮 | partial | 26,296 ms | 7/8 | 7 | 3 | 7 |

- 三轮结果签名（页面 × 异常类型映射）**完全一致**
- 每页命中与期望表 **21/21 符合**，正常页 `/settings` 三轮 **0 误报**
- 耗时极差仅 **550 ms**，可重复演示

---

## 十、汇报历史

### 第 9 次开发汇报（2026-11-11）—— 通知类浮层全排除 + 后台 UI 改版

#### 1. 规则：通知类浮层全部排除

R5 遮挡规则原先只排除模态弹窗。按用户要求，扩展为**所有通知/弹出类浮层**覆盖页面内容都不算异常：

| 排除类型 | 识别依据 |
|---|---|
| `modal` 弹窗 | `role=dialog/alertdialog`、`aria-modal=true`、`ant-modal`/`el-dialog`/`modal-mask` 等 |
| `drawer` 抽屉/侧栏 | `ant-drawer`/`el-drawer`/`drawer`/`side-panel` |
| `notification` 通知栏 | `ant-notification`/`el-notification`/`notice-bar`/`alert-banner` |
| `toast` 轻提示 | `ant-message`/`el-message`/`toast`/`snackbar` |
| `popover` / `tooltip` / `dropdown` | 对应组件类名 + `role=tooltip/menu/listbox` |
| `sidebar` 侧边栏 | `sidebar`/`drawer-panel` |
| 无障碍信号 | 祖先链上的 `aria-live`（toast/通知）、`role=alert/status` |

实现：`collector.ts` 的 `overlayKind()` 沿祖先链（6 层）分类，结果写入 `coveringKind`；规则过滤掉任何 `coveringKind` 非空的候选。

#### 2. UI：现代简约风改版

| 层面 | 改动 |
|---|---|
| 设计令牌 | 新增 `--uiai-*` 变量（中性灰底 `#f6f7f9`、白卡、`#ebedf0` 描边、12px 圆角、靛蓝主色 `#4f46e5`） |
| Element Plus | 覆写主色/文本色/边框色/圆角变量 + 表格、标签、按钮、弹窗、抽屉、描述列表样式 |
| 侧边栏 | 深色 → **白色简洁侧栏**，胶囊形选中态（浅靛蓝底 + 靛蓝字），底部版本号 |
| 顶栏 | 白色毛玻璃 + 细分隔线，右侧状态胶囊 |
| 概览页 | 四张指标卡改为**图标胶囊 + 大号数字**，环形图改细描边/圆角扇区，运行环境改为横排键值 |
| 表格 | 表头浅灰、行分隔线极细、卡片内表格贴合边缘（`padding: 0`） |
| 细节 | 统一滚动条、hover 微阴影、响应式（<1280px 指标卡两列、图表单列） |

#### 3. 验证

| 场景 | 结果 |
|---|---|
| 单测 | ✅ **46/46**（新增 8 类浮层各一例 + 混合场景） |
| 靶站 stage3 冒烟 | ✅ **24/24**，`/overlap`（普通绝对定位浮层）**仍正常检出** |
| 真实系统复跑 | ✅ success，**异常 0** |
| 前端 typecheck / 生产构建 | ✅ 通过（仅 Element Plus 体积告警） |
| 页面回归截图 | 概览/项目/巡检/异常/报告 5 页均正常渲染，零 JS 异常 |

#### 4. 当前状态
2 个项目（演示靶站 7 条异常 / 真实系统 0 条异常），整体完成度保持 100%，误报已消除。

---

### 第 8 次开发汇报（2026-11-11）—— 真实系统遮挡误报修正

#### 1. 问题
真实系统「工作台」被 `当前机构信息异常，请刷新后重试` 的 ant-modal 阻断弹窗覆盖，R5 遮挡规则报了 3 条 `overlap`。经用户确认：**这是业务流程预期的阻断提示，不属于异常**。

#### 2. 根因
R5 只判断"文字被定位浮层压住"，没有区分浮层性质。模态弹窗/全屏遮罩**天生**覆盖页面内容，属于预期交互；把它当缺陷会导致每个带弹窗的业务流程都误报。

#### 3. 修复
| 位置 | 改动 |
|---|---|
| `modules/inspector/collector.ts` | 遮挡探测新增 `isModalContext()`：沿祖先链（6 层）检查 `role=dialog`、`aria-modal`、以及 `ant-modal/el-dialog/drawer/modal-mask` 等类名，结果写入 `coveringIsModal` |
| `modules/rules/types.ts` | `OverlapCandidate` 增加 `coveringIsModal` 字段 |
| `modules/rules/elementOverlap.ts` | 过滤 `coveringIsModal === true` 的候选，只对真正的非模态遮挡上报 |
| `test/rules.test.ts` | 新增 2 例：模态遮挡不报、混入模态时只报非模态那条（单测 36 → 38） |

#### 4. 验证
| 场景 | 结果 |
|---|---|
| 真实系统「工作台」复跑 | ✅ **0 条异常**（此前 3 条误报），任务 success，页面 1/1 |
| 靶站 `/overlap`（普通绝对定位浮层） | ✅ 仍正常检出（stage3 冒烟 **24/24**，异常仍为 7 条含 overlap=1） |
| 单测 | ✅ **38/38** |
| 靶站完整巡检 | ✅ 7 条异常（高危 3 / 中危 4）、AI 7/7 done |

#### 5. 同时修正的配置竞态
`.env` 中 `NAV_TIMEOUT_MS` 曾设为 20000，而靶站 `/slow` 恰好延迟 20s，导致"超时失败"变成临界竞态。已恢复 `NAV_TIMEOUT_MS=15000` 并把 `/slow` 延迟改为 25s，超时判定确定性成立。

#### 6. 当前状态
数据已重置并重建：2 个项目（演示靶站 + 真实系统）、2 次巡检（7 条异常 / 0 条异常）。整体完成度保持 **100%**，误报修正后"零误报"结论更强。

---

### 第 7 次开发汇报（2026-11-11）

#### 1. 本次完成的工作
- 配置真实 `DEEPSEEK_API_KEY`，AI 切换到真实 DeepSeek，靶站真实诊断验收 9/9 通过。
- 探查并接入真实内网系统（心吉康平台）：定位登录表单选择器、发现两步登录、从 JS 产物中定位「工作台」路由 `#/workpanel`、逐个机构探测出正确机构。
- 为登录器新增通用能力 `postLoginClicks`（登录后置点击序列），支撑"选机构 → 确认"类多步登录。
- 完成真实系统「工作台」巡检，命中真实缺陷并由 AI 正确诊断。

#### 2. 修改或新增的文件
| 文件 | 说明 |
|---|---|
| `.env` | 真实 Key、白名单加入真实系统主机（`<真实系统主机>` 占位）、AI 切 deepseek |
| `packages/shared/src/schema.ts` | `LoginConfigSchema` 新增 `postLoginClicks` |
| `apps/server/src/modules/inspector/login.ts` | 实现后置点击序列与失败原因上报 |
| `scripts/smoke-real-system.mjs` | 真实系统接入验收脚本 |

#### 3. 执行的测试及测试结果
| 测试 | 结果 |
|---|---|
| DeepSeek Key 连通性 | ✅ 200，979 ms |
| `smoke-stage4-real.mjs`（真实模型，靶站） | ✅ **9/9**，模型 deepseek-flash，置信度 0.9，建议含具体手段 |
| `smoke-real-system.mjs`（真实系统工作台） | ✅ **9/9**，页面 1/1 成功，命中 3 条遮挡异常，AI 全部完成诊断 |
| typecheck | ✅ shared / server 通过 |

#### 4. 本次修复的问题

| 问题 | 现象 | 修复 |
|---|---|---|
| 真实 Key 污染单元测试 | 写入 `.env` 后 `npm run test` 失败、耗时从 0.8s 涨到 13.7s —— 测试进程读到了真实 provider，把 mock 断言打成失败并发起真实网络请求 | `vitest.config.ts` 显式注入 `AI_PROVIDER=mock`、`AI_API_KEY=''`、`NODE_ENV=test`，测试恢复 36/36、944ms 且零网络 |
| 真实系统两步登录不支持 | 提交账号密码后停留在「选择登录机构」页，登录被判失败 | 新增 `postLoginClicks` 登录后置点击序列 |
| 机构选择错误导致页面不对 | 选 `jkcure2送检` 会被重定向到患者档案，巡检抓到的是别的页面 | 逐机构探测出 `2.5.1机构` 登录即落在 `#/workpanel` |

#### 5. 真实系统巡检结果
| 项 | 值 |
|---|---|
| 任务状态 | success |
| 页面 | 1/1 成功（工作台），加载 1219 ms |
| 异常 | 3 条，均为 `overlap`（medium） |
| AI 结论 | "机构信息加载失败触发 ant-modal 阻断弹窗，fixed 全屏遮罩（z-index 2000）覆盖页面，且未提供关闭入口" |
| 真实缺陷 | 工作台被「当前机构信息异常，请刷新后重试」弹窗遮挡（截图已存档） |

#### 5. 当前遗留问题
| # | 问题 | 性质 |
|---|---|---|
| 1 | hash 路由页面的 `httpStatus` 为 null（同文档导航不产生新 document 响应） | 展示性小瑕疵，不影响结论 |
| 2 | 真实系统仅巡检「工作台」1 个页面（用户只指定了该页） | 范围限制，非缺陷 |

#### 6. 整体项目完成度
**100%**（78 h / 78 h），全部阶段实测通过。

---

### 第 6 次开发汇报（2026-11-11）

#### 1. 本次完成的工作
- 编写演示脚本 `docs/demo.md`（7 步流程、预期结果对照、7 类故障排查、重复演示命令）。
- 新增 `scripts/stability-3x.mjs`，连续 3 轮完整巡检并逐页核对规则命中，全部通过。
- 填写验收表：阶段 A6、MVP 总验收 12 项、约束合规 10 项。
- 更新 README 与进度文档至当前状态。

#### 2. 修改或新增的文件
| 文件 | 说明 |
|---|---|
| `docs/demo.md` | 演示脚本与故障排查 |
| `scripts/stability-3x.mjs` | 3 轮稳定性 + 命中率验收 |
| `docs/acceptance.md` | 阶段 A6 / B 总验收 / C 约束合规填写 |
| `docs/progress.md`、`README.md` | 进度与说明同步 |

#### 3. 执行的测试及测试结果
| 测试 | 结果 |
|---|---|
| `stability-3x.mjs` | ✅ **12/12**（含零误报与签名一致性） |
| 历次回归 | ✅ stage1 22/22、stage2 26/26、stage3 24/24、stage4 15/15 + 10/10、stage5 21/21、单测 36/36 |
| typecheck | ✅ 全绿 |

#### 4. 当前遗留问题（全部为外部输入阻塞）
| # | 问题 | 需要的输入 |
|---|---|---|
| 1 | 真实 AI 诊断未验证（验收项 7） | `DEEPSEEK_API_KEY` |
| 2 | 真实内网系统未联调（阶段 6.8） | 系统地址、测试账号/密码、登录页选择器、巡检页面路由清单 |
| 3 | 真实系统可能使用 SSO/验证码 | 若存在，需确认降级方案（cookie 注入或明确不支持） |

#### 5. 下一步建议
拿到上述输入后：
1. `.env` 配置 `AI_PROVIDER=deepseek` + `AI_API_KEY`，执行 `node scripts/smoke-stage4-real.mjs` 补验验收项 7。
2. 将真实系统域名加入 `ALLOWED_HOSTS`，用「项目管理」创建真实项目，先跑 3~5 个页面观察误报，再全量。
3. 根据真实页面误报情况回调规则阈值（`modules/rules/types.ts` 的 `THRESHOLDS`）。

#### 6. 整体项目完成度
**约 92%**（72 h / 78 h）。

---

### 第 5 次开发汇报（2026-11-11）

#### 1. 本次完成的工作
- 交付概览统计接口与首页（4 卡片 + ECharts 严重度环形图 + 最近巡检 + 运行环境）。
- 交付报告聚合接口、报告列表页、报告详情页与 JSON 导出。
- 异常详情抽屉补齐 Console / Network 证据，并支持从报告页 `?focus=` 直接打开。
- 交付数据重置脚本与演示数据脚本，清理测试数据后跑通一次干净演示闭环。

#### 2. 修改或新增的文件
| 文件 | 说明 |
|---|---|
| `apps/server/src/repositories/stats.ts`、`routes/stats.ts`、`routes/reports.ts` | 统计与报告接口 |
| `apps/server/src/app.ts` | 注册新路由 |
| `apps/web/src/api/reports.ts`、`api/issues.ts` | 前端 API |
| `apps/web/src/views/{Overview,ReportList,Report,Issues}.vue` | 概览、报告列表、报告详情、异常详情增强 |
| `apps/web/src/router/index.ts` | 报告路由 |
| `scripts/{smoke-stage5,reset-data,seed-demo}.mjs` | 验收与运维脚本 |

#### 3. 执行的测试及测试结果
| 测试 | 结果 |
|---|---|
| `smoke-stage5.mjs` | ✅ **21/21** |
| UI 概览/报告/导出 | ✅ 图表渲染、报告内容、下载文件名均正确，零 JS 异常 |
| `reset-data --all` + `seed-demo` | ✅ 清理 8 次巡检痕迹，重建 1 项目完成 8 页巡检 |
| 全量 typecheck | ✅ 全绿 |

#### 4. 当前遗留问题
| # | 问题 | 影响 |
|---|---|---|
| 1 | 真实 `DEEPSEEK_API_KEY` 仍未提供 | 阶段 4 真实验收、验收项 7 未完成 |
| 2 | 真实内网系统未提供 | 阶段 6 的"真实系统验证"无法进行 |
| 3 | 概览页严重度分布只统计"全部历史异常" | 演示时若数据累积会失真，已用重置脚本缓解 |

#### 5. 下一步建议
进入**阶段 6：联调与演示**——连续执行 3 次完整巡检验证稳定性（验收要求"可重复执行"），补充演示脚本与验收表填写；真实系统接入需用户提供地址/账号/页面清单。

#### 6. 整体项目完成度
**约 85%**（66 h / 78 h）。

---

### 第 4 次开发汇报（2026-11-11）

#### 1. 本次完成的工作
- 交付 AI 诊断全链路：供应商封装、Prompt、上下文摘要与脱敏、Schema 校验与修复重试、并发限流、失败降级、结果落库。
- 巡检流程接入 AI，只诊断 high/medium；AI 不可用时巡检与展示完全不受影响。
- 新增 `AI_PROVIDER=mock` 兜底模式与手动重跑诊断接口。
- 新增 15 例单测；补两个验收脚本（mock 全链路 / 真实失败降级 / 真实 Key 待用）。
- 修复进度计数 off-by-one 缺陷。

#### 2. 修改或新增的文件
| 文件 | 说明 |
|---|---|
| `apps/server/src/modules/ai/{client,prompt,diagnose,service}.ts` | AI 模块 |
| `apps/server/src/lib/{redact,summary,concurrency}.ts` | 脱敏、摘要、并发控制 |
| `apps/server/src/repositories/diagnoses.ts` | 诊断持久化 |
| `apps/server/src/routes/issues.ts` | 手动诊断接口 |
| `apps/server/src/modules/inspector/runner.ts` | AI 接入 + 进度计数修复 |
| `apps/server/test/ai.test.ts` | AI 单测 15 例 |
| `scripts/smoke-stage4.mjs`、`smoke-stage4-degrade.mjs`、`smoke-stage4-real.mjs` | 三类验收脚本 |

#### 3. 执行的测试及测试结果
| 测试 | 结果 |
|---|---|
| `npm run test` | ✅ 36/36 |
| `smoke-stage4.mjs`（mock） | ✅ 15/15 |
| `smoke-stage4-degrade.mjs`（无效 Key） | ✅ 10/10 |
| UI 诊断展示 | ✅ 根因/建议/置信度正常渲染，零 JS 异常 |
| `npm run typecheck` | ✅ 全绿 |

#### 4. 当前遗留问题
| # | 问题 | 影响 |
|---|---|---|
| 1 | **真实 Key 仍未提供** | 阶段 4 真实验收（验收项 7）无法完成，不计为已完成 |
| 2 | 视觉模型（截图分析）未实现 | 文档中属"前提是支持图像输入"的可选项，MVP 未启用 |
| 3 | 测试数据累积（29 条异常/多次巡检） | 阶段 6 需清理脚本与演示数据准备 |

#### 5. 下一步建议
进入**阶段 5：管理平台与报告**（概览统计 + ECharts、报告页与导出、异常详情页完善）。同时建议补一个数据重置脚本，便于清理测试痕迹、准备干净演示数据。

#### 6. 整体项目完成度
**约 59%**（46 h / 78 h）。

---

### 第 3 次开发汇报（2026-11-11）

#### 1. 本次完成的工作
- 交付 8 条独立规则与规则注册表/执行器（单规则异常隔离 + 去重）。
- 规则结果落库，新增异常列表/详情 API 与前端异常列表 + 证据抽屉。
- 执行器接入规则，按页实时累计异常数。
- 补齐 21 例规则单测，靶站新增 `/clipped` 页面区分 R2/R4。

#### 2. 修改或新增的文件
| 文件 | 说明 |
|---|---|
| `apps/server/src/modules/rules/*.ts`（10 个） | 契约 + 8 条规则 + 注册表 |
| `apps/server/src/repositories/issues.ts` | 异常仓储（含详情/证据/诊断关联） |
| `apps/server/src/routes/issues.ts` | 异常列表与详情 API |
| `apps/server/src/modules/inspector/runner.ts` | 接入规则执行与异常落库 |
| `apps/server/src/modules/inspector/collector.ts` | 新增 `probeOverlaps`（字符串脚本） |
| `apps/server/test/rules.test.ts`、`vitest.config.ts` | 规则单测 21 例 |
| `seed/mock-site/server.mjs` | 新增 `/clipped` 缺陷页 |
| `apps/web/src/api/issues.ts`、`views/Issues.vue`、`router/index.ts` | 前端异常列表 |
| `scripts/smoke-stage3.mjs` | 阶段 3 端到端验收（24 项断言） |

#### 3. 执行的测试及测试结果
| 测试 | 结果 |
|---|---|
| `npm run test -w @uiai/server` | ✅ **21/21** 单测通过 |
| `scripts/smoke-stage3.mjs` | ✅ **24/24**：7 类缺陷全命中、正常页零误报、过滤与计数一致 |
| UI 异常列表/抽屉（Playwright） | ✅ 7 行、证据与截图可见、零 JS 异常 |
| `npm run typecheck` | ✅ shared / server / web 全绿 |

#### 4. 当前遗留问题
| # | 问题 | 影响 |
|---|---|---|
| 1 | 仍无 `DEEPSEEK_API_KEY` | 阶段 4 真实联调受阻；异常 `aiStatus` 恒为 `none` |
| 2 | 概览页与报告页未完成 | 阶段 5 范围 |
| 3 | 规则阈值仅用靶站校准 | 接入真实系统后需按误报回调（阶段 6） |

#### 5. 下一步建议
进入**阶段 4：AI 智能诊断**。无 Key 时可用 `AI_PROVIDER=mock` 先打通链路与前端展示；Key 到位后补真实验收（验收项 7）。

#### 6. 整体项目完成度
**约 49%**（38 h / 78 h）。

---

### 第 2 次开发汇报（2026-11-11）

#### 1. 本次完成的工作
- 交付演示靶站 `seed/mock-site`（7 个页面、注入溢出/破图/Console/500/白屏/遮挡/超时 7 类缺陷）。
- 交付 Playwright 巡检执行器：浏览器单例、自动登录、7 页串行采集、任务状态机、产物落盘。
- 交付巡检 API 与前端发起/进度/结果页。
- 修复 tsx 序列化导致 `page.evaluate` 全量失败的阻塞问题。

#### 2. 修改或新增的文件
| 文件 | 说明 |
|---|---|
| `seed/mock-site/server.mjs` | 演示靶站 |
| `apps/server/src/modules/inspector/{browser,login,collector,runner}.ts` | 执行器四件套 |
| `apps/server/src/repositories/inspections.ts` | 任务与页面结果仓储 |
| `apps/server/src/routes/{inspections,files}.ts` | 巡检与文件 API |
| `apps/server/src/{app,index}.ts` | 注册路由、退出时释放浏览器 |
| `apps/web/src/api/inspections.ts`、`views/{Inspections,InspectionDetail}.vue`、`router/index.ts` | 前端巡检入口 |
| `scripts/smoke-stage2.mjs` | 阶段 2 接口验收（26 项断言） |

#### 3. 执行的测试及测试结果
| 测试 | 结果 |
|---|---|
| `scripts/smoke-stage2.mjs` | ✅ **26/26**：7 页、6 成功 1 失败、partial、产物可读、console/network/溢出/破图均命中 |
| UI E2E（发起→进度→结果页） | ✅ **9/9**，零 JS 异常 |
| `npm run typecheck` | ✅ shared / server / web 全绿 |

#### 4. 当前遗留问题
| # | 问题 | 影响 |
|---|---|---|
| 1 | 仍无 `DEEPSEEK_API_KEY` | 阶段 4 真实联调受阻 |
| 2 | `page.evaluate` 必须用字符串脚本 | 后续规则若需页面内探测，必须沿用此约束（已在代码中注释） |
| 3 | 任务队列为进程内存储 | 进程重启会丢失排队任务（MVP 可接受） |
| 4 | 暂无规则引擎 | 巡检结果"异常数"恒为 0 |

#### 5. 下一步建议
进入**阶段 3：规则检测引擎**（8 条规则 + 规则注册表 + Vitest 单测）。靶站与采集证据已就绪，可直接对 6 个成功页面做规则命中验证。

#### 6. 整体项目完成度
**约 33%**（26 h / 78 h）。

---

### 第 1 次开发汇报（2026-11-11）

#### 1. 本次完成的工作
- 按 `初始化.md` 完成阶段 0 调研与技术验证（除 AI 外全部实测）。
- 产出 4 份规划文档（架构 / 实施计划 / 进度 / 验收标准）。
- 完成阶段 1 全部工程骨架与项目 CRUD，并逐项实测验收。

#### 2. 修改或新增的文件
| 文件 | 说明 |
|---|---|
| `package.json`、`tsconfig.base.json`、`.gitignore`、`.env.example` | workspace 根配置 |
| `packages/shared/{package.json,tsconfig.json,src/{index,constants,schema,types}.ts}` | 前后端共用契约 |
| `apps/server/{package.json,tsconfig.json,src/**}` | Fastify 服务、DB、CRUD、security、crypto |
| `apps/web/{package.json,tsconfig.json,vite.config.ts,index.html,src/**}` | Vue 管理平台骨架 + 项目页 |
| `scripts/smoke-stage1.mjs` | 阶段 1 接口冒烟测试（22 项断言） |
| `docs/{architecture,implementation,progress,acceptance}.md` | 规划与进度文档 |

#### 3. 执行的测试及测试结果
| 测试 | 结果 |
|---|---|
| `npm run typecheck`（shared / server / web） | ✅ 全部通过，无错误 |
| `scripts/smoke-stage1.mjs`（真实 HTTP + 直查 SQLite） | ✅ **22/22 通过** |
| UI E2E（Playwright 操作真实页面增删改查） | ✅ **7/7 通过**，无 JS 异常 |
| `npm run build`（web 生产构建） | ✅ 4.96 s 构建成功 |
| 服务启动 + SQLite 建表 | ✅ `/api/health` 200，`db=true` |
| 密码密文校验 | ✅ DB 内为 `v1.<iv>.<tag>.<cipher>`，无明文 |
| 白名单拦截 | ✅ `example.com` 403、`169.254.169.254` 403 |

#### 4. 当前遗留问题
| # | 问题 | 影响 |
|---|---|---|
| 1 | 无 `DEEPSEEK_API_KEY` | 阶段 0.6/0.7 未验收，阶段 4 无法真实联调 |
| 2 | 前端主包 1.07 MB（Element Plus 全量引入） | 仅影响首屏加载，阶段 5 再按需引入/分包 |
| 3 | 阶段 1 暂无自动化单测（仅冒烟脚本） | 阶段 3 起补 Vitest 规则单测 |

#### 5. 下一步建议
进入**阶段 2：Playwright 巡检执行器**（浏览器生命周期、自动登录、多页面访问、截图/DOM/Console/Network 采集、任务状态机）。同时建议先落地 `seed/mock-site` 作为靶站，便于边开发边验证。

#### 6. 整体项目完成度
**约 15%**（规划 4 h + 阶段 1 执行 8 h ≈ 12 h / 78 h）。

---

## 十一、汇报模板（后续每次开发结束复用）

```markdown
### 第 N 次开发汇报（YYYY-MM-DD）

### 1. 本次完成的工作
### 2. 修改或新增的文件
### 3. 执行的测试及测试结果
### 4. 当前遗留问题
### 5. 下一步建议
### 6. 整体项目完成度（百分比）
```

---

## 十二、req#1 巡检增强终验（T8，2026-11-23）

> 本节记录 req#1「巡检增强」集成回归与交付文档的实测数据。被测环境：隔离后端 `SMOKE_BASE`、演示靶站 `MOCK_BASE`（均由环境变量注入，未使用共享端口），AI 关闭（`AI_ENABLED=false`）。**未实测项明确标注，不作通过结论。**

### 1. 本次完成的工作

1. 新增聚合回归脚本 `scripts/smoke-req1.mjs`：一次跑通 R9 视觉、R11 接口结构、R10 点击无响应、R12 表单提交四套件，输出每套件断言数/通过/失败/命中类/零误报类与多轮签名比对（默认 3 轮），`--out` 限 `reports/`。
2. 按设计 §9-8-10/§9-8-11/§9-8-12 完成提交判定三项必修（M3/M1/M2），并在同一笔提交内落地运行期用例：`/p5`、`/submit-get-abort`、`/submit-write-nav`。
3. `scripts/TEST_INDEX.md` 补全本轮新增脚本的用途、命令、环境变量与前置条件（含聚合脚本与 `/p5` 探针）。
4. `README.md`、`docs/acceptance.md`（新增 A7 节）、本节记录四类能力实测数据、命令与已知限制；`docs/engineering/ENGINEERING.md` 补提交判定结论契约表。

### 2. 四类能力实测

| 能力 | 冒烟脚本 | 断言数 | 实测 |
|---|---|---|---|
| 视觉基线差异 R9 | `smoke-visual.mjs` | 40 | 40/40 |
| 接口响应结构 R11 | `smoke-api-structure.mjs` | 32 | 32/32 |
| 点击无响应 R10 | `smoke-click.mjs` | 36 | 36/36 |
| 表单提交异常 R12 | `smoke-submit.mjs` | 49 | 49/49 |
| 聚合回归 | `smoke-req1.mjs --rounds 3` | 157/轮 | 3 轮均 157/157，签名一致 |

单测：`npm run test` 177/177（9 文件，含新增 M1/M2 相关 6 例与 M3 采集契约 2 例；基线 169 例保持通过）。既有 8 条规则不回归：见第 3 节 `smoke-stage3`。

### 3. 全量脚本终跑

命令：`SMOKE_BASE=http://127.0.0.1:18071 MOCK_BASE=http://127.0.0.1:18073 node scripts/smoke-req1.mjs --rounds 3 --out reports/tests/req-1-t8-final/smoke-req1.json`（隔离后端 + 隔离靶站，端口由环境注入，AI 关闭）。

| 套件 | 断言数 | R1 | R2 | R3 |
|---|---|---|---|---|
| 视觉基线 R9 | 40 | 40/40 | 40/40 | 40/40 |
| 接口结构 R11 | 32 | 32/32 | 32/32 | 32/32 |
| 点击无响应 R10 | 36 | 36/36 | 36/36 | 36/36 |
| 表单提交 R12 | 49 | 49/49 | 49/49 | 49/49 |
| 合计 | 157 | 157/157 | 157/157 | 157/157 |

结果：3 轮签名一致（`visual:40/40:0:0:0|api:32/32:0:10:1|click:36/36:0:6:3|submit:49/49:0:9:0`），JSON 记 `signatureIdentical=true`、`blockedRounds=[]`；探活 R1 首跳 200（25ms），R2/R3 首跳失败后 1.5s 重试成功（200，3ms/2ms，`attempts=2`），首跳错误码原 JSON 未保留、脚本已改为保留 `attemptLog`；终跑前重启后端（新数据目录）未出现进程退出或端口占用。旧版聚合脚本的阻断轮与“只有断言名、无实际值”的记录见 `docs/acceptance.md` A7.3 第 5 条。

### 4. 已知限制

1. R11 跨域 opaque 误报（设计 §9-5）：跨域 `no-cors` 不可读响应命中 `urlContains` 期望时会误报 A2（连带 A4），代码修复不在 req#1 范围，需另建修复需求；不得把该组合算作“跨域不误报通过”。
2. 点击路径 `executor.ts` 的 `isLiveRegion` 未排除 `aria-live="off"`（本次 M3 只覆盖提交路径），列为下一轮候选修正。
3. 聚合多轮跑的历史异常与处置：旧版聚合脚本在共享实例上出现过两类轮次——「下一轮开始前后端不可达，整轮未跑起来」与「后端探活健康但巡检未产出交互日志（点击套件 29/36）」。前者按环境阻断处理（不计入签名分母、整轮重跑并保留记录），后者按真失败记（不重试、不标「含重试」）。终跑（隔离实例、新数据目录）3 轮 157/157 全通、签名一致；该形态在长时间连续运行时是否重现尚未验证，复跑以 `reports/tests/req-1-t8-final/smoke-req1.json` 的每轮探活与 `failures[].detail` 为准。
4. 前端七视图 1440/768/390 回归属阶段 B，依赖 req#2 `#6` 合并；截至本次交付未合并，故未执行，四类能力的平台展示标「待 #6」。

### 5. 下一步建议

- req#2 `#6` 合并后执行阶段 B 前端回归（七视图三档 + 零 console error）并补截图缺口。
- 真实系统 8 页对照取证按 req#4 `#18` 推进（`#17` 已受限关闭，验收 4/8 未验证）。
- 下一轮候选修正：`executor.ts` 的 `aria-live="off"` 对齐、R11 跨域 opaque 采集层 origin 比对。
