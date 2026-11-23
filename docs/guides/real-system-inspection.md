# 真实系统接入巡检指南

适用：把内网真实业务系统（心吉康平台，hash 路由）接入本平台的只读巡检，用于产出自动巡检基线与提效对照证据。设计依据见 [req#4 真实系统 8 页对照巡检](../design/req-04-real-system-baseline.md)。

## 1 适用范围与只读边界

- 只做页面导航与首屏渲染采集：截图、DOM 摘要、Console、Network、规则命中。
- 不配置交互步骤（`interactionConfig.steps` 为空、`submitEnabled=false`），不点击新增/保存/删除/导出/停用类控件，不提交业务表单，不打开需要具体数据 ID 的详情/编辑页。
- 唯一例外是登录流程（账号密码 → 选择机构 → 确认），属会话建立，不是业务写操作。
- 不在真实系统上新建/修改任何数据。

## 2 前置条件

| 项 | 要求 |
| --- | --- |
| 网络 | 执行机可访问真实系统（`https://<内网主机>:<端口>`）；先用 `curl -I` 确认握手与状态码 |
| 账号 | 只读测试身份，具备 8 个目标页面的菜单可见权限 |
| 机构 | 登录后需选择机构时，机构名通过 `REAL_ORG` 注入（不写入仓库与文档） |
| 后端 | 一个可用的平台后端实例；本机独占窗口，跑完释放，不留长驻进程 |
| 白名单 | **必须**让 `ALLOWED_HOSTS` 包含真实系统主机名：`apps/server/src/config.ts` 默认仅 `127.0.0.1,localhost`，`apps/server/src/lib/security.ts` 对不在白名单的私网地址直接 403 并提示配置 `ALLOWED_HOSTS`。通过 `.env` 或启动环境变量追加，不要改代码默认值 |
| 证书 | 若为自签证书：后端 Playwright 已启用 `ignoreHTTPSErrors`；如需显式信任内部 CA，可设置 `NODE_EXTRA_CA_CERTS`。证书/握手错误不得判为“页面不可达”，需在证据中单列原因 |
| AI | 默认关闭（`REAL_AI_ENABLED` 未设置即为关），避免页面文本与 Console 内容发往外部模型；需要 AI 证据时用脱敏样本单列 |

## 3 环境变量清单

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `SMOKE_BASE` | 是 | 平台后端根地址，如 `http://<后端主机>:<后端端口>` |
| `REAL_BASE` | 是 | 真实系统根地址，形如 `https://<内网主机>:<端口>`；脚本会去掉末尾斜杠，不写入仓库 |
| `REAL_USER` / `REAL_PASS` | 二选一组合 | 只读账号与密码；兼容旧名 `SMOKE_USER` / `SMOKE_PASS` |
| `REAL_USER_REF` | 二选一组合 | 指向**仓库之外**的 JSON 文件：`{"user":"...","pass":"..."}`。优先于 `REAL_USER`/`REAL_PASS`，适合避免写进 shell 历史 |
| `REAL_ORG` | 否 | 登录后选择的机构名；提供时脚本会重放“选择机构 + 确认”两次点击 |
| `REAL_AI_ENABLED` | 否 | `1` 时启用 AI 诊断（默认关闭） |
| `REAL_PROJECT_NAME` | 否 | 项目名，默认 `心吉康心血管健康综合管理平台（真实系统）` |
| `REAL_USERNAME_SELECTOR` / `REAL_PASSWORD_SELECTOR` / `REAL_SUBMIT_SELECTOR` / `REAL_SUCCESS_SELECTOR` | 否 | 覆盖登录选择器与登录成功判据的常量模板 |

规则：`SMOKE_BASE`、`REAL_BASE` 与凭据任一缺失，脚本立刻以退出码 2 结束，**不会**回退到任何内置地址或账号；所有日志对主机与凭据值做掩码，不打印取值。

## 4 运行命令

单页（工作台，9 项断言，用于接入自检）：

```sh
SMOKE_BASE=http://<后端主机>:<后端端口> \
REAL_BASE=https://<内网主机>:<端口> \
REAL_USER_REF=/path/outside/repo/real-cred.json \
REAL_ORG=<机构名> \
node scripts/smoke-real-system.mjs
```

8 页全量（stdout 输出 JSON，过程日志写 stderr）：

```sh
SMOKE_BASE=http://<后端主机>:<后端端口> \
REAL_BASE=https://<内网主机>:<端口> \
REAL_USER_REF=/path/outside/repo/real-cred.json \
REAL_ORG=<机构名> \
node scripts/real-system-8pages.mjs --out reports/tests/req-4-real-system-baseline/evidence/run-<时间戳>.json
```

子集（例如只跑两页）：

```sh
node scripts/real-system-8pages.mjs --pages 工作台,患者档案
```

`--pages` 为子集时使用独立项目（名称后缀「子集：…」），不会改动 8 页主项目的 routes；`--out` 只允许写入 `reports/` 下（证据不入 Git）。

## 5 登录流程、判据与 hash 路由

- 登录两步：填写账号密码 → 提交 → 若设置 `REAL_ORG` 则点击该机构 → 点击确认按钮；`successSelector` 判定是否进入系统（模板默认 `text=工作台`）。
- 模板常量（`scripts/lib/real-system-env.mjs`）：`#mobile` / `#password` / `button.ant-btn-primary` / `button.ant-btn-primary:has-text("确")` / `text=工作台`，均可用 `REAL_*_SELECTOR` 覆盖。
- 路由写法：真实系统为 hash 路由，页面路径统一写成 `/login#<路由>`，例如工作台 `/login#/workpanel`。项目 `baseUrl` 只写根地址，不拼路由。
- 8 页清单（名称 / routePath）：

| 页面 | routePath |
| --- | --- |
| 工作台 | `/login#/workpanel` |
| 患者档案 | `/login#/patientarchieve` |
| 随访患者管理 | `/login#/visitpatientmanage` |
| 随访项目 | `/login#/visitproject` |
| 筛查项目 | `/login#/screeningproject` |
| 设备列表 | `/login#/device` |
| 机构管理 | `/login#/organization` |
| 用户管理 | `/login#/usermanage` |

## 6 不可达页面与替换规则

判定不可达：登录态正常但出现导航超时、`httpStatus >= 400`、或首屏无实质内容（`domSummary.nodeCount < 50` 或正文 < 80 字），且重放机构选择后仍失败。

替换候选（同域只读列表页，按序取用，取满即止）：`/surveymanage`、`/screeningpatientmanage`、`/role`、`/department`、`/operatorlog`、`/weeklyreport`、`/reportview`、`/welcome`。

记录格式（写入证据表）：原页、替换页、原因、证据路径。实际覆盖不得少于 6 页；不足 6 页时任务标受阻并升级，不得用重复访问同一页凑数。

## 7 脱敏与证据存放

- 报告、节点、消息与对外材料：不出现真实主机名、端口、机构名、账号、Cookie/Token、`password_enc` 密文片段。
- 业务数据：文本级沿用后端 `redact.ts`（凭据字段、手机号、身份证、邮箱）；截图级按 R2 的遮罩规则产出**脱敏副本**，原图仅内部留存。
- 证据位置：`reports/tests/<版本或需求目录>/`（`reports/.gitignore` 为 `*`，不入 Git）；平台 `storage/` 里的原始截图属内部数据，不对外交付。

> 说明：`seed/mock-site`（演示靶站）代码中的 `demo123` 是其自带的公开演示账号，仅用于靶站自测，不属真实系统凭据；真实系统凭据只经环境变量或仓外引用（`REAL_USER_REF`）注入，不进入仓库、报告与节点。

## 8 失败分类与处理

脚本会把导航/登录错误归为三类并在输出里打印 `失败分类：<标签>（<kind>）— <提示>`（8 页脚本写 stderr 与 JSON 的 `errorKind`），便于把“环境问题”和“被测系统问题”分开：

| 分类 | `kind` | 典型错误文本 | 判读与处理 |
| --- | --- | --- | --- |
| 证书/握手失败 | `cert` | `ERR_CERT_*`、`SSL`、`TLS`、`handshake`、`ERR_BAD_SSL` | 自签证书环境：确认后端 `ignoreHTTPSErrors` 生效；需要显式信任内部 CA 时设 `NODE_EXTRA_CA_CERTS`。**不得**把这类错误写成“页面不可达” |
| 网络不可达 | `unreachable` | `ECONNREFUSED`、`ENOTFOUND`、`ETIMEDOUT`、`ERR_NAME_NOT_RESOLVED`、`goto: Timeout` | 核对主机/端口、内网可达性；若后端返回 403 且提示 host 不在白名单，按第 2 节补 `ALLOWED_HOSTS`（`.env` 注入） |
| 登录判据未满足 | `login` | `自动登录失败`、`successSelector`、`waitForSelector`、`postLoginClicks`、机构选择 | 核对 `REAL_ORG` 与选择器模板、账号权限；必要时用 `REAL_SUCCESS_SELECTOR` 覆盖 |
| 其他 | `unknown` | 其余 | 看掩码后的错误原文与后端日志 |

常见现象与处理：

| 现象 | 可能原因 | 处理 |
| --- | --- | --- |
| 退出码 2 且提示缺少 `REAL_*` | 环境未注入 | 按第 3 节补齐变量；确认没有名为空的变量占位 |
| 巡检首轮 `failed` 且 0 页面 | 新实例冷启动（浏览器/登录态未预热） | 先跑一轮丢弃，再正式跑；该现象已登记为已知项 |
| 所有页 0 命中但页面空白 | 登录未进入系统（`successSelector` 未命中）或机构未选 | 看 `失败分类=登录判据未满足`，核对 `REAL_ORG` 与选择器 |
| 页面 403 / “host 不在白名单” | `ALLOWED_HOSTS` 未包含真实主机 | 追加主机名后重启后端；不要改代码默认值 |
| 个别页无内容 | 该身份菜单权限不足 | 按第 6 节替换并记录，最终覆盖 ≥ 6 页 |
| 命中大量第三方脚本错误 | 真实系统噪声（埋点、favicon、扩展） | 按“真实缺陷 / 规则误报 / 噪声”分诊，不改规则主线 |

## 9 已知限制

1. 历史提交中曾存在明文账号密码（首次导入提交），本轮只治理工作树与后续提交；是否轮换该测试账号密码由用户决定。
2. 登录耗时未由 API 单独暴露，单轮总耗时取自 `inspection.startedAt/finishedAt`，逐页耗时为复合就绪耗时（导航 + `networkidle` ≤5s + 稳定等待 + XHR/fetch 响应体结算 ≤2s），与人工走查口径不同，比率只能标“同口径近似”。
3. AI 诊断默认关闭；启用后页面文本会发往外部模型，需先确认合规口径。
4. 视觉比对在无基线时自动 `skipped`，不影响页面结果。
