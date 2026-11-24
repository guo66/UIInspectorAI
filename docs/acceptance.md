# UI Inspector AI — MVP 验收标准

> 最后更新：2026-11-11
> 用法：每阶段结束时勾选，未实测不得勾选（对应 `初始化.md` "禁止虚报进度"）。

---

## A. 阶段验收

### A0 阶段 0 — 技术验证
- [x] 技术栈与项目结构确定
- [x] Playwright 最小 Demo 运行成功（msedge，234 ms）
- [x] 截图 / DOM / Console / Network 四类采集可用
- [ ] AI API 调用方案经真机验证
- [ ] AI 输出经 Schema 校验通过
- [x] 关键技术风险已评估（architecture.md §7）

> 未勾选两项阻塞原因：无 `DEEPSEEK_API_KEY`。

### A1 阶段 1 — 工程初始化 ✅ 已完成（2026-11-11）
- [x] 前后端可用单条命令启动（`npm run dev`）
- [x] `/api/health` 返回 ok（含 DB / AI / 浏览器 / 白名单状态）
- [x] 项目可创建/查询，进程重启后数据仍在（SQLite 文件持久化）
- [x] 密码在 DB 中为密文，在任何响应中为 `***`/`hasPassword`
- [x] 非法请求体返回 400 且含字段级错误
- [x] 未捕获异常被统一转换为 `{ok:false,error}` 而非进程崩溃
- [x] 附加：非白名单域名/私网地址在项目创建阶段即被 403 拦截
- [x] 附加：`npm run typecheck` 三个 workspace 全绿，`npm run build` 通过

> 验证方式：`node scripts/smoke-stage1.mjs`（22/22）+ Playwright UI E2E（7/7）。

### A2 阶段 2 — 巡检执行器 ✅ 已完成（2026-11-11）
- [x] 自动访问 ≥5 个页面（实测 7 页）
- [x] 每页有独立 `page_results` 记录
- [x] 截图、DOM 快照、console、network 均落盘且可读取
- [x] 记录页面加载耗时（1327~1336 ms）
- [x] 单页超时/报错不中断任务，最终状态为 `partial`（`/slow` 触发 15s 超时，其余 6 页正常）
- [x] 非白名单域名被拒绝执行（创建期 403 + 运行期 assertUrlAllowed 双保险）
- [x] 附加：自动登录成功（表单登录 demo/demo123 → 受保护页可访问）
- [x] 附加：前端可发起巡检、轮询进度、查看逐页截图

> 验证方式：`node scripts/smoke-stage2.mjs`（26/26）+ UI E2E（9/9）。

### A3 阶段 3 — 规则引擎 ✅ 已完成（2026-11-11）
- [x] 白屏 / 水平溢出 / 主区尺寸 / 元素超视口 / 元素重叠 / 图片失败 / Console 错误 / 请求失败 共 8 条规则可独立运行
- [x] ≥5 类异常实际检出（实测 **7 类全命中**）
- [x] 每条异常含类型、描述、URL、元素信息、位置、严重度、原始证据
- [x] 规则层不调用 AI（纯函数，可单测）
- [x] 正常页面零误报（`/settings` 0 条；含 SPA 加载态与浮层白名单用例）
- [x] `ERR_ABORTED` 不被误报为请求失败
- [x] 规则单测通过（21 例）

> 验证方式：`npm run test -w @uiai/server`（21/21）+ `node scripts/smoke-stage3.mjs`（24/24）。

### A4 阶段 4 — AI 诊断 ✅ 已完成（2026-11-11）
- [x] 输出 100% 通过 Zod 校验（mock 与真实模型均验证）
- [x] 仅对 high/medium 调用，调用量受控（并发限流 + 条数上限）
- [x] 超时/坏 key/断网时巡检不失败，`ai_status='failed'`（无效 Key 实测 10/10）
- [x] 诊断结果与原始异常证据可关联（截图 + evidence + pageResultId）
- [x] 关闭 AI 的项目不写诊断、巡检仍 success
- [x] 手动重跑诊断可用
- [x] **对真实异常产出根因分析（真实 Key）** —— `deepseek-flash` 9/9，根因具体到 ant-modal 遮罩
- [x] **修复建议可执行、具体（真实 Key）** —— 建议含接口排查、请求层统一错误处理、可访问性处理等 3~4 条

