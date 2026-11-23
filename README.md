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
packages/shared  Zod Schema / 类型 / 常量（前后端共用）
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
在项目的 `loginConfig` 里配置 `postLoginClicks`（最多 5 步，按顺序点击）：

```json
{
  "usernameSelector": "#mobile",
  "passwordSelector": "#password",
  "submitSelector": "button.ant-btn-primary",
  "postLoginClicks": ["text=2.5.1机构", "button.ant-btn-primary:has-text(\"确\")"],
  "successSelector": "text=工作台"
}
```

**2. hash 路由页面（`/login#/workpanel`）**
页面的路径名恒为 `/login`，无法用"是否离开登录页"判断登录成功，需改用 `successSelector`。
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
| `npm run typecheck` | 三个 workspace 的类型检查 |
| `npm run build` | 构建前端生产包 |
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
| `node scripts/seed-demo.mjs` | 准备演示数据（创建一个项目并跑完整巡检） |
| `node scripts/reset-data.mjs [--all]` | 清理巡检数据与产物（`--all` 连项目一起清） |
| `npm run test` | 规则引擎 + AI 层单元测试（Vitest） |

## 关键配置（`.env`）

| 变量 | 说明 |
|---|---|
| `ALLOWED_HOSTS` | **必填**，可巡检域名白名单（逗号分隔）。非白名单一律拒绝 |
| `CONFIG_SECRET` | 项目密码加密密钥（AES-256-GCM），生产必须替换 |
| `AI_ENABLED` | 关闭后巡检与规则检测照常运行 |
| `AI_PROVIDER` | `mock` / `deepseek` / `openai`（后两者为 OpenAI 兼容接口） |
| `AI_API_KEY` | AI 密钥，为空时诊断自动降级，不影响巡检 |
| `BROWSER_CHANNEL` | 默认 `msedge`；改为 `chromium` 需先 `npx playwright install chromium` |

## 设计约束

- 零侵入：不要求被巡检系统改源码、不新增其后端功能。
- 默认只读巡检：不自动点击删除 / 审批 / 支付等危险操作。
- AI 可选：AI 不可用时基础巡检与规则检测必须完整可用。
- 密码不落明文：仅加密存储，接口只返回 `hasPassword`。

详细设计与分期计划见 [`docs/architecture.md`](docs/architecture.md) 与 [`docs/implementation.md`](docs/implementation.md)。
