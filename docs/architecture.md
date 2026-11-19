# UI Inspector AI — 架构设计文档

> 版本：v1.0（规划阶段）
> 状态：待确认
> 最后更新：2026-11-11

---

## 1. 项目现状分析

### 1.1 仓库现状

`F:\AI\UIInspectorAI` 目前**只有 `初始化.md` 一份文档，没有任何代码**，属于全新项目（Greenfield）。

因此不存在"可复用的现有前端工程"，也不存在需要兼容的历史结构。`初始化.md` 中"实际目录结构需要根据现有仓库情况调整"这一约束的实际含义是：按本文件设计新建，不覆盖任何既有内容。

### 1.2 开发环境实测结果

| 项目 | 实测值 | 结论 |
|---|---|---|
| 操作系统 | Windows 10 (NT 10.0.19045) | 可用 |
| Node.js | v24.14.1 | 满足要求，无需降级 |
| npm | 11.11.0 | 使用 npm（**未安装 pnpm / yarn**） |
| npm registry | `https://registry.npmmirror.com/` | 国内镜像，安装快（Playwright 4s 装完） |
| 代理 | 无（Direct access） | 无代理干扰 |
| F: 盘可用空间 | 582 GB | 充足 |
| 浏览器 | Edge 157.0.4341.46 已安装；无 Chrome | **可用 `channel: 'msedge'`，免下载 Chromium** |
| DeepSeek API 连通性 | `GET /v1/models` 返回 401 | 网络通，**但无 API Key** |
| 环境变量中的 API Key | 无任何 `*_API_KEY` / `DEEPSEEK_*` | 需用户提供 |
| 时区/语言 | China Standard Time / zh-CN | 文档与界面用中文 |

### 1.3 阶段 0 技术验证结论（已实测，非推断）

在临时目录用一次性探针脚本（不进入项目仓库）完成了端到端验证，实测数据：

| 验证项 | 结果 | 实测数据 |
|---|---|---|
| Playwright 启动浏览器 | ✅ 通过 | `chromium.launch({channel:'msedge'})` 耗时 **234 ms**，版本 157.0.4341.46，未下载 Chromium |
| 自动登录（表单填写 → 提交 → 跳转） | ✅ 通过 | 205 ms，成功跳转并写入 token |
| 截图采集 | ✅ 通过 | 1440×900 PNG，24,350 bytes |
| DOM 摘要采集 | ✅ 通过 | 节点数、正文长度、scrollWidth/clientWidth、越界元素、破图列表均可取 |
| Console 错误监听 | ✅ 通过 | 捕获 JS 错误 + 资源 404/500 |
| Network 异常监听 | ✅ 通过 | 捕获 500 响应与 requestfailed |
| 水平溢出规则 | ✅ 通过 | scrollWidth 2600 > clientWidth 1440，定位到 `#wide` |
| 图片加载失败规则 | ✅ 通过 | `img.complete && naturalWidth===0` 命中 |
| 白屏规则 | ✅ 通过（判定为正常页） | 正文 79 字、节点 6，正确未误报 |
| Console 错误规则 | ✅ 通过 | 命中 TypeError |
| 网络异常规则 | ✅ 通过 | 命中 500 |
| 页内单页采集耗时 | ✅ | 620 ms/页 |
| **元素遮挡/重叠规则** | ⚠️ **未通过（发现设计缺陷）** | 见风险 R3 |
| AI API 调用 + Schema 校验 | ❌ **未验证** | 无 API Key，无法验证 |
| SQLite 驱动可行性 | ✅ 双方案通过 | `better-sqlite3` 装 prebuilt 仅 2s；`node:sqlite` 内置可用但报 ExperimentalWarning |

**结论：核心技术路径全部验证通过，可以在 1~2 周内交付。两个未闭环项：AI Key（需用户提供）、重叠规则算法（需重新设计，方案已在 R3 给出）。**

---

## 2. 最终技术架构

### 2.1 选型决策