> 验证方式：`node scripts/smoke-stage4.mjs`（15/15）、`smoke-stage4-degrade.mjs`（10/10）、`smoke-stage4-real.mjs`（9/9）、单测 36/36。

### A5 阶段 5 — 管理平台 ✅ 已完成（2026-11-11）
- [x] 前端可创建项目并配置登录信息与路由列表
- [x] 可发起巡检并看到进度（1s 轮询，进度可达 100%）
- [x] 可查看巡检记录与页面级结果（逐页截图、耗时、失败原因）
- [x] 可查看异常列表并按严重度/类型过滤
- [x] 异常详情展示截图 + bbox + 元素信息 + 规则证据 + Console/Network 证据
- [x] 异常详情展示 AI 根因与修复建议（当前 model=mock，真实模型待 Key）
- [x] 巡检报告可完整展示并可导出 JSON
- [x] 首页概览四项指标 + ECharts 严重度分布 + 最近巡检
- [x] 界面采用现代简约风格（设计令牌 + Element Plus 变量覆写，见 architecture.md §9）

> 验证方式：`node scripts/smoke-stage5.mjs`（21/21）+ Playwright UI 验证（图表/报告/下载）。

### A6 阶段 6 — 联调与演示 ✅ 已完成（2026-11-11）
- [x] 5 个模拟业务页面可自动巡检（实际 8 个）
- [x] ≥5 类异常被识别（7 类注入缺陷全部命中）
- [x] 截图与诊断结果可查
- [x] 巡检报告完整展示并可导出
- [x] **完整演示流程连续执行 3 次无失败、结果一致**（`stability-3x.mjs` 12/12，签名一致，耗时极差 550ms）
- [x] **接入真实内网系统并验证**（心吉康平台「工作台」9/9，2 步登录，命中 3 条真实遮挡异常 + AI 诊断）
- [x] 演示脚本与故障排查文档（`docs/demo.md`）

---

## A7 req#1 巡检增强四类能力（R9~R12）— 2026-11-23

> 数据来源：`scripts/` 冒烟脚本与 `apps/server/test/` 单测在同一隔离环境实测（后端 `SMOKE_BASE`、靶站 `MOCK_BASE` 均由环境变量注入，未使用共享端口）。**未实测项一律标注，不作通过结论**。
>
> **验收端点双轨（2026-11-23 定稿，验收与合并引用以此为准）**
> - 阶段 A 初版 = `0f21d32`：`#94`/`#95` 仅作记录，不作验收依据。
> - 阶段 A 收口记录 = `b5b78de`（含已证刷绿路径——`pageOf()` 全局抛 `EnvBlocked`，把单路由缺页洗成「环境无效」移出签名分母；`20783ea` 已回退该做法）——**仅作阶段 A 记录，不作验收端点**；`#97`/`#98` 覆盖范围限于该提交。
> - 阶段 A 之后四笔分归：`20783ea`（单路由缺页按失败记）、`4ba468d`（`readAiEnv` 重试）归 dev-04；`e4bc068`（缺页取值守卫，兼修 `/settings` 缺页假通过）、`8d53025`（探针 `detail` + 签名文案诚实化）归未登记并发执行，**经本轮限定复审覆盖**（干净检出 `8d53025` 复跑：单测 177/177、`smoke-req1 --rounds 3` 三轮各 157/157、`smoke-visual` 3×40/40、`[env-blocked]` 0 次）。**验收端点 = `8d53025`（代码）+ 文档面随本文件后续提交**。
> - 抖动频次以 A7.3 第 6 条为准（6 次调用 4×40/40 + 38/40 + 39/40，2/6 次断言失败、非崩溃、无效轮 0、`exit 3` 共 0；执行者未自报会话）；**不得与 `157/157×3` 合并表述**。

### A7.1 四类能力实测

