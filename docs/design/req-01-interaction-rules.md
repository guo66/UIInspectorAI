# 交互巡检与表单提交设计（R10 / R12）

状态：已确认，待开发实施
适用需求：req#1；总体方案见 [req-01-inspection-enhancement.md](req-01-inspection-enhancement.md)
编写：架构师；最后更新：2026-11-23

## 1 目标与边界

1. 按项目配置的交互步骤在指定页面执行低风险点击，四类信号（DOM 变化、网络请求、路由变化、可见反馈）在超时内全无则判“点击无响应”。
2. 表单提交最小版只判能否提交：是否发出请求、响应是否成功、是否有成功反馈或明确错误提示；不校验业务数据正确性。
3. 交互步骤为项目级配置（不引入脚本语言、不提供用例管理界面），单页最多 5 步，默认不启用任何写操作。

## 2 步骤模型

见总体设计 §5。补充约定：

1. `routePath` 必须与项目 `routes[].path` 完全一致，步骤只在该页面执行；页面未配置步骤时不产生交互。
2. `type='click'` 用于低风险操作（查询、切换、展开、打开弹层等）；`type='submit'` 用于表单提交，仅在 `interactionConfig.submitEnabled=true` 时执行。
3. `expect` 用于声明期望信号，默认 `any`（任一信号即视为有响应）。`expect='network'` 表示只有发出请求才算响应，用于“点击必须触发接口”的场景；该字段不改变四信号的采集，只改变判定。
4. 步骤按配置顺序执行；前一步骤导致路由变化后，本页剩余步骤全部跳过并记录 `previous_step_navigated`。

## 3 安全门（guard）

实现位置：`apps/server/src/modules/interaction/guard.ts`，写入校验（Zod superRefine）与运行期校验各自独立执行：

| 检查 | 写入期 | 运行期 | 拒绝原因 |
| --- | --- | --- | --- |
| 危险动作选择器/元素文本 | 400，字段级错误 | 拒绝执行 | `dangerous_selector` |
| 单页步骤 >5 / 全项目 >25 | 400 | 取前 5 步，其余记 `step_limit` | `step_limit` |
| submit 步骤但项目未启用提交 | 400 | 拒绝 | `submit_disabled` |
| 全局 `INTERACTION_ENABLED=false` | — | 全部跳过 | `globally_disabled` |
| 目标元素不存在/不可见 | — | 跳过 | `element_not_found` / `not_visible` |
| 元素禁用（`disabled`/`aria-disabled=true`） | — | 跳过 | `disabled` |
| 元素中心被非自身浮层覆盖 | — | 跳过 | `covered_by_overlay` |
| 页面与步骤 `routePath` 不匹配 | — | 跳过 | `route_mismatch` |
| 点击动作超时（元素不可交互） | — | 跳过 | `click_failed` |

危险动作正则覆盖：删除、移除、清空、作废、支付、付款、结算、退款、审批、通过、驳回、拒绝、退出、注销、登出、logout、sign-out、delete、remove、pay、payment、checkout、refund、approve、reject、revoke。匹配对象：选择器字符串 + 运行时元素 `innerText`（≤120 字符）+ `aria-label` + `title` + `value`。保守拒绝优先于覆盖，误拒可通过改写选择器或使用中性元素解决。

执行前检查顺序：路由匹配 → 全局开关 → 提交开关（submit）→ 步骤上限 → 选择器危险检查 → 元素存在/可见/启用/未被覆盖 → 点击。

## 4 信号采集

实现位置：`apps/server/src/modules/interaction/executor.ts`。点击前在页面内注入观察器（字符串脚本，遵循现有 `page.evaluate` 必须用字符串的约束），点击后按 100ms 轮询直到超时或命中期望信号。

