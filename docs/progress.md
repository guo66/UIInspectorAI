# UI Inspector AI — 开发进度

> 最后更新：2026-11-27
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

## 插件单页巡检 P0（2026-11-26）

范围：Edge MV3 扩展（独立窗口）+ 本地服务 `/api/extension/*`，开发/测试在已登录页面点插件即可完成单页巡检；12 条规则判定逻辑未改。

实现：

1. `packages/browser-collector`：页面内 DOM 摘要与遮挡候选的单一实现，插件直接调用；服务端改用该实现排在 P0.5。
2. `apps/extension`：MV3 清单、独立窗口 UI、后台采集/截图/开窗、隔离世界内容脚本、主世界 Console 与 fetch/XHR 采集；首次站点巡检申请权限并重载以拿到完整首屏日志。
3. 服务端：`POST /api/extension/adhoc-inspections`（token 鉴权、截图/快照落盘、规则执行、`kind=adhoc` 记录、同步返回 issues）、`GET /api/extension/ping`；`inspections.kind`、`page_results.viewport_*`/`capture_source` 迁移到 `user_version=3`。
4. 管理平台：巡检列表与详情标注“单页”。

验证：`npm run typecheck`（5 个 workspace）、`npm run test` 177/177、`npm run build`、`npm run build:extension` 通过；`scripts/smoke-adhoc.mjs` 15/15；Edge 实机采集 `/reports` 得到 2 条 Console 错误与 1 条 500；扩展窗口端到端跑通并返回 2 个问题；全量巡检 `/orders` 回归成功（`kind=full`）。

已知限制：单页不做视觉基线比对、不自动点击（R10/R12 无结论）；会话导入全量与页面内悬浮载体顺延 P0.5；插件未打包分发，按 `apps/extension/dist` 解压加载。

## 插件登录态全量巡检 P0.5（2026-11-26）

范围：扩展窗口用当前站点登录态一键发起项目全量巡检，不要求用户再填登录选择器；登录态只在任务内存中使用。

实现：

1. 服务端 `POST /api/extension/full-inspections`：校验项目、白名单与 `storageState` 同源覆盖，入队时携带会话；`EXTENSION_SESSION_TTL_MS`（默认 10 分钟）内未开始按 `SESSION_EXPIRED` 失败；`browser.newContext({ storageState })` 注入 Cookie 与 localStorage。
2. `GET /api/extension/site-context?url=`：按 origin 返回项目、页面清单与上次全量巡检，供扩展窗口展示。
3. 扩展：`cookies` 权限导出站点 Cookie（同源 URL + 域名过滤、去重、sameSite 映射），内容脚本导出当前页 localStorage；窗口新增“用当前登录态巡检全部页面”、进度轮询与打开结果。
4. 全量页面结果补 `captureSource=playwright` 与 1440×900 视口；`inspections.session_source` 记录 `form/extension/none`（迁移到 `user_version=4`）。

验证：`smoke-full-session.mjs` 12/12（空登录态 `SESSION_INVALID`、202、双页完成、异常命中、full 类型、截图齐全、Playwright 采集）；扩展窗口实机发起双页全量，2/2 页、高危 2、状态成功；表单登录全量回归 1/1 页成功。

## 巡检方案 Plan 基础版 P1（2026-11-26）

范围：把“项目页面清单”升级为可版本化的巡检方案，全量任务执行方案快照并记录版本；本版不做页面发现与逐页编辑。

实现：

1. `inspection_plans` 表（revision/status/plan_json/created_by/source）与 `projects.active_plan_id`；`inspections.plan_id/plan_version`；迁移到 `user_version=5`。
2. `packages/shared/src/plan.ts`：`canonicalizePath`（去查询串、数字/UUID/长十六进制段归一、保留 hash 路由）、方案/页面 Schema、DTO。
3. 项目创建/更新 routes 时自动生成新方案并激活，旧版本归档；页面未变则保留当前方案（含未来手工启停状态）。`ensureActivePlan` 为存量项目按 routes 懒生成。
4. runner 在任务开始时冻结启用页面并写入 `planId/planVersion`，执行中不改读最新方案；扩展 `site-context` 返回当前方案，全量入口显示「方案 vN · M 个页面」。
5. 管理平台项目弹窗顶部新增「巡检方案」：当前版本、页面 canonical、历史版本切换；任务详情显示「方案 vN」。