| 能力 | 规则 | 冒烟脚本与断言数 | 实测结果 | 误报控制 |
|---|---|---|---|---|
| 视觉基线差异 | R9 `visual-change` | `smoke-visual.mjs` 40 项 | 40/40 | `/settings` 零误报；`/orders` 被 R2 抑制；阈值 OR 判定与人工覆盖对齐后零缺陷 |
| 接口响应结构 | R11 `api-structure` | `smoke-api-structure.mjs` 32 项 | 32/32 | A1~A4 命中各 1 条 high + 白屏联动 `blankLinked`；正常页/正常接口零误报；R8/R7 不回归 |
| 点击无响应 | R10 `click-no-response` | `smoke-click.mjs` 36 项 | 36/36 | 四信号判定：#btn-save/network/route 判 `responded`、#btn-disabled 记 `disabled`、#btn-dead 四信号全 0 稳定 1 条；安全门 `dangerously`/`route_unmatched` 分支覆盖 |
| 表单提交异常 | R12 `form-submit` | `smoke-submit.mjs` 49 项 | 49/49 | 正常提交 `ok` 零缺陷；S4 `error-shown` 零缺陷；静态 live 文案与 `aria-live="off"` 区域（成功文案与错误关键词文案两面）均不计反馈、不产生 `explicitError`；无关跨域失败不抢占 |

提交判定三项必修（T8 验收第 8 条，设计 §9-8-10/§9-8-11/§9-8-12）本次在同一笔提交内完成：

| 项 | 修法 | 运行期用例与结果 |
|---|---|---|
| M3 | 采集脚本对 `aria-live="off"` 无条件排除（删去 `role=alert/status` 例外） | `/p5`（`role=status` + `aria-live="off"`）两个按钮：写「保存成功」与写「提交失败：请重试」（命中 `EXPLICIT_ERROR_PATTERN`）→ 均 `outcome=no-feedback`、`feedback.kind=none`、无 `explicitError`、各 1 条 high；`/api/mock/p5-text` 回执证明两段文案确实写入 off 区 DOM（区分“被排除”与“没写”）；对照 `/submit-ok` 仍为 `ok` |
| M1 | 提交请求按 `form.action` + `method` 匹配；同源 GET 仅作弱候选且不继承失败语义 | `/submit-get-abort`（同源 GET 断连）→ `outcome=no-request`（high）+ `reason=no-write-request`，未出现 `request-failed`（medium） |
| M2 | 已观测写方法响应时以响应定性，导航不遮蔽判定 | `/submit-write-nav`（POST 500 后 `location.href`）→ `error-no-feedback`（high）+ 请求元数据 `POST/500`；对照 `/submit-nav`（无写响应 + 导航）仍为 `unobservable` 零缺陷 |

### A7.2 聚合回归与单测

- 单测：`npm run test` **177/177**（9 个文件），其中提交判定新增 M1/M2 相关 6 例与 M3 采集契约 2 例（`aria-live="off"` 无条件跳过、反馈区选择器不得收窄；基线 169 例保持通过）。
- 聚合脚本 `scripts/smoke-req1.mjs`：一次跑通 R9~R12 四套件并做多轮签名比对，命令 `SMOKE_BASE=… MOCK_BASE=… node scripts/smoke-req1.mjs --rounds 3`。**实例数字（仅 dev-05 19:34 单次聚合的实例内观测，非项目级结论）**：3 轮各 157/157、`signatureIdentical=true`。**同段反证**：审查方在 `0f21d32` 独立实例执行同一命令得 `signatureIdentical=false`（R1 visual 38/40，间歇），因此 T8 第 6 项按「未达成（套件级间歇）」登记，详见 A7.3 第 6 条与 A7.4 的出处说明。**本项不得表述为“3 轮签名一致”**。旧版脚本的阻断轮与证据缺失记录见 A7.3 第 5 条。
- 既有 8 条规则不回归：`smoke-stage3.mjs` 见 A7.4。

### A7.3 已知限制（未修复，如实登记）