| 层 | 选型 | 决策理由 |
|---|---|---|
| 前端框架 | Vue 3 + Vite + TypeScript | 文档指定；Vite 启动快，SFC 开发效率高 |
| UI 组件 | Element Plus | 表格/表单/标签/进度条齐全，管理后台场景最省事 |
| 图表 | ECharts | 概览页饼图/柱图 |
| 状态与路由 | Pinia + Vue Router | 轻量，够用 |
| HTTP 客户端 | Axios | 拦截器统一错误提示 |
| 后端框架 | **Fastify 5** | 文档允许二选一。相比 Express：内置 pino 结构化日志（直接满足"统一日志"要求）、内置 schema 校验、性能更好、插件化错误处理更规范 |
| 语言运行时 | Node.js 24 + TypeScript，开发态 `tsx` | 免编译热重载 |
| 浏览器自动化 | Playwright（`channel: 'msedge'`） | 已验证；复用系统 Edge，**规避 Chromium 150MB 下载失败风险** |
| 校验 | Zod | 请求/响应 + AI 输出统一校验 |
| 数据库 | **SQLite + better-sqlite3** | 同步 API 简单、prebuilt 已验证可用、单文件零运维。`node:sqlite` 作为备选（实验特性） |
| 文件存储 | 本地 `storage/` 目录 | 文档指定 |
| AI | OpenAI 兼容接口封装，默认 DeepSeek `deepseek-chat` | 供应商可替换，不绑定 |
| 日志 | pino（Fastify 内置）+ 请求 ID | 统一日志 |
| 测试 | Vitest + Playwright 自身 | 规则引擎单测 + 巡检 e2e |

### 2.2 关键架构决策（ADR 摘要）

- **ADR-1 单体双包，不做微服务**：`apps/web` + `apps/server` 通过 npm workspaces 管理，共享 `packages/shared` 的 Zod Schema 与类型。避免引入没有必要的基础设施（符合约束 9）。
- **ADR-2 巡检采用内存任务队列 + 串行执行**：MVP 不做 BullMQ/Redis。单进程内 `Map<inspectionId, Job>` 维护状态机，同一时刻只跑 1 个巡检任务，页面之间串行。理由：MVP 演示并发无收益，串行更稳定、截图更可靠。
- **ADR-3 规则引擎完全独立于 AI**：规则层只产出 `RawIssue[]`，AI 层是**可选的增强步骤**。AI 关闭/失败时，巡检与结果展示必须 100% 可用（对应文档"必须保证"条款）。
- **ADR-4 浏览器实例复用 + 每任务独立 Context**：一个 `Browser` 常驻，每个巡检任务 `newContext()`（登录态隔离），任务结束关闭 Context。避免反复启动浏览器。
- **ADR-5 密码加密存储**：AES-256-GCM，密钥来自 `CONFIG_SECRET` 环境变量，DB 不存明文。
- **ADR-6 前端轮询进度，不用 SSE/WebSocket**：1.5s 轮询 `/progress`，实现最简单、最不易出问题。

### 2.3 运行时结构

```
Vue SPA (5173 dev / 静态托管)
        │  /api/*
        ▼
Fastify (3001)
  ├── routes/  ── Zod 校验 ──► 业务模块
  ├── inspector/ (Playwright) ──► Edge
  ├── rules/     (纯函数，可单测)
  ├── ai/        (OpenAI 兼容 HTTP)
  └── db/ (better-sqlite3) + storage/ (文件)
```

---

## 3. 项目目录结构