验证：`plan.test.ts` 7 例；`smoke-plan.mjs` 12/12（自动 v1、2 页、canonical、更新 routes 生成 v2、旧版归档、任务绑定 v2 且按 3 页执行）；项目弹窗无 console error，方案区块与历史版本可见。

## Plan 页面发现与草稿编辑 P1（2026-11-26）

范围：在方案基础上补“发现候选页面 → 人工确认 → 激活”；发现只读，不点击菜单、不写巡检记录。

实现：

1. `POST /api/projects/:id/plans/discover`：按项目登录配置（或可选 `storageState`）打开首页，抓取同源 `<a href>`，过滤退出/删除/审批/下载等危险入口，与现有 `routes` 合并、按 canonical 去重，生成 `source=discovery` 的草稿方案；不自动激活。
2. `PUT /api/projects/:id/plans/:planId`：仅草稿可编辑，只允许改名与启停，页面 path/canonical 不变。
3. 管理平台「巡检方案」新增“发现页面”按钮与草稿编辑器：勾选启用、改名、保存草稿、激活方案；激活后旧方案归档、项目 routes 回写为方案页面，全量任务按新方案执行。
4. 发现结果保留现有 `routes` 名称优先，扫描到的新页面追加；当前页兜底纳入。

验证：`smoke-plan-discovery.mjs` 11/11（草稿、4 个页面含 `/orders` 与 `/reports`、改名/启停、激活、只执行 1 页）；隔离前端 5174 实测发现→草稿→激活全流程，零 console error；`smoke-plan.mjs` 12/12、`smoke-full-session.mjs` 12/12、`smoke-adhoc.mjs` 15/15 未回归。

## 方案交互步骤冻结（2026-11-26）

把 `interactionConfig` 纳入方案：`InspectionPlan.submitEnabled` 与 `PlanPage.steps` 随方案版本冻结，任务执行只读冻结快照。

实现：

1. 方案 Schema 增加 `submitEnabled` 与页面级 `steps`（沿用 `InteractionStepSchema`，每页 ≤5）；旧方案解析时按默认值补空。
2. `buildPlanPages` / `applyInteractionConfig` 把项目步骤挂到对应页面；方案创建、发现草稿、项目保存统一走这套映射。
3. `samePages` 同时比较页面身份与步骤；只改步骤也会生成新版本。`ensureActivePlan` 对缺步骤的存量方案自动补新版。
4. 激活方案时把 `submitEnabled` 与步骤回写 `projects.interaction_config`；项目表单激活后同步回填，避免下次保存覆盖方案。
5. runner 用任务冻结的 `pages[].steps` 构造交互配置，不再读项目最新配置；任务回切旧方案可恢复当时的步骤。

验证：`plan.test.ts` 8 例（新增步骤挂载）；API 实测 v1 有 1 步 → 去掉步骤生成 v2（0 步）→ 回切 v1 后项目配置恢复 1 步 → 巡检 `interactionLog` 1 条且 `planVersion=1`；typecheck、184→185 测试、web/extension 构建通过。

## 方案草稿内步骤编辑（2026-11-26）

方案草稿现在自包含页面与交互行为：可在草稿里逐页增删步骤、设置点击/提交、期望信号与超时，并切换「允许提交」，不必再回项目表单改。

实现：

1. `PUT /api/projects/:id/plans/:planId` 扩展 `pages[].steps`（每页 ≤5）与 `submitEnabled`；服务端强制 `routePath=page.path`，校验总步数 ≤25、存在提交步骤时必须开启提交，否则 400。
2. 新增 `PlanStepEditor.vue`：草稿表格展开行内编辑步骤（类型/选择器/标签/期望信号/超时），最多 5 步；草稿头提供「允许提交」开关。
3. 保存草稿写回 `plan_json`；激活时仍回写项目 `routes` 与 `interaction_config`，父表单同步刷新，避免旧配置覆盖。
4. 步骤仍可用项目表单「巡检增强」编辑，保存项目也会生成新方案版本，两条编辑入口最终落到同一方案字段。

验证：API 实测草稿加 1 步 → 激活后项目配置 1 步、巡检 `interactionLog=1`；提交步骤 + 未开启提交返回 400；隔离前端 5174 展开草稿行添加 `#btn-save` 并激活，零 console error，项目配置回读 1 步；typecheck、185 测试、web/extension 构建通过。

## 页面发现：受限菜单点击（2026-11-26）