| 信号 | 判定来源 | 过滤规则 |
| --- | --- | --- |
| DOM 变化 `domChanged` | `MutationObserver`，监听 `childList`/`characterData`/`attributes` | 忽略点击元素自身及其 3 层内祖先的 `class`/`style`/`aria-pressed` 变化（点击波纹、激活态）；忽略不可见元素（无盒子且无文本变化） |
| 网络请求 `networkSent` | 采集器请求计数（`resourceType` 为 `xhr`/`fetch`/`document`），点击前后差值 >0 | 静态资源不计；点击前已发出、点击后完成的请求不计 |
| 路由变化 `routeChanged` | `location.href` 变化；页面内包装 `history.pushState`/`replaceState` 与 `hashchange`/`popstate` 计数 | 仅同页会话内的 URL/历史变化 |
| 可见反馈 `visibleFeedback` | ① `aria-live`/`role=status`/`role=alert` 区域内的文本变化（`aria-live="off"` 的区域一律不计入，含同时带 `role` 的情形；`textContent` 等文本节点按父元素判可见性，不要求靠近点击元素）；② `nearTarget` 范围内的可见文本/元素变化；③ 新增可见节点（盒子非零）。**不把页面任意位置的可见文本变化计入**，避免无关文本变动造成假 `responded` | 与 DOM 变化共用观察器，额外要求可见性；不判断文案语义 |

包装的 `history` 方法在步骤结束（`stop()`）时按逆序还原，且仅当当前 `history[name]` 仍是本步写入的包装时才替换，同页多步不会累积包装层；还原逻辑位于 `apps/server/src/modules/interaction/executor.ts`，由 `smoke-click` 的 `#btn-route` + `expect=dom` 用例覆盖。


判定矩阵：

| 条件 | `outcome` | 缺陷 |
| --- | --- | --- |
| 任一信号命中（`expect='any'`）或指定信号命中 | `responded` | 无 |
| 超时内四类信号全无 | `no-response` | R10，high |
| 步骤被安全门拒绝/跳过 | `skipped`/`refused` | 无（记录原因） |
| 点击后路由变化 | `responded`（`routeChanged=true`），并停止本页后续步骤 | 无 |

**路由变化优先于 `expect` 类型**：只要 `routeChanged` 为真即判 `responded`（不论 `expect` 为 `dom`/`visible`/`network`/`any`），因为跳转本身就是最明确的响应；随后停止本页后续步骤。`expect` 只用于在未跳转时选择信号。

R10 输出：`type='click-no-response'`，`severity='high'`，`title` 为“点击无响应：{label 或 selector}”，`selector` 为步骤选择器，`bbox` 取点击元素 bbox（点击前采集），`evidence` 含步骤、信号快照、超时、页面 URL、元素文本（≤120 字符）。单页最多 3 条。

## 5 表单提交判定

实现位置：`apps/server/src/modules/interaction/submit.ts`（采集）与 `rules/formSubmit.ts`（判定）。提交窗口默认 5000ms（步长 50ms 读取采集器记录）。

采集事实：

- `requestSent`：点击后是否出现新的 `xhr`/`fetch` 请求；
- `requestStartedAt` / `responseAt` / `status`：匹配最近一次提交请求（同源、方法 POST/PUT/PATCH/DELETE 优先，其次 GET）；
- `visibleFeedback`：同 §4 可见反馈；
- `explicitError`：可见反馈文本包含错误提示关键词（错误、失败、异常、请重试、error、failed、invalid、必填、不能为空），仅用于区分“明确错误提示”，不做业务校验。

判定矩阵：

| # | 事实 | `outcome` | 缺陷 |
| --- | --- | --- | --- |
| S1 | 超时内无新请求 | `no-request` | R12 high，“提交未发出请求” |
| S2 | 请求已发出、超时内无响应 | `no-response` | R12 high，“提交请求无响应” |
| S3 | 响应 2xx、无任何可见反馈 | `no-feedback` | R12 high，“提交后无成功反馈” |
| S4 | 响应非 2xx、有明确错误提示 | `error-shown` | 无（属可接受的校验失败反馈） |
| S5 | 响应非 2xx、无任何反馈 | `error-no-feedback` | R12 high，“提交失败且无提示” |
| S6 | 响应 2xx、有可见反馈（不含错误提示） | `ok` | 无 |
| S7 | 请求失败（连接错误/被中断） | `request-failed` | R12 medium，“提交请求失败”（与 R8 各记职责，不互相抑制） |

R12 输出：`type='form-submit'`，`severity` 按上表，`selector` 为提交按钮，`bbox` 为按钮 bbox，`evidence` 含 `outcome`、请求 URL/方法/状态、耗时、反馈类型、`submitEnabled`、页面 URL。单页最多 2 条（避免多个表单重复上报）。

