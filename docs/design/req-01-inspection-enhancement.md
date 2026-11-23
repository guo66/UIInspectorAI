# req#1 巡检增强总体设计（视觉基线 / 接口结构 / 交互巡检）

状态：已确认，待开发实施
适用需求：req#1《UI Inspector AI 竞赛增强：视觉基线比对、交互巡检规则与提交能力最小版》
编写：架构师；最后更新：2026-11-23

本文件定义本轮增强的模块边界、执行时序、数据与接口契约、安全约束、迁移回滚和任务依赖。三条能力的算法与判定细则见同目录分册：

- [视觉基线比对](req-01-visual-baseline.md)
- [接口响应结构异常](req-01-api-structure.md)
- [交互巡检与表单提交](req-01-interaction-rules.md)

---

## 1 目标与范围

在不改变“规则在前、AI 在后”分层、不修改被巡检系统源码的前提下，把巡检从“页面渲染走查”扩展到“页面可用性走查”：

1. 视觉基线比对：同页面基线截图与本次截图做像素 diff 与差异聚类，输出布局变化类缺陷，复用现有证据链与报告；不接视觉大模型。
2. 点击无响应：按项目配置的交互步骤点击后，超时内 DOM 变化、网络请求、路由变化、可见反馈四类信号全无即判定无响应。
3. 接口响应结构异常：校验 XHR/fetch 的 JSON 可解析性、空响应体、会话失效返回 HTML、配置化必需字段与类型。
4. 表单提交最小版：只判“能否正常提交”（是否发出请求、响应是否成功、有无成功反馈或明确错误提示），不校验业务数据；仅对显式启用项目生效，默认关闭。

范围裁剪（本轮不做，避免影响 11-30 交付）：

| 项 | 处置 | 原因 |
| --- | --- | --- |
| 接口期望结构自动推导初稿供人工确认 | 本轮不做，仅支持显式配置 | 自动推导需要样本聚合与人工确认界面，验收项未要求；先保证零误报 |
| 交互步骤自动发现 | 不做 | 需求明确范围外 |
| 视觉差异原因分类（文字/图片/位置） | 不做，只输出差异区域 | 不接视觉模型，纯像素判定无法可靠归因 |
| 提交业务数据校验 | 不做 | 需求明确范围外 |
| 动态区域（时钟、轮播）遮罩 | 不做，作为已知限制记录 | 通过阈值与动态内容规避方式降低误报，见视觉分册 |

## 2 分层与模块边界

沿用现有分层：inspector 只采集，rules 只判断，ai 只解释，reports 只聚合。新增代码按下表落位，规则层保持纯函数、可单测、不访问浏览器/数据库/网络。