1. **R11 跨域 opaque 误报（设计 §9-5 已知限制）**：跨域 `mode:'no-cors'` 响应体不可读且页面 origin 与响应 origin 不同时，若同时命中 `urlContains` 期望，会以 `bodyBytes=0`、`contentType=''` 误报 A2（并连带 A4）。触发条件、影响与修复载体见接口分册 §2/§7/§9-5（提交 `d3ffe34`）；代码修复不在 req#1 范围，需另建修复需求。**任何结论不得把该组合算作“跨域不误报通过”**。
2. **点击路径 `aria-live="off"` 未对齐（设计 §9-8-10）**：`interaction/executor.ts` 的 `isLiveRegion` 仅判“存在 `aria-live` 属性”，未排除 `off`。本次 M3 只改提交路径采集脚本；点击路径需独立回归与 `smoke-click` 断言，列为下一轮候选修正。
3. **前端展示相关（req#2/#3）**：四类能力在 Web 平台的展示（逐页证据、基线对比图、提交/点击步骤面板）属 req#2 `#6` 与 req#3 范围，**状态为「待 #6」**，本文件不作通过结论。
4. **靶站机制验证不等同真实系统结论**：R9~R12 的实测均在演示靶站上完成，真实系统只做了接入与单页/8 页巡检（见 req#4 报告）。
5. **聚合多轮跑的环境阻断记录（2026-11-23 实测）**：终跑前用旧版聚合脚本（无探活、失败只留断言名）在共享实例上出现过两类轮次异常：① 下一轮开始前后端不可达（子脚本 107~137ms 非零退出、探活失败），整轮未跑起来；② 后端探活健康但巡检未产出交互日志，点击套件 29/36。前者按「环境阻断」处理（不计入签名分母、整轮重跑并保留记录）；后者按真失败记（不重试、不标「含重试」）。据此聚合脚本已补：失败断言保留断言名与实际值（`failures[].detail`）、每轮开跑前探活后端与靶站并写入 JSON、阻断轮与可计轮分列。**旧记录中三条 M3 失败只有断言名、无实际值，按「证据缺失」处理，不据此推断原因**；修复后同环境单跑 `smoke-submit` 49/49、终跑 3 轮 157/157 全通（A7.4）。终跑中 R2/R3 的探活依赖 1.5s 重试成功（`attempts=2`），首跳错误码在旧 JSON 中未保留；脚本已改为保留全量 `attemptLog`，重跑会记录首跳错误码与耗时。
6. **visual 套件的两类失败需分开看待（内容 dev-04 / 载体 `a4b0493`；`0f21d32` 仅 `scripts/TEST_INDEX.md` 一行。单路由缺页改造后的 6 次调用 `smoke-visual`：**4×40/40 + 1×38/40 + 1×39/40**，2/6 次调用出现断言失败、非崩溃）**：
   (a) **脚本健壮性（测试侧，已在 `scripts/` 内修）— 2 次调用**：巡检某轮返回 0 页面时，`smoke-visual.mjs`
       对缺失页面直接取 `.id`（原 `:186` 的 `page.id`、调用 3 的 `wrongPage.id`，抛错位置 `:308:29`）抛
       `Cannot read properties of undefined (reading 'id')`，把环境问题变成脚本异常并中断断言（实测 8/14、29/31）。
       现改为：`runRound` 遇 `pages.length===0` 抛 `EnvBlocked`，进程以 **退出码 3** 结束并打印
       `[env-blocked] <原因>`，由聚合脚本判为「无效轮」——**不计入签名分母、单独登记**。
       **单路由缺页不作废整轮**：`pageOf()` 恢复为返回 `undefined`，相关断言带 `pageCount`/`pageFound`/
       `inspectionError` 证据按失败记（缺页可能是采集缺陷，不能洗成“环境无效”移出分母）；巡检
       `status=failed` 但仍有页面时同样按失败记。
       **取巡检详情的入口同样先判页面存在**：`未变化页 /settings` 一节原直接取 `lastRound.page.inspectionId`，
       变异 2 第 3 轮缺页时会抛 `TypeError` 并中断后续断言；现改为先判 `page` 存在再取
       `inspectionId`，缺页按失败记并在 detail 中带 `inspectionId`/`pageCount`/`pageFound`/`inspectionError`。
       该入口同时修掉一处**缺页假通过**：缺页时 `issuesOf(issues, undefined, …)` 按 `pageResultId === undefined`
       过滤恒为 0，`check('未变化页 /settings 无视觉缺陷', 0 === 0)` 会把「缺页」记成「通过」；现要求
       `Boolean(settingsPage)` 为真才判通过。
       **阶段 A 的轮次分布（不与上文 6 次调用口径并列）**：5 次调用共 13 轮（3+3+1+3+3）、3 轮失败
       （2×R1、1×R2），分布第 1/2/4 次调用；该组来自阶段 A 复跑，与「6 次调用」不同源、不同粒度。
   (b) **visual 断言一轮未达标（类别未定性）— 1 次调用**：调用 1 的 R2，「仅调高 `minClusterPixels` 仍上报
       （由占比条件触发）」失败，`detail = {issues:0, maxClusterPixels:0, minClusterPixels:1000000}` 且 `ratio` 键缺失
       （`undefined` 被 JSON 丢弃），说明该轮内层巡检未取到可比对的页面或 `visualDiff`；该轮 suite 耗时
       68.1s（前后 73.3s / 71.3s，非超时），同轮探活首跳 `ECONNRESET`、重试后 200。
       **不能据此认定 R9 假阴性**：页面数、`visual_diff.status`、`baseline_created` 当时未保留，
       无法排除「内层巡检该轮未产出页面」。该类断言现已补埋点（`pageCount` / `pageFound` /
       `visualDiffStatus` / `baselineCreated` / `diffPixels` / `inspectionError`，无错误时显式写 `null`），
       再复现即可定性；**在此之前不得写成「R9 漏报」或「R9 稳定」**。
   两类均在同实例下一轮恢复 40/40；dev-04 第 5 次调用三轮均 40/40。**审查方独立实例**：3 轮聚合
   出现 R1 visual 38/40（间歇 1/6），两次单跑 40/40，属间歇、未稳定复现，根因未定位；阶段 B 若复现，
   须保留该轮后端日志与巡检 JSON 再定性。
   **单路由缺页改造后的复跑频次（执行者未自报会话，隔离实例 `18101/18103`，证据 `reports/tests/req-1-t8-follow/`）**：后端 `127.0.0.1:18101`、靶站 `127.0.0.1:18103`、
   新建 `DATA_DIR`/`STORAGE_DIR`、`AI_ENABLED=true`+`AI_PROVIDER=mock`，跑前预热一轮；按 6 次调用统计
   `smoke-visual.mjs` = **4×40/40 + 1×38/40 + 1×39/40**，即 **2/6 次调用出现 visual 断言失败**：
   38/40 那次同轮出现 `恢复默认阈值后重新上报 1 条 -> 0` 与
   `人工覆盖基线后再次巡检 0 条视觉缺陷 -> {"status":"compared","diffPixels":92745}`；39/40 那次仅
   `恢复默认阈值后重新上报 1 条 -> 0`。同期**未再出现** `Cannot read properties of undefined`，
   无效轮 0 次、`exit 3` 0 次。结论：崩溃通道已关闭，**visual 抖动未消失**，仍按「未达成（间歇）」登记，
   根因未定性，不得写作「R9 稳定」或「抖动已修」。证据 `reports/tests/req-1-t8-follow/`（`vis-run{1,2,3}.log`、
   `aggregate-1r*.log`）。
   另：`smoke-click` 的 `route_unmatched` 两条（34/36、29/36）、`smoke-api-structure` 四条同挂（28/32）
   为引用记录，本轮未重现。
   **引用解耦**：`docs/progress.md` §3 第 691/707 行为 dev-05 19:34 单次聚合的实例内观测，非项目级结论，不得引作 T8 第 6 项通过依据。
   **`aiEnv` 首跳失败→重试成功**：`4ba468d` 组 **4/4 轮**（隔离实例 `18121/18123`，`backend.log` reset 计数 0）；`8d53025` **独立复跑组 1/4 首跳即 200、3/4 首跳失败后重试成功**（隔离实例 `18131/18133`，`ECONNRESET`/`ECONNABORTED`）。两组均取到 `enabled:true`/`provider:mock` 真值。失败在客户端/轮次边界，**机制未定位，不作 R9 结论**。证据 `reports/tests/req-1-t8-4ba468d/DELTA-4ba468d.md` 与同名 JSON、`reports/tests/req-1-t8-8d53025/review-8d53025-visual.json`、`review-8d53025-r1.json`。