```
F:\AI\UIInspectorAI\
├── package.json                 # npm workspaces 根，统一脚本
├── tsconfig.base.json
├── .env.example                 # 环境变量样例（不含真实密钥）
├── .gitignore
├── README.md
├── docs/
│   ├── architecture.md          # 本文
│   ├── implementation.md        # 实施计划
│   ├── progress.md              # 开发进度
│   └── acceptance.md            # 验收标准
├── apps/
│   ├── server/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts               # 进程入口
│   │       ├── app.ts                 # Fastify 实例装配
│   │       ├── config.ts              # 环境变量 Zod 校验
│   │       ├── db/
│   │       │   ├── index.ts           # 连接与 PRAGMA
│   │       │   ├── migrate.ts         # 幂等建表
│   │       │   └── schema.sql
│   │       ├── routes/
│   │       │   ├── projects.ts
│   │       │   ├── inspections.ts
│   │       │   ├── issues.ts
│   │       │   ├── reports.ts
│   │       │   ├── stats.ts
│   │       │   └── files.ts
│   │       ├── modules/
│   │       │   ├── inspector/
│   │       │   │   ├── browser.ts     # 启动/关闭/Context 管理
│   │       │   │   ├── login.ts       # 登录策略
│   │       │   │   ├── collector.ts   # 截图/DOM/Console/Network/耗时
│   │       │   │   └── runner.ts      # 任务状态机（核心）
│   │       │   ├── rules/
│   │       │   │   ├── types.ts       # Rule / RawIssue 契约
│   │       │   │   ├── index.ts       # 注册表 + 执行器
│   │       │   │   ├── blankScreen.ts
│   │       │   │   ├── horizontalOverflow.ts
│   │       │   │   ├── elementOutOfViewport.ts
│   │       │   │   ├── elementOverlap.ts
│   │       │   │   ├── imageBroken.ts
│   │       │   │   ├── consoleError.ts
│   │       │   │   └── networkError.ts
│   │       │   └── ai/
│   │       │       ├── client.ts      # OpenAI 兼容封装
│   │       │       ├── prompt.ts      # Prompt 模板
│   │       │       ├── schema.ts      # Diagnosis Zod
│   │       │       └── diagnose.ts    # 编排/超时/重试/降级
│   │       └── lib/
│   │           ├── logger.ts
│   │           ├── storage.ts         # 文件路径与读写
│   │           ├── security.ts        # 域名白名单/SSRF 防护
│   │           ├── redact.ts          # 脱敏
│   │           ├── crypto.ts          # 密码加解密
│   │           ├── errors.ts          # 统一错误类型
│   │           └── summary.ts         # DOM/日志摘要与截断
│   └── web/
│       ├── package.json
│       ├── vite.config.ts             # /api 代理到 3001
│       └── src/
│           ├── main.ts
│           ├── App.vue
│           ├── router/index.ts
│           ├── stores/                # project / inspection
│           ├── api/                   # axios 封装与接口函数
│           ├── components/
│           │   ├── SeverityTag.vue
│           │   ├── StatusTag.vue
│           │   ├── StatsCard.vue
│           │   ├── ScreenshotViewer.vue   # 截图 + bbox 标注
│           │   └── EvidencePanel.vue      # Console/Network 证据
│           └── views/
│               ├── Overview.vue
│               ├── Projects.vue
│               ├── ProjectEdit.vue
│               ├── Inspections.vue
│               ├── InspectionDetail.vue
│               ├── Issues.vue
│               ├── IssueDetail.vue
│               └── Report.vue
├── packages/
│   └── shared/
│       ├── package.json
│       └── src/
│           ├── index.ts
│           ├── types.ts          # 实体类型（从 Zod 推导）
│           ├── schema.ts         # 所有 Zod Schema（前后端共用）
│           └── constants.ts      # 严重级别/规则 ID/状态枚举
├── seed/
│   └── mock-site/                # 阶段 6 演示用被巡检站点（5 个页面，注入 7 类缺陷）
│       ├── server.mjs
│       └── pages/
├── storage/                      # 运行期产物（.gitignore）
│   ├── screenshots/{inspectionId}/{pageResultId}.png
│   ├── snapshots/{inspectionId}/{pageResultId}.html
│   └── reports/{inspectionId}.json
└── data/
    └── inspector.db              # SQLite 单文件
```

---

## 4. 模块划分

| 模块 | 职责 | 依赖 | 边界约束 |
|---|---|---|---|
| shared | Zod Schema、类型、常量 | 无 | 不得引入 Node/浏览器 API |
| config | 环境变量校验与默认值 | shared | 启动即校验，缺失必填项直接退出 |
| db | 建表、连接、简单迁移 | config | 只暴露 `getDb()`，业务层不写裸 SQL 拼接 |
| projects | 项目 CRUD、密码加密、路由列表校验 | db, security, crypto | 不直接操作文件存储 |
| security | URL 白名单、私网地址阻断、重定向复检 | — | 所有出站导航必须经过它 |
| inspector | 浏览器生命周期、登录、采集、任务状态机 | security, storage, db | **不包含任何规则判断** |
| rules | 纯检测逻辑，输入采集上下文，输出 RawIssue | shared | 不访问 DB、不访问网络、可单测 |
| ai | Prompt、调用、Schema 校验、降级 | rules 的输出结构 | **不阻塞巡检**，失败只写 `ai_status` |
| reports | 聚合页面结果 + 异常 + 诊断，生成报告 JSON | db, storage | 只读，不做检测 |
| files | 截图/快照静态访问 | storage | 路径白名单，防目录穿越 |
| web | 8 个页面、API 封装、可视化标注 | 全部 API | 不含业务判断逻辑 |