| 模块 | 新增/修改 | 职责 | 边界 |
| --- | --- | --- | --- |
| `packages/shared/src/enhancement.ts`（新） | 新增 | 交互步骤、接口期望、视觉配置的 Zod Schema；新异常类型与规则 ID；危险选择器常量 | 不引 Node/浏览器 API |
| `packages/shared/src/constants.ts` | 修改 | `ISSUE_TYPES`、`RULE_IDS`、标签映射追加 4 类 | 既有 8 条保持不变 |
| `packages/shared/src/schema.ts` | 修改 | `ProjectDto` 增 3 个配置字段；`NetworkEntry` 增可选响应元数据；`RuleContext` 类型随之扩展 | 旧数据缺字段时按默认值返回 |
| `apps/server/src/db/schema.sql`、`db/index.ts` | 修改 | 存量表加列、新表 `visual_baselines`、幂等迁移 v2 | 只加不删 |
| `apps/server/src/repositories/baselines.ts`（新） | 新增 | 基线 CRUD 与截图路径管理 | 不写业务判定 |
| `apps/server/src/modules/visual/`（新） | 新增 | `diff.ts` 浏览器内像素比对与聚类；`baseline.ts` 建立/覆盖/读取基线 | 只产出测量结果，不做阈值判定 |
| `apps/server/src/modules/interaction/`（新） | 新增 | `guard.ts` 安全门；`executor.ts` 点击信号采集；`submit.ts` 提交结果采集 | 只产出步骤结果，不做缺陷判定 |
| `apps/server/src/modules/rules/visualChange.ts`（新） | 新增 | R9 视觉布局变化判定、阈值、抑制 | 纯函数 |
| `apps/server/src/modules/rules/apiStructure.ts`（新） | 新增 | R11 接口结构异常判定 | 纯函数 |
| `apps/server/src/modules/rules/clickNoResponse.ts`（新） | 新增 | R10 点击无响应判定 | 纯函数 |
| `apps/server/src/modules/rules/formSubmit.ts`（新） | 新增 | R12 表单提交异常判定 | 纯函数 |
| `apps/server/src/modules/inspector/{collector,runner}.ts` | 修改 | 响应体采集与结算、单页执行时序接入、页面结果落库 | 不内联规则判断 |
| `apps/server/src/routes/{projects,baselines,files}.ts` | 修改/新增 | 配置读写、基线管理、基线图与差异裁剪图访问 | 统一响应包 |
| `apps/web/src/views/{Projects,Issues,InspectionDetail}.vue`、`api/*` | 修改 | 配置表单、基线管理、差异区域与交互证据展示、新类型筛选 | 遵循 UI 规范 |

规则注册表 `rules/index.ts` 追加 R9~R12，执行器与 API 无需改动。

## 3 单页执行时序

现有顺序为“采集 → 规则 → 落库”。增强后单页顺序固定为：

```
goto → domcontentloaded → networkidle(≤5s) → settle(800ms)
  → 采集 DOM 摘要 + 遮挡候选
  → 响应体结算（xhr/fetch，≤256KB）
  → 截图 + DOM 快照（落盘）
  → 视觉比对（读基线，必要时建立基线，输出差异区域与裁剪图）
  → 执行本项目该页面的交互步骤（安全门 → 点击 → 信号等待；提交类按开关）
  → runRules（DOM/遮挡/视觉用交互前快照；console/network 为整页累计；interactions 为步骤结果）
  → 写 page_results（含 visual_diff、interaction_log）→ 写 issues → 计数
```

约束与理由：

1. 静态 DOM 规则与视觉比对使用交互前快照，保证判定对象是“页面渲染结果”，不受点击副作用影响。
2. console/network 为整页累计，包含点击产生的请求，使 R8 与 R11 能覆盖交互触发的接口异常。
3. 交互步骤导致路由变化后，该页面剩余步骤不再执行并记录原因，避免在错误页面上继续操作。
4. 单页任一增强环节失败只降级该环节（写 `skipped` 与原因），不使页面结果失败、不中断巡检。

## 4 数据模型变更

新增列与表（SQLite，幂等）：

```sql
ALTER TABLE projects ADD COLUMN interaction_config TEXT;  -- JSON，交互步骤与提交开关
ALTER TABLE projects ADD COLUMN api_expectations   TEXT;  -- JSON 数组，接口期望结构
ALTER TABLE projects ADD COLUMN visual_config      TEXT;  -- JSON，视觉比对开关与阈值

ALTER TABLE page_results ADD COLUMN interaction_log TEXT; -- JSON，步骤执行结果与拒绝原因
ALTER TABLE page_results ADD COLUMN visual_diff     TEXT; -- JSON，比对结果摘要

CREATE TABLE IF NOT EXISTS visual_baselines (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  route_path    TEXT NOT NULL,          -- 与项目 routes[].path 完全一致
  route_name    TEXT,
  screenshot    TEXT NOT NULL,          -- storage 相对路径 visual-baselines/{projectId}/{hash}.png
  width         INTEGER NOT NULL,
  height        INTEGER NOT NULL,
  source        TEXT NOT NULL DEFAULT 'auto',  -- auto | manual
  inspection_id TEXT,                   -- 建立基线的巡检（manual 时为空）
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (project_id, route_path)
);
CREATE INDEX IF NOT EXISTS idx_visual_baselines_project ON visual_baselines(project_id);
```