### A7.4 全量脚本终跑

| 套件 | 断言数 | R1 | R2 | R3 |
|---|---|---|---|---|
| 视觉基线 R9 `smoke-visual.mjs` | 40 | 40/40 | 40/40 | 40/40 |
| 接口结构 R11 `smoke-api-structure.mjs` | 32 | 32/32 | 32/32 | 32/32 |
| 点击无响应 R10 `smoke-click.mjs` | 36 | 36/36 | 36/36 | 36/36 |
| 表单提交 R12 `smoke-submit.mjs` | 49 | 49/49 | 49/49 | 49/49 |
| 合计 | 157 | 157/157 | 157/157 | 157/157 |

- 命令：`SMOKE_BASE=http://127.0.0.1:18071 MOCK_BASE=http://127.0.0.1:18073 node scripts/smoke-req1.mjs --rounds 3 --out reports/tests/req-1-t8-final/smoke-req1.json`（隔离后端 + 隔离靶站，端口由环境注入）。**AI 口径**：该次 JSON 未记录 `ai.enabled`，无法据其判定；运行方读当时 `/api/health` 为 `ai.enabled=false`。脚本现已每轮采集 `ai.enabled`/`ai.provider`（与探活同款重试，避免长跑中的 stale socket 把自证写成 `null`），重跑即可自证（前提：带 `attemptLog` 且允许重试；首跳失败仍会发生，见 A7.3 第 6 条）；另有一组门禁跑以 `AI_ENABLED=true` + `AI_PROVIDER=mock` 执行，两段环境不同，**不得互相替代或混用**。
- 结果（**仅下表这组实例数字，非项目级结论**）：该实例 3 轮签名逐轮相同（`visual:40/40:0:0:0|api:32/32:0:10:1|click:36/36:0:6:3|submit:49/49:0:9:0`）；JSON 记 `signatureIdentical=true`、`usableRounds=[1,2,3]`、`blockedRounds=[]`；证据 `reports/tests/req-1-t8-final/smoke-req1.json`（含每轮 `/api/health` 探活与失败断言的断言名+实际值）。
- **同段反证（与上表并列，不得省略）**：审查方在 `0f21d32` 独立实例执行同一 `--rounds 3` 得 `signatureIdentical=false`（R1 visual 38/40，间歇），故 T8 第 6 项按「未达成（套件级间歇）」登记；详见 A7.3 第 6 条。本节与 A7.2 互相引用，只看一处也不得读成“全绿”。
- **出处与复现边界（引用时必须照抄）**：上表由 **dev-05 于 19:34 单次聚合**提供（当时脚本版本早于 `a4b0493`，无 `attemptLog`）；审查方在 `0f21d32` 独立实例的复跑结果为 3 轮聚合出现 R1 visual 38/40（`signatureIdentical=false`），另两次单跑 40/40，属间歇（见 A7.3 第 6 条）。dev-04 阶段 A 复跑按套件各 3 轮，同样出现 visual 间歇失败。**下游不得写成“审查方 3 轮全绿”或“本轮全绿”**，上表**不得引用为 T8 第 6 项通过依据**。
- 探活记录（如实）：R1 首次即 200（25ms）；**R2/R3 首次探活失败、1.5s 后重试成功（200，3ms/2ms）**，`attempts=1/2/2`，靶站三次均首跳 200。R2/R3 的签名因此依赖探活重试；首跳错误码在原 JSON 中未保留（旧 `probe()` 成功即返回、丢弃首跳信息），脚本已改为返回 `attemptLog` 全量，重跑会记录首跳错误码与耗时。
- 环境准备：终跑前后端以新数据目录重启（`DATA_DIR` 指向隔离目录），未观察到进程退出或端口占用；靶站以同实例重载 `seed/mock-site/server.mjs` 以服务新增 `/p5` 页。