未启用提交的项目：不执行 submit 步骤，`interaction_log` 记录 `submit_disabled`；不产生任何写操作，也不产生缺陷。

## 6 结果结构与持久化

`page_results.interaction_log` 存 JSON 数组（单页 ≤5 步 + 提交结果）：

```json
[
  {
    "stepIndex": 0,
    "type": "click",
    "label": "保存草稿",
    "selector": "#btn-save",
    "routePath": "/no-response",
    "outcome": "no-response",
    "signals": { "domChanged": false, "networkSent": false, "routeChanged": false, "visibleFeedback": false },
    "durationMs": 3012,
    "bbox": { "x": 24, "y": 220, "width": 96, "height": 32 }
  },
  {
    "stepIndex": 1,
    "type": "submit",
    "selector": "#submit-dead",
    "outcome": "skipped",
    "reason": "submit_disabled"
  }
]
```

日志上限：单条步骤记录 ≤1KB；证据里只放上述字段与 ≤512 字符文本样本。`Runner` 在创建 `page_results` 时写入该字段（交互在页面结果落库前完成，字段值直接带入）。

## 7 靶站与验收

靶站新增页面（`seed/mock-site/server.mjs`，加入受保护页面集合）：

| 路径 | 元素 | 行为 | 覆盖 |
| --- | --- | --- | --- |
| `/no-response` | `#btn-save` 保存 | 更新文本并显示成功提示 | 正常对照 |
| | `#btn-disabled` 提交审核 | `disabled` | 禁用态不误报 |
| | `#btn-dead` 立即处理 | 无任何监听器 | R10 命中 |
| | `#btn-network` 刷新统计 | fetch `/api/orders` 后更新文本 | 网络信号 |
| | `#btn-route` 前往设置 | 跳转 `/settings` | 路由信号 + 停止后续步骤 |
| `/submit-ok` | `#submit-normal` | 提交后显示“保存成功” | R12 零误报 |
| `/submit-broken` | `#submit-dead` | `preventDefault` 后无任何动作 | S1 |
| | `#submit-hang` | fetch `/api/submit-hang` 不返回 | S2 |
| | `#submit-silent` | fetch `/api/submit-ok` 返回 200 后无 UI 变化 | S3 |
| | `#submit-error` | fetch `/api/submit-invalid` 400 并显示错误文案 | S4 零误报 |

接口：`/api/submit-ok` 返回 200 JSON；`/api/submit-hang` 不结束响应；`/api/submit-invalid` 返回 400 与错误信息。

演示项目配置示例（通过 API 写入，不写死靶站地址）：

```json
{
  "submitEnabled": true,
  "steps": [
    { "type": "click", "selector": "#btn-dead", "label": "立即处理", "routePath": "/no-response" },
    { "type": "click", "selector": "#btn-save", "label": "保存", "routePath": "/no-response" },
    { "type": "click", "selector": "#btn-disabled", "label": "提交审核", "routePath": "/no-response" },
    { "type": "submit", "selector": "#submit-dead", "label": "提交", "routePath": "/submit-broken" },
    { "type": "submit", "selector": "#submit-hang", "label": "提交", "routePath": "/submit-broken" },
    { "type": "submit", "selector": "#submit-silent", "label": "提交", "routePath": "/submit-broken" }
  ]
}
```

注意：单页上限 5 步，`/submit-broken` 至少 3 个提交步骤，与其它步骤不冲突；验收脚本分别构造三个提交页面配置或分轮调整配置。

验收脚本 `scripts/smoke-click.mjs` 与 `scripts/smoke-submit.mjs` 断言：