字段默认值与兼容：

| 字段 | 缺省语义 | 存量数据 |
| --- | --- | --- |
| `interaction_config` | 无步骤，提交关闭 | NULL → 按默认值返回 |
| `api_expectations` | 无期望，仅做通用结构检查 | NULL → `[]` |
| `visual_config` | 启用，阈值 0.005 | NULL → 默认开启 |
| `page_results.interaction_log` | 未执行交互 | NULL → `[]` |
| `page_results.visual_diff` | 未比对 | NULL → `null` |

迁移：`schema.sql` 对新建库直接包含新列/新表；`db/index.ts` 迁移步骤将 `user_version` 提升到 2，用 `PRAGMA table_info` 检查后仅对缺失列执行 `ALTER TABLE ADD COLUMN`，重复执行无副作用。

回滚：不删除列与表、不删除基线文件。回退代码后旧版本忽略新增列；需要彻底清理时按“停服 → 备份 `data/inspector.db` 与 `storage/visual-baselines` → 由项目负责人确认后重建开发库”执行，生产/演示数据不做破坏性清理。

## 5 配置结构

配置随项目保存，创建/更新接口按 Zod 校验，非法配置整单 400 并返回字段级 details。完整 Schema 见 `packages/shared/src/enhancement.ts`，要点：

```ts
// 交互配置（projects.interaction_config）
interface InteractionConfig {
  version: 1;
  submitEnabled: boolean;        // 默认 false，显式开启才执行 submit 类步骤
  steps: InteractionStep[];      // 全项目上限 25，单页面上限 5
}
interface InteractionStep {
  type: 'click' | 'submit';
  selector: string;              // 长度 ≤300，禁止危险选择器
  label?: string;                // ≤60，用于报告展示
  routePath: string;             // 必填，必须与项目 routes 中某项 path 完全一致
  expect?: 'any' | 'network' | 'dom' | 'route' | 'visible'; // 默认 any；submit 类忽略
  timeoutMs?: number;            // 1000~10000，默认 3000
}

// 接口期望（projects.api_expectations）
interface ApiExpectation {
  name?: string;
  urlContains: string;           // 必填，URL 子串匹配（不做正则，避免复杂表达式）
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  requiredFields: { path: string; type: 'string' | 'number' | 'boolean' | 'object' | 'array' }[];
  severity: 'high' | 'medium';   // 默认 high
}

// 视觉配置（projects.visual_config）
interface VisualConfig {
  enabled: boolean;              // 默认 true
  threshold: number;             // 差异像素占比阈值，0~1，默认 0.005
  pixelTolerance: number;        // 单通道容差 0~128，默认 16
  minClusterPixels: number;      // 单聚类最小差异像素，默认 300
}
```

校验规则（写入时执行，运行时二次校验）：

1. `routePath` 必须命中项目 `routes[].path`；`submit` 步骤要求 `submitEnabled=true`。
2. 同 `routePath` 的 `click`+`submit` 步骤合计 ≤5；超出即 400，不做静默截断。
3. 所有 `selector` 与 `routePath` 经危险动作正则检查（`DANGEROUS_STEP_PATTERN`），命中即 400。执行时再次校验选择器对应元素的可见文本、`aria-label`、`title`、`value`。
4. 期望字段 `path` 仅允许 `a.b.c` 形式（字母/数字/下划线，数字段表示数组下标），长度 ≤120，单条期望字段 ≤20。
5. 未启用提交的项目不得出现 `submit` 步骤。
6. 路由与交互配置的一致性语义（T2 审查 P1 裁定）：校验以**本次请求生效后的** routes 为准；仅提交 routes 而不提交配置时，存量配置原样保留（服务端不回写、不静默裁剪），此时配置可能引用已删除页面。运行期按当前 routes 匹配，未命中的步骤跳过并记 `route_unmatched`（不点击、不报缺陷）；前端在删除路由时应先裁剪引用该页面的步骤再提交，避免随后的配置回写被 400 拒绝。