### A7.5 阶段 B 终验（2026-11-24，dev-04）

端点 `ea45fab`（开工快照）。隔离环境：后端 `18071` + 靶站 `18073` + 仓外 `DATA_DIR`/`STORAGE_DIR`（`…\test-data/req1-t8-stageB`），
`AI_ENABLED=true` + `AI_PROVIDER=mock`（mock 提供方，无外发），`CONFIG_SECRET` 复用仓根 `.env`；开工前 `sqlite3 .backup` 在线备库（282,624 B）。
**未使用 18001**（该实例 AI 为 deepseek），未启停 18000/18003。

| 套件 | 断言 | R1 | R2 | R3 | 口径 |
| --- | --- | --- | --- | --- | --- |
| `smoke-stage1`（需 `SMOKE_DB_FILE` 指向隔离库） | 22 | 22/22 | 22/22 | 22/22 | 三轮一致 |
| `smoke-stage2` | 26 | 26/26 | 26/26 | 26/26 | 同上 |
| `smoke-stage3` | 24 | 24/24 | 24/24 | 24/24 | 7 类缺陷仍 7/7 |
| `smoke-stage4`（mock AI） | 15 | 15/15 | 15/15 | 15/15 | 同上 |
| `smoke-stage5` | 21 | 21/21 | 21/21 | 21/21 | 同上 |
| 视觉 R9（`smoke-req1 --suites visual`） | 40 | 40/40 | 40/40 | 40/40 | **有效轮 3/3，三 轮签名一致** |
| 接口 R11（`--suites api`） | 32 | 32/32 | 32/32 | 32/32 | 与 click 同批，**有效轮 3/3** |
| 点击 R10（`--suites click`） | 36 | 36/36 | 36/36 | 36/36 | 同上 |
| 表单 R12（`--suites submit`） | 49 | 49/49 | 49/49 | 49/49 | 3 轮由 `--rounds 2` + `--rounds 1` 两段合计 |
| `stability-3x` | 12 | 12/12 | 12/12 | 12/12 | 每次 86~87s，三轮签名一致 |