在首页链接扫描之外补 SPA 菜单点击：只在菜单容器内点击，最多 15 次，跳过退出/删除/新增/保存/提交/审批/支付/下载等危险文案与 disabled 项；点击后收集当前 DOM 链接，若发生导航则记录目标 URL 并回到首页继续。

实现：

1. `MENU_SCRIPT` 采集 `role=menuitem/treeitem` 与常见菜单类名的可见项，生成唯一 CSS 路径；跳过 `<a>`（链接已由锚点扫描覆盖）。
2. 每次点击后重新查询候选，按 `tag|text|class` 去重；导航则 `addUrl` 记录目标并回首页，避免遗漏无 href 的菜单入口。
3. 发现结果的 `scanned` 为累计链接数，新增 `menuClicks`；接口与前端 toast 展示“展开 N 个菜单”。

验证：临时 SPA 页面（`li.menu` 点击跳转、无 href）发现 3 次菜单点击，候选得到 `/`、`/orders`、`/reports`、`/settings`；原 mock 靶站 4 页发现、草稿/激活流程回归通过。

## 页面发现修复：登录后入口（2026-11-26）

现象：真实系统点「发现页面」只得到登录页。原因不是登录失败，而是登录成功后仍去打开 `baseUrl` 根路径；该系统的工作台在 `/login#/workpanel...` 下，根路径展示登录页，于是只扫到登录页。

修复：发现入口改为项目首个已配置页面（无页面时回退 `baseUrl`）；菜单点击导航后也回到该入口。实测真实系统 `CICP tt环境`：15 次菜单点击发现 8 个页面（首页/患者档案/患者管理/随访项目/设备列表/设备收发/问卷管理 + 原登录路由），生成草稿方案供确认。

## A1 交互发现与项目弹窗重排（2026-11-26）

交互发现（A1）：在方案页面上枚举安全按钮（查询/筛选/详情/展开/Tab 等），逐个点击，只把“点击后 URL 变化”的目标页加入草稿；弹窗/Tab 等无 URL 变化状态留到 A2。

实现：

1. `POST /api/projects/:id/plans/discover-interactions`：以当前方案页面为种子（最多 5 页 × 4 控件），每个控件前重置页面；安全文案白名单 + 危险文案黑名单，跳过 submit/disabled；记录 URL 变化目标与名称，生成草稿。
2. 抽取 `openProjectPage` 统一登录/会话注入，页面发现与交互发现复用。
3. 项目弹窗改为「基础配置 / 登录与增强 / 巡检方案」三页签：基础页只留名称、地址、登录方式、页面、AI；登录配置与增强、基线收进第二页；方案收进第三页；弹窗宽 820、内容区滚动。

验证：临时站点（查询订单按钮跳转 /orders、详情按钮只弹窗）实测 `controls=2`、`clicks=1`，仅 `/orders` 入草稿；项目弹窗三页签渲染、零 console error；真实系统方案页签显示当前 v3 与草稿 v5、发现页面/发现交互按钮可用。

### A1 修正：真实系统控件识别（2026-11-26）

用户实测提示“未发现会改变 URL 的安全交互”。排查发现两处识别缺口：

1. Ant Design 按钮文本带空格（`查 询`、`重 置`），白名单正则直接匹配失败；
2. 表格“详情”是 `<div class="cursor-pointer">详情</div>`，不是 `button/a/role=button`，原选择器漏掉。

修正：控件文本压缩空白后匹配；选择器补 `[class*="cursor-pointer"]` / `[class*="clickable"]`；候选池从 8 扩到 50 后再按白名单过滤；跳过导航/菜单容器；跳过登录页种子；只有“新增 canonical”才计一次点击，避免查询刷新参数造成假成功。

真实系统复测：12 个安全控件、3 个新 URL 页面，基于 8 页草稿生成 v6（11 页）；项目弹窗「巡检方案」显示 v6 草稿，可勾选/改名/激活。

## 页面发现并入跳转页 + A2 同页交互状态（2026-11-26）

页面发现现在一次完成：链接扫描 + 受限菜单点击 + 安全按钮的 URL 跳转页；不再单独暴露“发现跳转页”。「发现交互」专门补同 URL 状态：点击前后对比文本、弹窗数、激活 Tab，有变化就生成一个 `PlanState`，记录单步到达步骤。

实现：