## 6 接口契约

沿用 `{ ok: true, data }` / `{ ok: false, error: { code, message, details? } }`。新增与变更：

| 方法 | 路径 | 说明 | 幂等 |
| --- | --- | --- | --- |
| GET | `/api/projects/:id` | 响应新增 `interactionConfig`、`apiExpectations`、`visualConfig` | 是 |
| POST/PUT | `/api/projects`、`/api/projects/:id` | 请求新增上述 3 字段，均可选；`visualConfig` 部分字段缺省按默认值 | 是 |
| GET | `/api/projects/:id/baselines` | 基线列表：`id/routePath/routeName/width/height/source/updatedAt/imageUrl` | 是 |
| POST | `/api/projects/:id/baselines` | 用既有巡检截图覆盖基线，body `{ routePath, pageResultId }`；同 `routePath` 覆盖 | 是 |
| DELETE | `/api/projects/:id/baselines/:baselineId` | 删除基线；下次巡检自动重建 | 是 |
| GET | `/api/files/baseline/:baselineId` | 基线截图（image/png） | 是 |
| GET | `/api/files/visual-diff/:pageResultId/:index` | 视觉差异区域裁剪图（index 0~2） | 是 |

错误码沿用现有定义：参数/配置非法 `VALIDATION_ERROR`（400，含字段级 details）；项目/基线/页面结果不存在 `NOT_FOUND`（404）；`pageResultId` 不属于该项目或缺少截图 `BASELINE_SOURCE_INVALID`（400）；存储文件缺失 `NOT_FOUND`。

数据约束：

1. 基线唯一键 `(project_id, route_path)`；`POST /baselines` 覆盖写并更新 `source='manual'`、`updated_at`。
2. `pageResultId` 必须属于同项目、`status='success'` 且有截图。
3. 删除项目级联删除基线及 `storage/visual-baselines/{projectId}` 目录（由删除路由显式清理，DB 外键兜底）。
4. `ProjectDto` 不含任何密码与完整拦截响应体；配置中的选择器与 URL 子串正常返回。
5. 异常 `evidence` 单条 ≤4KB：不存完整响应体，只存 URL、状态码、命中字段、≤512 字符预览。
6. 基线人工覆盖必须校验截图来源（T2 审查 P3）：`pageResultId` 对应页面的 URL 与 `resolveRouteUrl(baseUrl, routePath)` 同源且路径一致，否则返回 400 `BASELINE_SOURCE_INVALID`；由 T3 在基线生命周期内落实并单测。
7. 基线图片 URL 必须可失效（T2 审查 P2）：`imageUrl` 附 `?v=<updatedAt>`（或基线图响应改 `no-cache`），避免覆盖后命中 3600s 缓存；由 T7 在基线管理界面落实，截图路由（不可变内容）保持现状。

## 7 异常处理与降级