0. 运行环境：后端地址由 `SMOKE_BASE` 注入（本轮 `http://127.0.0.1:18001`），靶站地址由 `MOCK_BASE` 注入（本轮 `http://127.0.0.1:18003`）；靶站服务以 `MOCK_PORT` 启动（默认 18003），启动前检测端口占用，占用即报错退出；脚本不得写死端口。
1. `/no-response` 连续 3 轮稳定命中 1 条 `click-no-response`（`#btn-dead`），`#btn-save`、`#btn-disabled` 无缺陷；
2. 含删除/支付/退出字样的选择器在配置阶段返回 400；运行期构造的拒绝场景在 `interaction_log` 中有 `dangerous_selector` 记录；
3. 第 6 个步骤配置返回 400；
4. `/submit-broken` 三种缺陷各命中 1 条 `form-submit`，`outcome` 分别为 `no-request`/`no-response`/`no-feedback`；
5. `/submit-ok` 与 `#submit-error` 零缺陷，`outcome` 为 `ok`/`error-shown`；
6. 未启用提交的项目：`interaction_log` 出现 `submit_disabled`，网络日志无提交请求；
7. 关闭 `INTERACTION_ENABLED` 时所有步骤记录 `globally_disabled` 且零缺陷。
8. 提交判定三项修（M1/M2/M3，口径见 §9-8-10〜§9-8-12）的交付与验收门（架构师 2026-11-23 补充裁定，载体为 `#7` 验收第 8 条）：
   - 三项在**同一笔提交**内完成，不拆分独立提交；
   - 交付提交须**包含且不少于**以下路径：`apps/server/src/modules/interaction/submit.ts`、`apps/server/src/modules/rules/formSubmit.ts`、`apps/server/test/rules-submit.test.ts`、`packages/shared/src/enhancement.ts`、`scripts/smoke-submit.mjs`、`seed/mock-site/server.mjs`、`scripts/TEST_INDEX.md`。多出的路径（T8 聚合脚本与阶段 A 文档）不构成不通过，但须逐条说明归属，不得夹带他人未审改动；
   - `scripts/TEST_INDEX.md` 须登记 `/p5`、`/submit-get-abort`、`/submit-write-nav` 三条探针（或在条目内写明各自依赖的靶页），并给出运行命令、环境变量（含 `AI_ENABLED`、`AI_PROVIDER`）、端口与前置条件；只写探针名视为未登记；
   - **`explicitError` 面判据**（`/p5` 第二断言）：写入文案须命中 `EXPLICIT_ERROR_PATTERN`；先证明该文案已写入 `aria-live="off"` 区的 DOM（读该元素 `textContent` 或靶站回执端点），再判四元组 `no-feedback` + `feedback.kind=none` + 无 `explicitError` 字段 + 1 条 high——“排除”与“没写”只能靠 DOM 证据区分；两次点击须在步骤 id 或目标按钮上可区分，两条 outcome 各自可归属。走实跑，仅在实测两条路径都不可行时才允许记「本轮未验证」，且交付文档不得写成已覆盖；
   - **实现范围硬约束**：只允许修改采集脚本中 `aria-live="off"` 的判定条件；反馈区选择器 `[role="status"],[role="alert"],[aria-live]` 不得收窄——收窄会让仅带 `role` 而无 `aria-live` 的元素整体退出反馈区，而现有对照页（`/submit-ok` 的 status/err 元素均带 `aria-live="polite"`）拦不住这类走形。确需改动须先在本话题说明并补「仅 `role=status/alert`、无 `aria-live` 属性仍计入反馈」用例；
   - 判定在**干净检出**执行（`git worktree add --detach <交付提交>`），交付节点给出可达提交 ID（`git merge-base --is-ancestor <sha> HEAD` 成立）与 `git show --stat <sha>`；
   - **重试证据**：脚本内置重试且首轮失败（如巡检 `failed` 且 0 页面）时，交付节点与 `docs/acceptance.md` 须写明首轮现象、重试次数、是否稳定重现；3 轮中任一轮依赖重试，稳定性结论标注“含重试”，不得以最终汇总行替代稳定性证据；干净检出可稳定复现首轮失败时按缺陷记录并列入已知限制。
   - **证据粒度**：聚合脚本必须保留每条失败断言的实际值/期望值（保留子脚本原始 `->` 后缀，或输出 `failures:[{name, detail}]`）；只留断言名的运行记录按**证据缺失**处理，不得据此推断原因（竞态、步骤跳过、环境）或据此改动靶页与判定行为——先补证据，再定因。
   - **故障分类与健康探活**：聚合每轮开跑前对后端 `/api/health` 探活并把结果写入运行 JSON；轮次结果分「环境阻断」（探活失败，或套件在极短时间内 `exit 1`／整体未跑）与「断言失败」两类。环境阻断轮不计入“3 轮签名一致”的分母，须整轮重跑并保留阻断记录，结论写“未达成（环境阻断）”而非“偶发失败”；`runRound` 的“failed 且 0 页面”重试仍有效，但不覆盖“页面有、断言大面积失败”——后端健康时后者按真失败记录，不重试、不标“含重试”。

