# UI Inspector AI — MVP 实施计划

> 版本：v1.0（规划阶段，待确认后开工）
> 最后更新：2026-11-11
> 配套文档：[architecture.md](./architecture.md)、[progress.md](./progress.md)、[acceptance.md](./acceptance.md)

---

## 0. 计划概览

| 阶段 | 名称 | 预计工时 | 累计 | 依赖 |
|---|---|---|---|---|
| 阶段 0 | 项目调研与技术验证 | 4 h（**已完成约 3 h**） | 4 h | — |
| 阶段 1 | 工程初始化与基础架构 | 8 h | 12 h | 0 |
| 阶段 2 | Playwright 巡检执行器 | 14 h | 26 h | 1 |
| 阶段 3 | 规则检测引擎 | 12 h | 38 h | 2 |
| 阶段 4 | AI 智能诊断 | 10 h | 48 h | 3 |
| 阶段 5 | 管理平台与报告 | 20 h | 68 h | 1（可与 2~4 并行） |
| 阶段 6 | 联调、测试与演示 | 10 h | 78 h | 2,3,4,5 |

**总计约 78 人时 ≈ 10 个工作日（按 8 h/天）**，落在文档要求的 1~2 周区间内。阶段 5 与阶段 2~4 无代码依赖，可交错推进以压缩日历时间。

**执行铁律**（来自 `初始化.md`）：
1. 不允许跳过前置验证。
2. 每阶段完成后必须实测验证，未验证不得标记"已完成"。
3. 每次开发结束更新 `progress.md` 并按模板输出 6 项汇报。
4. 架构/范围变更先说明影响，等确认后再动。

---

## 1. 阶段 0：项目调研与技术验证（4 h）

| # | 任务 | 状态 | 说明 |
|---|---|---|---|
| 0.1 | 检查现有代码仓库 | ✅ 完成 | 仅 `初始化.md`，全新项目 |
| 0.2 | 检查 Node / 包管理器 / 运行环境 | ✅ 完成 | Node 24.14.1、npm 11.11.0、无 pnpm、npmmirror 镜像 |
| 0.3 | 确认是否有可复用前端工程 | ✅ 完成 | 无，需新建 |
| 0.4 | 验证 Playwright 启动浏览器 | ✅ 完成 | Edge channel，234 ms |
| 0.5 | 验证截图/DOM/Console/Network 采集 | ✅ 完成 | 端到端探针已验证 |
| 0.6 | 验证 AI API 可调用 | ❌ **未完成** | 无 API Key，需用户提供（风险 R1） |
| 0.7 | 验证 AI 输出可通过 Schema 校验 | ❌ **未完成** | 依赖 0.6；Zod Schema 已设计，待用真实响应验证 |
| 0.8 | 输出 architecture.md / implementation.md / 风险清单 | ✅ 完成 | 本次交付 |

**交付物**：`docs/architecture.md`、`docs/implementation.md`、风险清单（architecture.md §7）。
**验收**：技术栈与结构确定 ✅；Playwright Demo 成功 ✅；AI 方案明确（已设计，未实测）⚠️；关键风险已评估 ✅。

**待用户提供**：`DEEPSEEK_API_KEY`（或兼容 OpenAI 接口的 baseURL + key）。若暂时不提供，可用 `AI_PROVIDER=mock` 推进，阶段 4 的真实效果验收会被阻塞。

---

## 2. 阶段 1：工程初始化与基础架构（8 h）

| # | 任务 | 工时 | 产出 |
|---|---|---|---|
| 1.1 | 根 workspace：package.json（workspaces + scripts）、tsconfig.base.json、.gitignore、.env.example | 1.5 h | 统一 `npm run dev/build/test` |
| 1.2 | `packages/shared`：实体 Zod Schema（Project/Route/Inspection/PageResult/Issue/Diagnosis）、枚举常量、类型导出 | 1.5 h | 前后端共用契约 |
| 1.3 | `apps/server` 骨架：Fastify 实例、pino 日志、请求 ID、统一错误处理器、`/api/health` | 1.5 h | 可启动服务 |
| 1.4 | config：用 Zod 校验环境变量，缺失必填项启动即失败并给出清晰提示 | 0.5 h | `config.ts` |
| 1.5 | DB：better-sqlite3 连接、PRAGMA（WAL/foreign_keys）、`schema.sql`、幂等 migrate | 1.5 h | 5 张表可建 |
| 1.6 | 项目 CRUD API + 密码加解密（AES-256-GCM）+ 响应脱敏 | 1.5 h | 6 个端点 |