| 场景 | 行为 |
| --- | --- |
| 视觉基线缺失 | 首次成功页自动建立基线，`visual_diff.status='baseline_created'`，不产生缺陷 |
| 基线尺寸与当前截图不一致 | 跳过比对，`status='skipped'`，`reason='dimension_mismatch'`，不报缺陷；前端提示需重建基线 |
| 基线文件损坏/读取失败 | 跳过比对并记录原因；不使页面失败；下次巡检前需人工删除基线 |
| 响应体读取超时/超过 256KB | 标记 `bodyTruncated`，跳过 JSON 解析与结构断言；空响应与 HTML 判定仍执行（基于大小/类型） |
| 交互步骤选择器不存在/不可见/禁用/被浮层拦截 | 记录 `skipped` 与原因，不报缺陷；不执行点击 |
| 步骤导致路由变化 | 停止该页面后续步骤，记录 `previous_step_navigated` |
| 项目未启用提交但配置了 submit 步骤 | 写入阶段 400；历史数据在运行期拒绝并记录 `submit_disabled` |
| 存量配置引用已删除页面 | 运行期跳过该页全部步骤并记 `route_unmatched`，不点击、不报缺陷；配置原样回写时按 §5-6 返回 400（details 指向 `interactionConfig.steps[i].routePath`），由前端先裁剪后提交 |
| 人工覆盖基线与目标页面不符 | 400 `BASELINE_SOURCE_INVALID`（T3 起生效）：同源且路径不一致即拒绝，避免用 A 页截图污染 B 页基线 |
| 基线覆盖后界面仍显示旧图 | `imageUrl` 带 `?v=<updatedAt>` 或基线图改 `no-cache`（T7 落实）；截图路由保持 3600s 缓存 |
| AI 诊断失败 | 沿用现状：只影响 `ai_status`，新增异常照常展示 |
| 增强环节整体抛错 | runner 捕获后记录日志并跳过该环节，页面结果仍按既有流程落库 |

## 8 安全与合规

1. 默认只读：未配置交互步骤的项目行为不变；`submit` 仅在项目 `submitEnabled=true` 且全局 `INTERACTION_ENABLED=true` 时执行。
2. 危险动作拒绝：`DANGEROUS_STEP_PATTERN` 覆盖删除/移除/清空/作废/支付/付款/结算/退款/审批/通过/驳回/拒绝/退出/注销/登出及对应英文（delete/remove/pay/payment/checkout/refund/approve/reject/revoke/logout/sign-out）。配置期 400、执行期拒绝并记录，两者独立生效。
3. 步骤上限：单页 ≤5 步、全项目 ≤25 步；单步超时 ≤10s，单页交互总时长按 5×timeout 封顶。
4. 不改被巡检系统源码、不注入埋点；仅使用专用测试账号与靶站/授权系统。
5. 证据脱敏沿用现有 `redact`：响应体只保留 ≤512 字符预览，且经过敏感字段替换；不存 Cookie/Authorization。
6. 视觉基线只存本机 `storage/`，不自动外发。

新增环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `INTERACTION_ENABLED` | `true` | 全局交互开关；`false` 时所有交互步骤跳过并记录 `globally_disabled` |
| `VISUAL_COMPARE_ENABLED` | `true` | 全局视觉比对开关；`false` 时不比对、不建基线 |
| `INTERACTION_MAX_STEPS_PER_PAGE` | `5` | 运行期硬上限，取配置与环境的较小值 |

## 9 性能与资源

| 项 | 实测/估算 | 控制措施 |
| --- | --- | --- |
| 像素比对（1440×900） | 浏览器内双 canvas 读取 + 逐像素比较，预计 100~300ms | 复用巡检 Context 新建空白页执行，结束即关闭 |
| 视觉裁剪图 | 每处差异 ≤3 张，单张 ≤200KB | 只保存聚类 bbox 区域 |
| 响应体采集 | 每页最多 200 条网络记录，仅 xhr/fetch 读体，单条 ≤256KB | 超限标记截断并停止读取 |
| 交互步骤 | 最坏 5 步×3s=15s/页；提交 5s | 页面串行策略不变；超时按配置上限封顶 |
| 存储增量 | 基线约 25KB/页；差异裁剪 ≤600KB/次 | 随 `storage/` 现有清理策略处理 |

## 10 验收映射