单测：guard 矩阵（危险选择器中英文、步骤上限、submit 开关、路由不匹配）、信号组合判定矩阵、提交判定矩阵 S1~S7、日志字段完整性。页面级信号采集以冒烟脚本验证（需要真实浏览器），不纳入纯单测。

## 8 失败路径

| 情况 | 处理 |
| --- | --- |
| 注入观察器脚本失败 | 该步骤 `skipped`，原因 `probe_error`；不点击（避免盲点操作） |
| 点击后页面崩溃/上下文关闭 | 记录 `page_closed`，停止本页后续步骤；页面结果按既有失败处理 |
| 步骤超时配置缺失/非法 | 写入阶段 400；历史数据按默认 3000ms |
| 多个提交步骤命中同一接口 | 各自记录 outcome，R12 单页最多 2 条 |
| 交互导致页面进入登录态 | 后续步骤按页面状态自然失败并记录，不重试登录 |

## 9 已知限制

1. 只支持 `click` 与 `submit` 两类步骤，不支持输入、拖拽、上传、键盘组合。
2. 信号为启发式：页面用极弱视觉变化（仅 hover 样式）响应点击时可能误判；可在该页移除步骤或改用 `expect` 指定信号。
3. 提交成功反馈只要求任意可见反馈，不校验文案；`explicitError` 关键词匹配可能把“无错误”之类文案判为错误提示（通过可见反馈与状态码交叉判断降低影响）。
4. 不做请求重放、不做提交后数据核对，不适用于生产数据写入场景；仅允许在靶站或授权测试环境启用。
5. `route_mismatch` 判定在运行期不可达：步骤在进入执行器前已按 `routePath` 过滤，只有配置期校验会产出该状态；保留为防御性分支，不作为运行期验收项。
6. `submit_disabled` 运行期分支不可达：写入期校验（`packages/shared/src/enhancement.ts` 中 `submitEnabled=false` 时拒绝 `submit` 步骤，返回 400 `interactionConfig.steps.N.type`）使“有 submit 步骤但未启用”的配置无法通过公开 API 构造，且 `PUT` 只传 `submitEnabled=false` 会按 Schema 默认值清空 `steps`。因此该分支仅由 guard 单测覆盖；T6 验收以“写入期 400 + 无 submit 配置项目运行期零交互日志/零提交请求/零缺陷”为等价判据（2026-11-23 架构师裁定，不涉代码改动；若要允许关闭开关后保留存量步骤，需另立需求修改配置语义与 P1 路由一致性口径）。

7. **整页表单提交（无 xhr 导航）不在 S1–S7 判定范围内**：`document` 类型请求 / main-frame 导航发生时不判 `no-request`，也不判 `request-failed`，而是把该步记为 `outcome=unobservable`（reason=`navigation_after_submit`），**不产生 R12 缺陷**；submit 事实里必须记 `navigation=true`。原因：整页提交的响应状态与页面反馈在导航后不可观测，判 `no-request` 属假阳性（2026-11-23 T6 审查 P1 裁定，本轮修，不归 T8）。**导航与写方法响应同时存在时的优先级见 §9-8-12**：已观测到写方法响应即以响应定性，只有无写响应时才记 `unobservable`；`b5bc7be` 按“导航优先”处理，属**已知漏报**（`xhr 500 + 导航` 被静默吞），修法归 T8。
8. **R12 归类的两条零误报要求**（同轮修）：① `S7 request-failed` 只认**与提交步骤对应的请求**（点击后同源、同表单 action 或与提交步骤在同一窗口内由点击触发的 xhr/fetch），窗口内无关的失败请求不得抢占 S7；② `S3/S5` 的可见反馈必须基于**变化**（提交前后文本/节点差异），页面静态存在 `role=status`/`aria-live` 文案（如"上次保存成功"）不得判为成功反馈。