**验收**：`npm run dev` 同时起前后端；`/api/health` 返回 ok；创建项目后重启进程数据仍在；密码在 DB 中为密文、在响应中为 `***`。

---

## 3. 阶段 2：Playwright 巡检执行器（14 h）

| # | 任务 | 工时 | 说明 |
|---|---|---|---|
| 2.1 | `browser.ts`：Browser 单例、Context 创建/销毁、`channel:'msedge'`、优雅关闭 | 1.5 h | 复用已验证方案 |
| 2.2 | `login.ts`：form 登录（选择器可配）+ cookie/storageState 注入 + 登录成功判定（URL 变化/关键元素） | 2.5 h | 失败要给出明确原因 |
| 2.3 | `collector.ts`：截图 / DOM 摘要 / DOM 快照 / console / network / load_ms 一次性采集 | 3 h | 探针已验证，工程化封装 |
| 2.4 | 页面访问策略：`domcontentloaded` + 主区域 selector + 800ms settle + 15s 超时 | 1.5 h | 风险 R6 |
| 2.5 | `security.ts`：URL 白名单、私网阻断、重定向后复检 | 1.5 h | 风险 R9 |
| 2.6 | `runner.ts`：任务状态机（pending→running→partial/success/failed）、页级 try-catch、进度上报、产物落盘 | 2.5 h | **单页失败不中断整体** |
| 2.7 | `storage.ts` + 报告产物目录规范 + `/api/files/*` 静态访问（防穿越） | 1.5 h | |

**验收**：对 `seed/mock-site` 自动访问 ≥5 个页面；每页独立采集结果；截图/DOM/console/network 均落盘可读；破坏其中 1 页使其超时，任务仍完成并标记 `partial`。

---

## 4. 阶段 3：规则检测引擎（12 h）

统一契约（`rules/types.ts`）：

```ts
export interface RuleContext {
  url: string; html: string; title: string;
  domSummary: DomSummary;           // scrollWidth/clientWidth/节点数/正文长度/越界元素/破图
  consoleLog: ConsoleEntry[];
  networkLog: NetworkEntry[];
  loadMs: number; viewport: { width: number; height: number };
}
export interface RawIssue {
  ruleId: string; type: string; severity: 'high'|'medium'|'low';
  title: string; description: string;
  selector?: string; elementTag?: string;
  bbox?: { x:number; y:number; width:number; height:number };
  evidence: Record<string, unknown>;
}
export interface Rule { id: string; name: string; detect(ctx: RuleContext): Promise<RawIssue[]> }
```

| # | 规则 | 工时 | 判定要点 |
|---|---|---|---|
| 3.1 | 规则注册表与执行器（并行执行、异常隔离、去重、严重度归一） | 1.5 h | 单条规则抛错不影响其他规则 |
| 3.2 | R1 白屏/主体缺失 | 1.5 h | 三重条件 + 二次复查（R7） |
| 3.3 | R2 水平溢出 | 1 h | `scrollWidth > clientWidth + 2`，定位越界元素 |
| 3.4 | R3 主内容区尺寸异常 | 1 h | 主区域高度 < 120px 或宽度 < 30% viewport |
| 3.5 | R4 元素超出视口 | 1.5 h | 可见元素的 right > innerWidth 或 left < 0 |
| 3.6 | **R5 元素重叠/遮挡** | 2.5 h | **按 R3 修订方案重写**：bbox 相交比 >30% + `elementsFromPoint` 堆叠序 + 排除祖孙 + 浮层白名单 |
| 3.7 | R6 图片加载失败 | 1 h | `complete && naturalWidth===0` |
| 3.8 | R7 Console 错误 | 1 h | 忽略资源类错误（交由 network 规则）；保留 `pageerror` |
| 3.9 | R8 请求失败/5xx | 1.5 h | 忽略 `ERR_ABORTED`（R4 风险）；非 2xx/3xx 或连接类错误 |
| 3.10 | 单元测试：7 类异常的 fixture（一份坏页面 HTML → 期望命中集合） | 2 h | Vitest，规则层不依赖浏览器 |