| 需求验收项 | 承接任务 | 证据 |
| --- | --- | --- |
| 1 视觉基线比对 | T3 | `smoke-visual.mjs` 输出：注入变化命中 1 条、含 bbox 与裁剪图 URL、无变化 0 条、3 轮稳定；单测阈值/抑制矩阵 |
| 2 点击无响应 | T5 | `smoke-click.mjs`：缺陷页 3/3 轮命中、正常按钮与禁用态 0 误报、拒绝步骤记录原因 |
| 3 接口结构异常 | T4 | `smoke-api-structure.mjs`：4 类命中且 high、与白屏联动、正常接口 0 误报 |
| 4 表单提交最小版 | T6 | `smoke-submit.mjs`：无请求/无响应/无反馈三类命中、正常与明确错误提示 0 误报、未启用项目不执行 |
| 5 既有 8 条规则不变 | T8 阶段 A/B | `npm run test`、`smoke-stage3.mjs`、`stability-3x.mjs` 结果与基线一致 |
| 6 安全约束 | T2/T5/T6 | 单测危险选择器矩阵 + 运行期 `interaction_log` 拒绝记录 |
| 7 单测/冒烟/typecheck/构建/文档 | 各任务 + T8 | 命令与输出、`scripts/TEST_INDEX.md`、README/progress/acceptance 实测数据 |

## 11 任务拆分与依赖

| 任务 | 内容 | 首个接手人 | 前置 |
| --- | --- | --- | --- |
| T2 | 增强配置与数据基座（迁移、Schema、配置读写、基线 API） | dev-02 | — |
| T3 | 视觉基线比对（diff、基线、R9、靶站布局页、前端证据接口） | dev-04 | T2 |
| T4 | 接口响应结构异常（响应体采集、R11、靶站缺陷页） | dev-05 | T2 |
| T5 | 交互执行器与点击无响应（安全门、四信号、R10、靶站） | dev-02 | T2 |
| T6 | 表单提交最小版（提交判定、R12、靶站提交页） | dev-04 | T5 |
| T7 | 前端配置与证据展示（配置表单、基线管理、差异区域、交互日志） | ui-01 | T2、T3、T5；req#2 #9（列表组）、#10（详情/报告组）合并验收后 |
| T8 | 终验与全量回归（阶段 A：后端回归与交付文档，不依赖前端；阶段 B：前端回归与文档终校） | dev-05 | T3、T4、T5、T6；#6 为软依赖（仅阶段 B） |

执行顺序按上表串行（shared 目录一次只允许一名执行者写文件）：T2 → T3 → T4 → T5 → T6 → T7 → T8；T8 阶段 A 在 T6 完成后即可开始，与 T7 并行推进（不同文件范围：阶段 A 只改 scripts/ 与 docs/ 的交付文档，T7 只改 apps/web/）。T3/T4 先于交互类任务，符合“先出视觉与接口结构两条、不涉写操作”的排序要求。

任务承载方式：需求已完成拆解，新增任务被引擎拒绝（`decompose_done`），因此原计划的独立任务 T8a 并入 T8 以两阶段表达，阶段边界、关闭规则与超时处置写在该任务描述与验收中。

与 req#2 的交叉依赖：req#2（UI 重设计）独占 `apps/web/src/styles.css`、`AppLayout.vue` 与各视图栅格结构，T7 的新增字段与组件在该需求的 #9、#10 合并验收后按 UI 规范 2.0 实施，裁定依据见 [req#2 设计 §12](req-02-ui-redesign.md)。req#1 的后端任务不受影响，可并行推进。

## 12 风险与已知限制

| 风险/限制 | 影响 | 应对 |
| --- | --- | --- |
| 像素比对受动态内容（时钟、轮播、随机广告）影响 | 真实系统可能误报 | 阈值可配；靶站零动态元素；文档记录“动态区域需按项目调阈值或排除路由” |
| 四信号判定为启发式 | 点击有极弱反馈（仅 hover 样式）时可能判无响应 | 过滤点击元素自身 class/style 变化，降低误判；保留 `expect` 指定期望信号 |
| 提交成功反馈不校验文案语义 | 任意可见反馈均计为“有反馈” | 明确为最小版；业务数据正确性不在范围 |
| 串行执行 + 审查/验收环节 | 11-30 前时间紧张 | 任务按依赖串行排期，T3/T4 优先；每日节点记录进度，必要时升级项目负责人协调资源 |
| 自动推导接口结构初稿未实现 | 配置工作量大 | 提供配置示例与校验错误提示；后续需求补充 |