- 四套件每轮合计 **157/157**；`invalidRounds=0`、`blockedRounds=0`、`exit 3`=0。
- **门槛实测（M3）**：`submit --rounds 2` 原样输出 `签名一致：不适用（有效轮 <3，未达签名可比轮数门槛）` 与
  `签名判定：有效轮 2（<3），签名未取到` —— 有效轮 <3 时不再出现裸的「是/否」。
- **1s 整轮失败（`status=failed` + 0 页）未复现**：本阶段 `smoke-visual` 6 轮全 40/40，后端日志 `status:"failed"`=0、`status:"partial"`=0（巡检 33 次均 success）。
  无现场样本，**不作任何定性**；取证通道（后端日志 + `GET /api/inspections/<id>` 全量 JSON + `invalidRounds[]` 与 `roundN.log`）已就绪，复现即落盘。
- **R3 基线覆盖取证（产品层已排除覆盖失效）**：受控复现中 `POST /api/projects/:id/baselines` 返回 200、`source=manual`、
  `visual_baselines.updated_at` 由 `02:02:25.853Z` 变为 `02:02:44.760Z`、覆盖后首轮 `status=compared` **`diffPixels=0`**；
  即“覆盖未生效”未被证实。脚本中出现的 `diffPixels=92745` 更可能为脚本时序（覆盖所用 `pageResultId` 与随后巡检所处变体/轮次错位），
  **类别未定性**，不得写成产品缺陷或“已修复”。
- **七视图前端回归**：隔离前端 `18100`（`UI_API_TARGET=18071`，未用 ui-01 的 18000），`overview/projects/inspections/inspection-detail/issues/report/report-list` × 1440/768/390
  = **21 张截图，`consoleErrors` 全部为空（21/21）**，`bodyScrollWidth` 无超宽（0/21）。只补「三视口 + console 零错」缺口，视觉验收仍引用 #6/#11。
- 证据：`reports/tests/req-1-t8-final/stageB-visual-3r.json`、`stageB-api-click-3r.json`、`stageB-submit-r12.json`、`stageB-submit-r3.json`、
  `stageB-ui-7views/`（21 PNG）、`STAGE-B-dev04.md`（全过程记录）。
- 未执行/未验证：1s 失败无现场样本；R3 脚本时序未定位；真实系统未纳入（沿用 A7.3 第 4 条）；前端只验默认态（场景态引用 #6）。
- **无效轮通道覆盖范围**：`[env-blocked]` + `exit 3` 已覆盖 **`smoke-visual`、`smoke-click`、`smoke-api-structure`** 三类（后两者于 `32c329a` 补齐），聚合脚本按 `invalidRounds` 分流、不计入有效轮分母；**`smoke-submit`、`smoke-stage1~5`、`stability-3x` 遇同类 0 页/环境塌仍计真失败**（未接入该通道），不得按无效轮豁免。
- **证据降级（submit 第 3 轮）**：`smoke-submit --rounds 1` 第 3 轮的 JSON 按仓根解析落入被检 worktree，随 worktree 删除而丢失；仅保留原样输出 `reports/tests/req-1-t8-final/review/stageB-submit-1r.runlog.txt`（1,193 B / 10:59，含“有效轮 <3 门槛”注解）→ **该轮无可复用 JSON，不宣称 JSON 级可校验**。