**验收**：≥5 类异常可检出；每条异常关联 URL + 证据 + bbox；**规则层零 AI 依赖**；注入 7 类缺陷的 fixture 全部命中且正常页零误报。

---

## 5. 阶段 4：AI 智能诊断（10 h）

| # | 任务 | 工时 | 说明 |
|---|---|---|---|
| 4.1 | `client.ts`：OpenAI 兼容 chat.completions 封装（baseURL/model/key 可配），超时 30s + 1 次重试 | 2 h | 不绑定供应商 |
| 4.2 | `prompt.ts`：System 约束（只依据证据、证据不足标待确认、不改代码）+ User 上下文（规则结论 + DOM 摘要 + console/network 片段 + 截图可选） | 2 h | 上下文体量受控 |
| 4.3 | `summary.ts` + `redact.ts`：DOM ≤4KB、console ≤20 条、network ≤20 条、敏感字段脱敏 | 1.5 h | 防 token 浪费与泄露 |
| 4.4 | `schema.ts`：`DiagnosisSchema`（isIssue/severity/category/title/description/rootCause/suggestion/confidence），`zodToJsonSchema` 约束模型输出 | 1.5 h | 校验失败→重试 1 次→标 `failed` |
| 4.5 | `diagnose.ts`：只对 high/medium 调用；并发限 2；失败降级写 `ai_status`；写入 diagnoses 表 | 2 h | **失败不影响巡检** |
| 4.6 | `AI_PROVIDER=mock` 假诊断（规则→模板化诊断），保证无 key 也能演示 | 1 h | 风险 R1 兜底 |

**验收**：对真实异常产出根因与可执行修复建议；关闭 AI（或填入错误 key）后巡检照常完成、异常照常展示；输出 100% 通过 Zod 校验。

---

## 6. 阶段 5：管理平台与报告（20 h）

| # | 页面/组件 | 工时 | 内容 |
|---|---|---|---|
| 5.1 | 前端骨架：路由、布局（侧栏+顶栏）、axios 封装、Pinia、全局错误提示 | 2 h | |
| 5.2 | 首页概览 | 2.5 h | 4 个统计卡 + ECharts 严重度分布/趋势 + 最近 5 条巡检 |
| 5.3 | 项目管理（列表/新增/编辑/删除、路由列表编辑、敏感字段脱敏显示） | 3 h | 表单校验与 URL 预检按钮 |
| 5.4 | 巡检任务（发起、进度轮询、记录列表、状态标签） | 2.5 h | 1.5s 轮询 |
| 5.5 | 巡检详情（页面级结果表 + 每页异常计数 + 跳转） | 2 h | |
| 5.6 | 异常列表（标题/类型/严重度/项目/页面/诊断状态 + 过滤分页） | 2.5 h | |
| 5.7 | 异常详情（描述/根因/建议/截图 + bbox 高亮框/元素信息/console/network 证据） | 3 h | **核心页面** |
| 5.8 | 巡检报告（概览、页面结果、异常统计、重点异常、AI 结论、导出 JSON） | 2.5 h | 可打印样式 |
| 5.9 | 通用组件：SeverityTag / StatusTag / StatsCard / ScreenshotViewer / EvidencePanel | 2 h | 复用降本 |

**验收**：前端可创建项目 → 发起巡检 → 看进度 → 看结果 → 看证据与诊断 → 看报告，完整闭环无需调接口工具。

---

## 7. 阶段 6：联调、测试与演示（10 h）

| # | 任务 | 工时 | 说明 |
|---|---|---|---|
| 6.1 | `seed/mock-site`：5 个业务页面（登录页 + 4 个业务页） | 2 h | 本地 Express 静态站点，端口 4000 |
| 6.2 | 注入缺陷：表格溢出、按钮遮挡、弹窗越界、接口 500、图片 404、JS 报错、白屏页 | 1.5 h | 至少 7 类 |
| 6.3 | 端到端全量巡检 + 规则命中率核对（期望 vs 实际） | 2 h | 记录误报/漏报 |
| 6.4 | 修复关键问题、调优阈值与 Prompt | 2 h | |
| 6.5 | 单元测试补充 + 一次完整回归 | 1.5 h | Vitest |
| 6.6 | 演示脚本、README（安装/启动/配置说明）、验收表填写 | 1 h | |