## 13 项目负责人确认结论（2026-11-23）

| # | 事项 | 结论 |
| --- | --- | --- |
| 1 | 自动推导接口结构初稿 | 本轮不做，已列入需求范围外；验收项不变 |
| 2 | 视觉比对默认开启 | 认可（只读；比对失败只降级该环节；首次巡检只建基线不报缺陷） |
| 3 | 降级次序 | T7 基线缩略图/差异裁剪图 → bbox 文本 + 图片 URL；T7 其余非验收展示；最后才讨论 T6 收敛，且须项目负责人确认并同步需求范围；验收项 4（表单提交最小版）不在降级范围 |
| 4 | 端口 | 后端 18001、前端 18000、浏览器调试 18002；靶站不使用固定 4000，改由 `MOCK_PORT` 注入、默认 18003，启动前检测占用并报错退出；既有脚本默认端口不变，本轮执行使用 `SMOKE_BASE=http://127.0.0.1:18001`、`MOCK_BASE=http://127.0.0.1:18003` |

执行要求：

1. 视觉默认开启不得用于掩盖真实误报：既有 `smoke-stage3` / `stability-3x` 若因视觉新增真实误报，按缺陷在 T3 或 T8 内修复；仅当页面本身含不可控动态内容且非本轮验收范围时，才允许以 `VISUAL_COMPARE_ENABLED=false` 运行旧脚本，并在 `scripts/TEST_INDEX.md` 与交付记录写明原因与覆盖范围。
2. T2 交付须证明后端实际监听 18001（`PORT=18001`）并跑通冒烟；此后新增靶站页遵循 `MOCK_PORT` 约定（默认 18003），脚本通过 `MOCK_BASE` / `SMOKE_BASE` 注入地址，禁止写死端口。
3. 11/24 起每个任务节点记录实际进度；11/28 若交互/提交未合并，按上表次序降级并于当日告知项目负责人；需求范围调整只能由项目负责人落库。
4. 关键路径与收口：T7 依赖 req#2 #9/#10 合并（计划 11/27）；T8 阶段 A 不依赖前端，在 T6 完成后即可开始，计划 11/28 18:00 前完成；阶段 B 在 T7 合并后执行，T8 最晚 11/29 18:00 完成，req#1 于 11/29 收口。若 T7 合并晚于 11/28 18:00，阶段 B 只保留全量脚本终跑与文档终校，前端证据引用 #6 与 req#2 #11 的交付记录，是否降级 req#1 前端展示项由项目负责人判定并落库。
   T8 关闭口径（项目负责人 2026-11-23 定）：关闭前必须二选一并附证——a) 引用 #6 交付节点与提交 ID；b) 引用 11/29 12:00 的判定记录（含当时 #6 状态与裁决依据）。未取得 #6 证据时，验收记录不得写“前端回归通过”，只能写“按设计 §13 第 6 条以已知限制关闭”。
5. 工作区与资源：主目录为共享单实例，当前 main 最新提交之上存在 req#1 #1 的未提交后端改动；各成员提交只 add 本人负责范围，禁止 `git add -A`、`git add .`。后端 18001、前端 18000 按话题申明占用与释放；截图或冒烟期间独占，其他成员排队执行。
6. 前端展示超时处置（项目负责人 2026-11-23 定）：验收项 1–7 均不要求前端界面展示，前端展示晚交不阻断 req#1 验收结论，只进入交付说明的已知限制。底线一：11/29 12:00 前 Issues 新类型筛选与证据详情（bbox/裁剪图、交互信号、接口命中字段）、巡检详情交互日志摘要必须可用，基线缩略图与筛选美化按降级次序先砍。底线二：11/29 12:00 仍不可用时，req#1 按 7 项验收关闭，前端展示项写入交付说明与答辩预案（以接口与报告侧证据演示），不延期收口。