1. `PlanPage.states`（id/name/enabled/steps）随方案冻结；草稿 PUT 接受 states，服务端强制步骤 `routePath=page.path`，总步数仍 ≤25。
2. runner 把每个启用页面和每个启用状态展开成执行目标；状态目标先执行到达步骤再采集 DOM/截图/规则，页面结果名显示“页面 · 状态”；视觉基线因同路径暂跳过（`state_variant`）。
3. 项目保存同步方案时按 canonical 保留 states；激活方案仍只把基础页面写回项目 routes/交互配置，状态只存在于方案。
4. 草稿展开行显示页面步骤编辑器和状态标签；状态暂只读，不可编辑/禁用。

验证：临时站点 1 个页面 + 详情弹窗 + 查询结果，发现 2 个状态；激活后巡检 3 条页面结果（页面/详情/查询），状态视觉为 `state_variant`；页面发现一次同时得到 `/` 与 `/other` 跳转页；草稿保存后 states 仍为 2。

## 规则优化：表格滚动内容与纯装饰层不再误报（2026-11-26）

真实系统复跑时，Ant Design 表格页出现两类误报：R4 把 `.ant-table-header` 的 `table`/`colgroup`/`col`（宽度 2320px、视口 1440px）判为“超出视口被裁切”；R5 把固定右列「操作」压住表头与单元格判为“元素被浮层遮挡”。按用户口径：表格 body 内滚动出现的滚动条与重叠属正常；元素超出视口的标准是“界面上看不到且无法通过滚动条查看”。

改动：

1. `packages/shared/src/schema.ts`：`DomSummary.overflowElements` 增加可选 `hasContent`（承载文字/图片/控件）与 `reachableByScroll`（可横向滚动查看）；`OverlapCandidate` 增加可选 `tableLayout`（表格内滚动/固定列重叠）。
2. `collector.ts` 与 `packages/browser-collector`：溢出采集按“最外层承载内容的元素”去重（整表越界不再逐列/逐格上报）；`reachableByScroll` 依次检查祖先横向滚动容器、以及表头/表体分离且列结构一致的兄弟滚动容器（antd/Element Plus 的表头 `overflow:hidden`、表体 `overflow:auto` 滚动同步）。
3. R4 只报 `hasContent !== false` 且 `reachableByScroll !== true` 的元素；R5 跳过 `coveringKind` 与 `tableLayout` 候选。

验证：`npm run test -w @uiai/server` 10 个文件 192 例通过；`npm run typecheck` 五个 workspace 通过；本地 Playwright 夹具（2400px 表头 + 可横向滚动表体 + sticky 右列 + `overflow:hidden` 横幅 + 纯装饰层）实测：仅真实裁切横幅上报 1 条 R4，表格元素与装饰层零上报，sticky 重叠零上报。

## 图片加载失败规则优化：占位/默认图不再误报（2026-11-27）

真实系统「患者档案详情」页连续两轮报 `image-broken`，证据是 `src` 为空。核查快照发现该 `<img width="94" height="94">` 既没有 `src` 属性，又位于 `<div class="hidden">` 容器内：它是等待数据填充的占位槽位，用户界面上本来就看不到，不属于图片加载失败。按用户口径：加载失败后设置了默认图/占位图的不算异常。

改动（服务端与插件两套采集实现同步）：

1. 图片失败采集新增 `isHandledImage`：未指定 `src`/`srcset` 的占位槽位、`about:blank`/`javascript:` 地址、祖先 `display:none`/`visibility:hidden`（最多 8 层）一律不计入 `brokenImages`。
2. 已用 `onerror` 换成默认图/占位图的图片，替换完成后 `naturalWidth > 0`，本身就不会进入失败列表，无需额外白名单。
3. 规则层不变：仅对真实可见且加载失败的图片上报。

验证：`npm run test -w @uiai/server` 192 例通过；`npm run typecheck` 五个 workspace 通过；新增 `scripts/check-image-rules.mjs`（data URI 夹具 6 个 img）4/4 通过，服务端采集脚本与 `packages/browser-collector` 对同一夹具输出一致（仅可见失败图上报告警）。

## 交互步骤可视化与元素选择（2026-11-27）

反馈的两个问题：发现出的交互只在草稿里显示状态标签，看不到步骤；手动添加要求业务用户写 `#selector`。

处理：