**核心原则：inspector 只采集，rules 只判断，ai 只解释，reports 只聚合。** 四者通过 `shared` 的结构化数据串联，便于并行开发且不会互相踩文件。

---

## 5. 核心数据模型

```sql
-- 项目
CREATE TABLE projects (
  id            TEXT PRIMARY KEY,           -- uuid
  name          TEXT NOT NULL,
  base_url      TEXT NOT NULL,
  login_url     TEXT,
  username      TEXT,
  password_enc  TEXT,                        -- AES-256-GCM，不存明文
  login_type    TEXT NOT NULL DEFAULT 'form',-- form | cookie | none
  login_config  TEXT,                        -- JSON: 选择器 / cookie
  routes        TEXT NOT NULL,              -- JSON: [{name,path}]
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- 巡检任务
CREATE TABLE inspections (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id),
  status        TEXT NOT NULL,               -- pending|running|success|partial|failed
  started_at    TEXT,
  finished_at   TEXT,
  total_pages   INTEGER DEFAULT 0,
  passed_pages  INTEGER DEFAULT 0,
  failed_pages  INTEGER DEFAULT 0,
  issue_count   INTEGER DEFAULT 0,
  high_count    INTEGER DEFAULT 0,
  error         TEXT,
  ai_enabled    INTEGER DEFAULT 1
);

-- 单页采集结果
CREATE TABLE page_results (
  id            TEXT PRIMARY KEY,
  inspection_id TEXT NOT NULL REFERENCES inspections(id),
  url           TEXT NOT NULL,
  route_name    TEXT,
  status        TEXT NOT NULL,               -- success|failed
  http_status   INTEGER,
  load_ms       INTEGER,
  screenshot    TEXT,                        -- 相对路径
  snapshot      TEXT,                        -- DOM 快照相对路径
  console_log   TEXT,                        -- JSON（已截断）
  network_log   TEXT,                        -- JSON（已截断）
  dom_summary   TEXT,                        -- JSON 摘要
  error         TEXT
);

-- 异常
CREATE TABLE issues (
  id             TEXT PRIMARY KEY,
  inspection_id  TEXT NOT NULL REFERENCES inspections(id),
  page_result_id TEXT NOT NULL REFERENCES page_results(id),
  project_id     TEXT NOT NULL,
  url            TEXT NOT NULL,
  rule_id        TEXT NOT NULL,
  type           TEXT NOT NULL,              -- blank|overflow|...
  severity       TEXT NOT NULL,              -- high|medium|low
  title          TEXT NOT NULL,
  description    TEXT NOT NULL,
  selector       TEXT,
  bbox           TEXT,                        -- JSON {x,y,width,height}
  evidence       TEXT,                        -- JSON 原始证据
  ai_status      TEXT NOT NULL DEFAULT 'none' -- none|pending|done|failed|skipped
);

-- AI 诊断
CREATE TABLE diagnoses (
  id           TEXT PRIMARY KEY,
  issue_id     TEXT NOT NULL REFERENCES issues(id),
  is_issue     INTEGER NOT NULL,
  severity     TEXT NOT NULL,
  category     TEXT NOT NULL,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL,
  root_cause   TEXT,
  suggestion   TEXT,
  confidence   REAL,
  model        TEXT,
  latency_ms   INTEGER,
  raw          TEXT,
  created_at   TEXT NOT NULL
);
```

索引：`issues(inspection_id)`、`issues(project_id, severity)`、`page_results(inspection_id)`、`inspections(project_id, started_at DESC)`。

---

## 6. 核心 API 设计