9. **上条 ① 的选择顺序**：窗口内先取同源 xhr/fetch 且方法为写（POST/PUT/PATCH/DELETE）的**首个**请求作为提交请求；只有窗口内不存在写方法成功响应时，才降级取失败响应判 `request-failed`。据此「成功写请求 + 同窗口无关失败请求」判 `ok`，不产生缺陷。

10. **`aria-live="off"` 区域不算反馈区（无条件）**：`aria-live="off"` 表示显式关闭播报，其文本变化不计入 `visibleFeedback`、`feedback.kind` 与 `explicitError`；**即使同一元素同时带 `role="alert"`/`role="status"` 也不计入**（显式属性优先于隐式角色）。判定粒度只作用于声明该属性的元素本身，子元素各自按自身属性判断。**实现偏差（本轮必修，M3）**：已验收的 `b5bc7be` 仍给 `role=alert/status` 开了例外（`submit.ts` 采集脚本），使 `role=status` + `aria-live="off"` 的页面把静态/新写入文案判为成功反馈（审查探针 `/p5` → `ok`，按本条应为 `no-feedback`）。修法：去掉该例外（无条件跳过 `off`），补 `/p5` 运行期用例（判 `no-feedback`）；载体为 `#7`（T8）验收第 8 条，由提交判定实现人完成，审查方在干净检出复验。**点击路径范围**：`executor.ts` 的 `isLiveRegion` 目前只判“存在 `aria-live` 属性”，同样未排除 `off`，与本条不一致；该项不并入本轮 M3（T5 已验收、需独立回归与 `smoke-click` 断言），列为下一轮候选修正（2026-11-23 项目负责人 871 裁定：设计不改，实现对齐）。**实现归属（架构师 2026-11-23 裁定）**：本条 M3 与 §9-8-11、§9-8-12（M1/M2）同属 `#7`（T8）验收第 8 项的**同一验收单元**，由该任务领取人在同一笔提交内完成，不拆分为独立提交——采集脚本与提交请求选择同在 `submit.ts`，第二人在该文件落笔会把他人未提交、未审查的改动带入自己的提交。落法：删去 `role !== 'alert' && role !== 'status'` 例外（无条件跳过 `off`），靶站增 `/p5`（`role=status` + `aria-live="off"`，点击写入成功文案），运行期断言判 `no-feedback` 且 `feedback.kind=none`、1 条 high，对照页 `/submit-ok` 仍判 `ok`；回归基线 169 单测、`smoke-submit` ≥40、`smoke-click` 36/36 不回退。

11. **提交请求候选与 GET 兜底（T6 复审 M1 口径）**：提交请求的唯一一等候选为**同源且方法为写（POST/PUT/PATCH/DELETE）**的请求；仅当窗口内无写方法请求时，才退到同源 GET 作为弱候选。**弱候选的失败不构成 `S7 request-failed`**：无写方法请求时一律按 `S1 no-request`（high）判定——因为“该发写请求却没发”本身就是缺陷，用一条无关 GET 的失败去替代它，会把类别与严重度都判错（medium 替代 high）。当前实现（`b5bc7be`）仍会让同源 GET 断连继承 `request-failed`，属**已知偏差**：不产生对健康页面的假缺陷，但把应当 high 的 `no-request` 报成 medium 的 `request-failed`。修法已定：按 `form.action` + `method` 匹配提交请求，弱候选不继承 failure；归 T8（集成回归）合并前一并修，修后需补“仅 GET 断连 → no-request high”的运行期用例。

12. **导航与写方法响应的优先级（T6 复审 M2 口径）**：提交步骤内**已观测到写方法响应**时，以该响应定性，导航不再遮蔽判定——2xx 记 `ok`（反馈仍按差分判），非 2xx 记 `error-no-feedback`/`request-failed`；只有**未观测到写方法响应**时才记 `unobservable`（`reason=navigation_after_submit`）。当前实现（`b5bc7be`）按“导航优先”记 `unobservable` 且不产生 R12，属**已知漏报**：`xhr 500 + location.href` 的真实失败会被静默吞掉。修法同归 T8；修后需补“写方法 500 后导航 → 报缺陷”的运行期用例，并保留“无写响应 + 导航 → unobservable / 0 缺陷”作为对照。