**验收**：≥5 页自动巡检；≥5 类异常识别；截图与诊断可查；报告完整；演示可重复执行 3 次无失败。

---

## 8. 并行开发建议（对应文档第八节）

当前工具**可以**起子 Agent，但为避免"多个 Agent 同时修改同一核心文件"，建议如下串行/半并行安排：

```
阶段 0 ✓ ──► 阶段 1（主 Agent 单独做，锁定契约与骨架）
                 ├──► 阶段 2（后端 Agent）──► 阶段 3（规则 Agent）
                 └──► 阶段 5（前端 Agent，可提前用 mock 接口开发）
阶段 4（AI Agent）依赖 3 的 RawIssue 结构，契约先定后可并行
阶段 6（测试 Agent）依赖 2/3/5 完成
```

**文件所有权**（防止冲突）：
- 后端 Agent：`apps/server/**`（`modules/rules/**` 除外）
- 规则 Agent：`apps/server/src/modules/rules/**`
- 前端 Agent：`apps/web/**`
- AI Agent：`apps/server/src/modules/ai/**`
- 共享契约：**只有主 Agent 可改** `packages/shared/**`

---

## 9. MVP 验收标准

| # | 验收项 | 判定方式 |
|---|---|---|
| 1 | 技术栈与目录结构符合计划 | 结构核对 |
| 2 | 前端可创建/编辑/删除项目 | 手工操作 |
| 3 | 可发起巡检并看到实时进度 | 手工操作 |
| 4 | ≥5 个页面自动巡检成功 | mock-site 实测 |
| 5 | ≥5 类异常被正确识别，正常页零/m 极少误报 | 期望清单比对 |
| 6 | 每条异常可查看截图、bbox、console/network 证据 | 手工操作 |
| 7 | 每条 high/medium 异常有 AI 根因与修复建议（无 key 时 mock 降级） | 手工操作 |
| 8 | AI 不可用时巡检仍完整可跑可看 | 断网/坏 key 实测 |
| 9 | 巡检报告可完整展示并可导出 | 手工操作 + 导出文件 |
| 10 | 单页失败不导致任务失败（status=partial） | 故障注入实测 |
| 11 | 目标域名白名单生效，非白名单 URL 被拒绝 | 实测被拒 |
| 12 | DB 中无明文密码，接口不返回密码 | 查库 + 查响应 |
| 13 | 演示流程可重复执行 3 次结果一致 | 重复执行 |

---

## 10. 里程碑

| 里程碑 | 完成标志 | 预计 |
|---|---|---|
| M1 骨架可跑 | 阶段 1 完成，前后端连通、项目 CRUD 可用 | 第 1.5 天 |
| M2 能采集 | 阶段 2 完成，命令行触发巡检产出截图与四类日志 | 第 3.5 天 |
| M3 能判定 | 阶段 3 完成，规则命中 7 类缺陷 | 第 5 天 |
| M4 能诊断 | 阶段 4 完成（真实或 mock AI） | 第 6.5 天 |
| M5 能演示 | 阶段 5 完成，全流程 UI 闭环 | 第 9 天 |
| M6 可交付 | 阶段 6 完成，演示脚本 + 验收表 | 第 10 天 |

---

## 11. 已确认事项（2026-11-11 用户确认）

1. **AI Key**：用户提供 `DEEPSEEK_API_KEY`（待填入 `.env`）。在 Key 到位前，`AI_PROVIDER=mock` 保证流程可跑；阶段 4 真实验收待 Key 到位后补做。
2. **巡检靶站**：**两者都要** —— `seed/mock-site`（127.0.0.1:4000）用于稳定演示，真实内网系统用于准确验证。因此 `ALLOWED_HOSTS` 需同时包含 `127.0.0.1`、`localhost` 与真实系统域名。
3. **端口**：后端 3001、前端 5173、mock 站点 4000。
4. **数据库位置**：`F:\AI\UIInspectorAI\data\inspector.db`。
5. **推进方式**：按阶段串行推进，每阶段实测验收后再进入下一阶段。
6. **登录方式**：MVP 支持「账号密码表单 + Cookie/StorageState 注入」，验证码/短信码/SSO 不支持（配置时明确提示）。

> 待补充：真实内网系统的地址、账号、巡检页面路由清单（阶段 2 登录与阶段 6 真实验证需要）。