统一响应包：成功 `{ ok: true, data }`，失败 `{ ok: false, error: { code, message, details? } }`。所有请求体/查询参数用 Zod 校验，失败返回 400 + 字段级 details。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查（DB + Playwright 可用性） |
| GET | `/api/stats/overview` | 首页概览：项目数、任务数、异常数、高危数、最近 5 条巡检 |
| GET | `/api/projects` | 项目列表（含最近一次巡检状态） |
| POST | `/api/projects` | 新建项目（密码加密入库） |
| GET | `/api/projects/:id` | 项目详情（密码字段脱敏为 `***`） |
| PUT | `/api/projects/:id` | 更新项目 |
| DELETE | `/api/projects/:id` | 删除项目 |
| POST | `/api/projects/:id/validate` | 预检：URL 可达性 + 登录是否成功（提前暴露配置错误） |
| POST | `/api/projects/:id/inspections` | **发起巡检**，202 返回 `{ inspectionId }` |
| GET | `/api/inspections` | 巡检记录列表（按项目/状态过滤，分页） |
| GET | `/api/inspections/:id` | 任务详情（含页面级结果） |
| GET | `/api/inspections/:id/progress` | 进度轮询：状态、已完成/总页数、当前页面 |
| GET | `/api/inspections/:id/report` | 巡检报告聚合数据 |
| GET | `/api/inspections/:id/report/export` | 导出报告 JSON 文件 |
| GET | `/api/issues` | 异常列表（按 inspectionId/severity/type/项目过滤） |
| GET | `/api/issues/:id` | 异常详情（含证据、bbox、诊断） |
| POST | `/api/issues/:id/diagnose` | 手动触发/重跑 AI 诊断 |
| GET | `/api/files/screenshot/:pageResultId` | 截图文件流 |
| GET | `/api/files/snapshot/:pageResultId` | DOM 快照（text/plain） |

**契约要点**
1. 巡检是异步的：`POST /inspections` 立即返回 202，前端轮询 `/progress`。
2. `severity` 枚举：`high | medium | low`；`status` 枚举：`pending | running | success | partial | failed`。
3. 单页失败 → `page_results.status='failed'`，任务仍继续；只要有页面成功，任务状态为 `partial` 而非 `failed`。
4. 密码永不出现在任何 GET 响应中。

---

## 7. 关键技术风险及解决方案

| ID | 风险 | 等级 | 实测/依据 | 解决方案 |
|---|---|---|---|---|
| R1 | **无 DeepSeek API Key，AI 诊断无法验证** | 高 | 环境无任何 key；API 返回 401 | ① 规则引擎与 AI 解耦，无 key 时 `AI_ENABLED=false` 自动降级，全流程仍可用；② 请用户提供 key，写入 `.env`；③ 提供 `AI_PROVIDER=mock` 假诊断模式，便于无 key 演示与前端联调 |
| R2 | Chromium 下载慢/失败 | 中 | 已用 Edge 规避，启动 234ms | `channel:'msedge'`；README 备选 `npx playwright install chromium` |
| R3 | **元素重叠检测误判（已实测发现）** | 高 | 探针中 `elementFromPoint` 命中元素自身，`isSelf=true`，规则判定 false —— 该思路只能检"被谁盖住"，检不出"盖住别人" | 改为：① 两两 bbox 相交面积 / 较小元素面积 > 30%；② 排除父子/祖孙关系；③ 用 `elementsFromPoint` 取堆叠顺序，只对"视觉上层覆盖下层且下层文字可读区被遮"报告；④ 白名单溢出型浮层（tooltip/modal/菜单）；⑤ 一律标 `severity=medium` 且 `confidence` 偏低，交由 AI 复核；⑥ **通知/弹出类浮层（modal、drawer、notification、toast、popover、tooltip、dropdown、sidebar）覆盖内容不计入缺陷** —— 属业务流程预期交互（真实系统实测补充，见 progress.md 第 8、9 次汇报） |
| R4 | 网络规则误报 `net::ERR_ABORTED` | 中 | 探针中 `/api/login` 因页面跳转被中断，被记为请求失败 | 忽略 `ERR_ABORTED`、`ERR_ABORTED_BY_CLIENT`；仅对 `ERR_CONNECTION_*`/`ERR_NAME_NOT_RESOLVED`/`ERR_TIMED_OUT` 与非 2xx/3xx 状态码报告 |
| R5 | Console 与 Network 重复计数 | 中 | 一个 500 同时产生 console error 和 network 500 | 按 URL 去重：资源类 console 错误（Failed to load resource）只在 network 规则中报 |
| R6 | SPA 路由 `networkidle` 不可靠 | 中 | — | 等待策略：`domcontentloaded` + 主区域可见 selector（可配）+ 固定 800ms settle + 最长 15s 超时 |
| R7 | 白屏误判（骨架屏/加载中） | 中 | 探针白屏规则正确未误报 | 三重条件：正文文本 < N 字 **且** 可见块级元素 < M **且** 无 spinner/loading 类名 **且** 二次延迟复查仍为空 |
| R8 | 登录方式多样（SSO/验证码） | 高 | — | MVP 支持 `form`（选择器可配）与 `cookie`/`storageState` 注入；验证码/短信码明确列为**不支持**，配置时提示 |
| R9 | 私网/SSRF 越权访问 | 高 | — | `ALLOWED_HOSTS` 白名单 + 禁用私有网段（10/172.16/192.168/127/169.254）+ 每次重定向后复检 host |
| R10 | 密码泄露 | 高 | — | AES-256-GCM 加密存库，密钥仅环境变量；日志与响应全链路脱敏 |
| R11 | 截图体积膨胀 | 低 | 24KB/页实测 | 默认 viewport 截图；报告引用缩略图；保留 7 天清理脚本 |
| R12 | 长时间任务阻塞单进程 | 中 | — | 任务串行 + `mapLimit` 页级并发 1；每页硬超时 30s；进程级 `unhandledRejection` 兜底 |
| R13 | 报告页大数据渲染卡顿 | 低 | — | 异常列表分页，证据按需加载 |