---

### A7.6 AI 证据分档（答辩与交付材料统一口径）

各档不得混写，引用时档位与限定必须同句出现：

| 档 | 依据 | 可宣称 | 不可宣称 |
| --- | --- | --- | --- |
| ① 真模型（有产出） | 靶站 demo 实测 9/9（2026-11-11）；共享库现存 `diagnoses.model='deepseek-flash'` 7 条、`latency_ms≈2141` | 真实模型可用、根因/建议具体（**靶站数据**） | 不得移作真实业务系统的产出 |
| ② 真模型（无产出） | req#4 真实系统对照轮 12 次调用全 401 | 已尝试真实调用、密钥失效未产出 | 任何质量/提效结论 |
| ③ mock 合成 | req#1 T3~T8 与阶段 B 运行期诊断（阶段 B：`diagnoses=87`，`model` 分组仅 `mock`） | AI 链路接通、诊断字段完整（**合成输出**） | AI 诊断质量、AI 提效、AI 根因可用 |
| ④ AI 关闭 | 部分 smoke 套件 `AI_ENABLED=false` 跑纯规则断言 | 规则命中不依赖 AI | 不得算作 AI 能力验证 |

引用固定写法：「mock AI 合成输出 7 条/轮（非真模型）」，**不得只写“AI 7/7”**；`AI_ENABLED` 一律单值，禁止“`AI_ENABLED=false` 或 `AI_PROVIDER=mock`”式二选一表述。

## B. MVP 总验收（12 项）

| # | 验收项 | 判定方式 | 结果 |
|---|---|---|---|
| 1 | 技术栈与目录结构符合计划 | 结构核对 | ✅ |
| 2 | 项目 CRUD 可用 | 手工 + 冒烟 | ✅ |
| 3 | 发起巡检 + 进度可视 | 手工 + UI E2E | ✅ |
| 4 | ≥5 页自动巡检成功 | mock-site | ✅ 8 页 7 成功 |
| 5 | ≥5 类异常正确识别且误报可控 | 期望清单比对 | ✅ 7 类全中，正常页 0 误报 |
| 6 | 异常证据（截图/bbox/console/network）可查 | 手工 | ✅ |
| 7 | high/medium 异常有 AI 根因与建议 | 手工 | ✅ 真实模型 deepseek-flash 9/9 |
| 8 | AI 不可用时巡检仍可用 | 坏 key 实测 | ✅ 10/10 |
| 9 | 报告可展示与导出 | 手工 + 文件 | ✅ |
| 10 | 单页失败不致任务失败 | 故障注入 | ✅ `/slow` → partial |
| 11 | 域名白名单生效 | 实测被拒 | ✅ 创建期 403 + 运行期复检 |
| 12 | 无明文密码、无敏感信息外泄 | 查库 + 查响应 + 单测 | ✅ AES-GCM 密文 + 脱敏 15 例单测 |

> 第 7 项待 `DEEPSEEK_API_KEY` 到位后执行 `node scripts/smoke-stage4-real.mjs` 补验。

---

## C. 约束合规检查

| 约束 | 是否遵守 | 备注 |
|---|---|---|
| 不新增被巡检系统后端功能 | ✅ | 仅通过浏览器访问；靶站是独立演示系统 |
| 不要求被巡检系统改源码 | ✅ | 零侵入，登录靠页面选择器配置 |
| 不开发自动修复代码 | ✅ | 只输出建议文本 |
| 不开发复杂权限系统 | ✅ | 无用户体系（单机平台） |
| 不开发多浏览器兼容 | ✅ | 仅 Edge / Chromium |
| 不开发定时调度 | ✅ | 仅手动触发 |
| 不开发独立 SDK | ✅ | 无采集 SDK |
| 不开发 RAG 知识库 | ✅ | Prompt 直接注入证据 |
| 不引入不必要中间件 | ✅ | 无 Redis / MQ / Docker；SQLite + 本地文件 |
| 默认只读巡检 | ✅ | 仅导航与登录表单填充，不点击危险操作 |
