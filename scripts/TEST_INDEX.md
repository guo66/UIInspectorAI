# UI Inspector AI — 测试索引

状态：已登记导入前的现有用例与命令，新增用例按下方规则补充。

| 用途/覆盖风险 | 脚本位置 | 运行命令 | 环境与前置条件 |
|---|---|---|---|
| 规则引擎与 AI 层单元测试 | `apps/server/test/` | `npm run test` | 无需服务；Node >= 20.11 |
| 增强配置契约与校验矩阵单测（req#1 T2） | `apps/server/test/enhancement-config.test.ts` | `npm run test`（按文件名 `vitest run test/enhancement-config.test.ts`） | 无需服务；覆盖交互步骤/接口期望/视觉配置 Zod 矩阵、默认值与读库归一化 |
| 增强配置与基线 API 冒烟（req#1 T2） | `scripts/smoke-enhancement-config.mjs` | `SMOKE_BASE=http://<后端> [MOCK_BASE=http://<靶站>] [SMOKE_DB_FILE=<sqlite绝对路径>] node scripts/smoke-enhancement-config.mjs` | 后端已启动；`SMOKE_BASE` 必填。提供 `MOCK_BASE` 时执行真实巡检 + 基线人工覆盖/幂等/跨项目拒绝/删除全流程；`SMOKE_DB_FILE` 缺省按 `DATA_DIR`（默认 `./data`）推导，用于核对 `user_version=2` 与新列/新表。不得写死端口，工作区后端用 18001、靶站用 `MOCK_PORT`（默认 18003） |
| 三 workspace 类型检查 | — | `npm run typecheck` | 依赖已安装 |
| 前端生产构建 | `apps/web` | `npm run build` | 依赖已安装 |
| 阶段 1 接口验收 | `scripts/smoke-stage1.mjs` | `node scripts/smoke-stage1.mjs` | 后端已启动 |
| 阶段 2 巡检验收 | `scripts/smoke-stage2.mjs` | `node scripts/smoke-stage2.mjs` | 后端与演示靶站已启动 |
| 阶段 3 规则验收 | `scripts/smoke-stage3.mjs` | `node scripts/smoke-stage3.mjs` | 后端与演示靶站已启动 |
| 阶段 4 AI 诊断链路 | `scripts/smoke-stage4.mjs` | `node scripts/smoke-stage4.mjs` | 后端已启动，默认 mock 诊断 |
| 阶段 4 AI 降级验收 | `scripts/smoke-stage4-degrade.mjs` | `node scripts/smoke-stage4-degrade.mjs` | 以无效 Key 启动独立 3002 实例 |
| 阶段 4 真实 Key 诊断 | `scripts/smoke-stage4-real.mjs` | `node scripts/smoke-stage4-real.mjs` | 配置真实 AI Key，无 Key 自动跳过 |
| 阶段 5 统计/报告/导出 | `scripts/smoke-stage5.mjs` | `node scripts/smoke-stage5.mjs` | 后端已启动且有巡检数据 |
| 真实内网系统接入验收 | `scripts/smoke-real-system.mjs` | `node scripts/smoke-real-system.mjs` | 用户授权、白名单与测试账号已配置 |
| 稳定性重复执行 | `scripts/stability-3x.mjs` | `node scripts/stability-3x.mjs` | 后端与靶站已启动 |
| 真实系统复跑 | `scripts/rerun-real-system.mjs` | `node scripts/rerun-real-system.mjs` | 同真实系统验收前置条件 |
| 演示数据准备 | `scripts/seed-demo.mjs` | `node scripts/seed-demo.mjs` | 后端已启动；会创建项目并发起巡检 |
| 数据清理 | `scripts/reset-data.mjs` | `node scripts/reset-data.mjs [--all]` | 先确认数据归属；`--all` 连项目一起清 |

新增、修改、执行测试前先读本索引及 [用例说明模板](TEST_CASE.md)。必要的可复用脚本存入 scripts；新增或调整脚本同步用途、命令、环境、前置条件与覆盖风险。缺陷修复补对应回归验证，测试规模与变更风险匹配。

本索引随源码纳入 Git，维护可复用用例的执行方法。实际执行的提交 ID、环境、命令、结果和证据记录到项目主目录 reports/tests/，并在报告索引及任务记录交付；分别标记通过、失败、受阻、未验证。项目主目录使用引擎注入的绝对路径。

工作区端口及数据目录由引擎配置并注入当前项目 JSON。测试前按 [工程约定](../docs/engineering/ENGINEERING.md)核对测试身份和环境，测试后记录验证结果、数据归属与风险。