---

## 8. 安全与合规约束落地

- 默认**只读巡检**：不自动点击删除/审批/支付类按钮，登录后仅 `goto` 导航。
- 目标域名白名单：`.env` 中 `ALLOWED_HOSTS=localhost,127.0.0.1,...`，为空则拒绝启动（防止演示环境被误用于扫外网）。
- 截图/日志脱敏：手机号、邮箱、身份证、`password`/`token`/`authorization` 字段按正则替换为 `***`。
- 所有采集产物仅存本地，不自动外发；AI 调用前对上下文做摘要与截断（DOM ≤ 4KB，console ≤ 20 条，network ≤ 20 条）。

---

## 9. 前端视觉规范（现代简约）

管理平台采用统一的轻量设计语言，全部通过 CSS 设计令牌驱动，集中在 `apps/web/src/styles.css`：

| 令牌 | 值 | 用途 |
|---|---|---|
| `--uiai-accent` | `#4f46e5` | 主色（按钮、链接、选中态） |
| `--uiai-bg` | `#f6f7f9` | 页面底色 |
| `--uiai-surface` | `#ffffff` | 卡片/侧栏底色 |
| `--uiai-border` | `#ebedf0` | 描边（替代重阴影） |
| `--uiai-text` / `-secondary` / `-tertiary` | `#111827` / `#6b7280` / `#9aa1ac` | 三级文本层次 |
| `--uiai-radius` | `12px` | 卡片圆角（输入/按钮 8px） |
| 状态色 | `#10b981` / `#f59e0b` / `#ef4444` | 成功 / 警告 / 危险 |

约定：
1. **用描边和留白分区，不用阴影堆叠**；卡片仅保留 1px 描边 + 极轻阴影。
2. 表格默认无外框，表头浅灰、行分隔线极细；卡片内表格贴合边缘。
3. 指标卡 = 图标胶囊 + 12.5px 灰色标签 + 26px 数字，避免彩色大色块。
4. Element Plus 通过覆写 `--el-*` 变量对齐，不逐组件写死颜色，便于后续换肤。
5. 响应式断点 1280px：指标卡两列、图表与表格单列。

---

## 10. 与文档要求的差异说明

| 文档要求 | 落地方式 | 说明 |
|---|---|---|
| Vue3 前端 | ✅ | 按指定栈 |
| Express 或 Fastify | ✅ Fastify | 文档允许二选一，理由见 2.1 |
| Playwright + Zod + SQLite | ✅ | SQLite 用 better-sqlite3 |
| 视觉模型分析截图 | ⚠️ 预留 | 默认关闭；仅在模型支持图像输入时启用（`VISION_ENABLED`），MVP 不阻塞 |
| ECharts | ✅ | 仅概览页统计图，不做过重可视化 |
| 多 Agent 并行 | ⚠️ 建议串行 | 见 implementation.md §7：当前环境可起子 Agent，但为避免「同一文件并发修改」，建议按阶段串行，主 Agent 逐个验收 |