1. 草稿展开行把 `PlanState` 列成「点击「我的患者」」交互步骤行，支持启停/删除；草稿头显示候选页面与交互步骤数。
2. 手动添加改为「选择页面元素」：服务端按项目登录态打开当前页面，列出可见的按钮/链接/Tab（过滤禁用项、数字步进器和重置/删除等危险动作），业务用户按名称选择。
3. `PlanStepEditor` 主界面只保留动作/目标元素/预期；真实 selector、label、timeout 收进「高级（工程师）」折叠区。
4. 保存草稿前校验：存在未选择元素的步骤会提示；提交步骤仍要求允许提交。

验证：真实患者档案页返回 10 个候选（卡片信息设置/全部/我的患者/查询/患者链接）；前端选择「查 询」后步骤显示「查询」；临时方案状态行显示「点击「我的患者」」；零 console error。

补充：交互步骤区提供「+ 添加交互」，选择元素后直接为当前页面创建 `PlanState`（名称=元素文案，步骤=点击），不再只能加到页面顺序步骤；页面顺序步骤收进「高级」折叠，避免和独立交互混淆。

## 页面优化：侧栏精简与巡检结果异常/失败信息（2026-11-27）

1. 侧栏移除「异常列表」主导航项（`/issues` 路由与页面保留，仍可从巡检报告「看证据」进入）。
2. 巡检结果页页头新增「查看报告」主按钮（不再放在表格行内），与「查看失败原因（N）」并列。
3. 页面结果表列顺序调整为：页面／状态／异常类型／交互／路由／截图·失败原因／查看证据（末列）；移除 HTTP 与加载耗时，「地址」改为「路由」（保留 pathname 与 hash 路由，去掉协议主机与查询参数）。
4. 页面结果按异常数降序排列：有异常的页面在前，异常数多的更靠前，数量相同保持采集顺序。
5. 「异常类型」列：随页面结果并行拉取该巡检的异常清单（`/api/issues?inspectionId=`），按页面去重后最多展示 2 个类型标签（超出显示 `+N`，完整类型在 `title` 中）；标签按用户要求改为 `--uiai-danger` 实底白字（表格与证据抽屉一致，UI-SPEC 登记为标签口径例外）。
6. 「查看证据」列：点击打开该页「异常证据」抽屉，按异常列出严重度、类型、标题、描述、选择器、截图与原始证据 JSON，并可「查看完整证据」跳转异常详情抽屉。
7. 失败页保留「查看失败原因」入口：页头「查看失败原因（N）」仅在存在失败时出现，弹窗列出巡检级失败与页面级失败原因，失败原因类型按采集错误文案归类（登录失效／加载超时／网络错误／地址被拒绝／页面崩溃／其他）；新增 `apps/web/src/utils/failure.ts` 与夹具 `scripts/check-failure-types.mjs`。
8. 同步 UI-SPEC「2.0 修订 2」。

验证：`node scripts/check-failure-types.mjs` 9/9 通过；`npm run typecheck -w @uiai/web` 与 `npm run build -w @uiai/web` 通过；本地 1440/390 实测行序（异常数降序，首行「报表中心」，无异常页面排在末尾）、列顺序与末列「查看证据」、路由列（`/dashboard`、hash 路由 `/login#/workpanel`）、无 HTTP/加载耗时、异常类型标签（实测背景 `rgb(180,35,24)`、文字 `rgb(255,255,255)`，表格与抽屉一致）、证据抽屉（720px／390 全宽）与「查看完整证据」跳转均正常，1440/390 无页面级横向滚动。

## AI 交互发现（阶段 1，2026-11-27）

「发现交互」改为 AI 优先：采集页面可见按钮/链接/Tab（含角色、文案、ref，不含整页表格），脱敏手机号/证件号/邮箱后交给 AI；AI 只能返回 ref、名称、理由，不能返回 selector；服务端按 ref 映射真实选择器，逐个点击验证 URL/弹窗/Tab/文本变化，有效才写入 `PlanState`。

- 新增 `DISCOVERY_AI_ENABLED` 独立开关（默认 true），不影响 `AI_ENABLED` 的巡检/诊断；AI 失败或关闭时回退原规则扫描。
- `PlanState.reason` 保存 AI 理由，草稿交互行 hover 可见；AI 名称直接作为步骤名。
- 页面发现（含跳转页）固定 `useAi=false`，避免页面扫描触发多次模型调用。
- 预览环境实测：更新 `AI_API_KEY` 后 AI 分析成功；真实系统 5 个页面共 47 个候选，AI 选出 3 个交互，验证后新增 1 个页面、4 个交互步骤（含已有「我的患者」），生成草稿 v8。

## AI 交互组：输入/查询/重置/多步（2026-11-27）

按确认口径补齐：固定测试值（姓名“测试”、手机号 13800000000…）+ 允许空结果；查询有 XHR/fetch 即算有效；重置不再被危险词误杀；AI 不设数量上限，按页面交互组返回多步 `fill → click`；分页/关注候选加入采集并强制至少各一条。

- `InteractionStep.type` 增加 `fill` + `value`，runner 先填后点；`PlanState.steps` 最多 5 步，步骤名/值写进计划。
- 页面元素候选增加输入框（按 placeholder 推导固定测试值）和星标；手动添加也可选输入框。
- AI 提示要求：筛选必须组合为 fill+click，有分页/关注时必须包含；真实系统 v9 起已出现 `按编号查询患者`、`重置查询条件`、`按手机号查询患者` 等 2 步交互。
- 待修：关注星标在真实表格里因行数据异步渲染/深层 selector，验证点击仍超时；当前页面未出现分页控件，分页验证尚未在真实系统复测。

## 测试数据写模式（2026-11-27）

按“保留测试数据”口径接入写操作底座：

- `ALLOW_WRITE_INTERACTIONS` 独立开关（本地 `.env=true`，示例默认 false）；写模式下 AI 可选择新增/创建/保存，删除/编辑/审批/支付/退出仍禁止。
- 测试数据固定规则：姓名/名称 `UITEST_<timestamp>`、编号 `UITEST-<timestamp>`、手机号 `13800000000`；自动创建的数据保留，不自动删除。
- PlanState 增加 `kind`/`sideEffect`；写交互标记「有副作用」，草稿可人工删除。
- 弹窗一层、二级页面一层尚未接入，下一步按入口→弹窗内部 / 详情页新页面实现。

## 写模式底座 + 二级页面/弹窗一层（2026-11-27）

- `ALLOW_WRITE_INTERACTIONS`：本地开启，AI 可选新增/创建/保存；删除/编辑/审批/支付仍被拦；测试数据使用 `UITEST_<timestamp>`，保留不自动删除；写状态标 `kind=write/sideEffect=true`。
- 二级页面：发现队列支持一层下钻，详情页 URL 变化后加入队列继续扫描（最多 5 个二级页），不再递归。
- 弹窗：入口场景打开 modal/drawer 后，读取弹窗内控件，再调 AI 生成 2 步状态（入口 → 弹窗内动作），最多 3 个内部动作；当前只生成步骤，点击验证仍待补。
- 真实系统尚未跑写模式/弹窗回归；星标与分页验证仍未闭环。

## 弹窗组合步骤回放（2026-11-27）

弹窗状态不再只是 AI 生成：对每个「入口 → 弹窗内动作」组合重新打开页面、执行入口、执行内部步骤，只有 URL/签名/请求发生变化才写入草稿；失败丢弃并记日志。写操作以请求/页面变化为准，`UITEST_` 数据保留。二级页面队列按一层下钻（最多 5 个详情页），不递归。

尚未在真实系统验证写模式/弹窗回放，避免未经确认批量创建数据。

## 真实写操作受控验证（2026-11-27）

用 `新增患者` 弹窗创建了 `UITEST_<timestamp>` 测试数据（手机号 139...，保留不删）。保存后系统弹出“加入研究项目/加入筛查项目/暂不加入项目”后置弹窗，说明单次“保存”并未结束流程；后续弹窗状态需要把「跳过」纳入步骤，否则执行后仍停在二次弹窗。

## 弹窗组合/二级页面真实验证 & 草稿清理（2026-11-27）

- 修复弹窗遮罩残留：每个场景前先 `about:blank` 再打开目标页；弹窗内部 AI 能拿到 14 个控件并生成组合步骤。
- 真实 v14 已生成：`新增设备 → 填写设备编号 → 确定 → 跳过继续`（4 步）、`新增患者 → 搜索 → 确定`（3 步）；新增二级页面 `visitproject/add`。
- 新增「清理重复」：按步骤签名去重、删除被“入口 → 内部动作”覆盖的入口状态、删除只有“新增”没有保存的写状态；v14 从 32 条降到 27 条。
- 患者档案「新增患者」仍只有入口点击（表单字段多、必填校验未通过），待专项补。
