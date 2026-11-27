# UI Inspector AI — UI 规范

版本：2.1（2026-11-27，在 2.0 定稿基础上新增项目配置独立页）。状态：七个主视图（概览、项目管理、巡检任务、巡检结果、异常列表、巡检报告、报告列表）与项目新增/编辑页、全局壳层均已按本规范实现并通过断言；Element Plus 残留审计 20/20 项通过、对比度实测全部达标（见「对比度实测」）。维护者：前端开发；审查：审查员。设计依据：[req#2 UI 重设计](../design/req-02-ui-redesign.md)、[req#3 UI 承接](../design/req-03-ui-continuation.md)。

本规范随 Git 管理，定义界面视觉、组件状态和响应规则。方案比较与决策依据见 [设计索引](../design/README.md)，技术栈与运行方式见 [工程约定](../engineering/ENGINEERING.md)。1.0 时代的令牌更名对照见本文末「版本与例外」。

## 项目采用情况

| 项目 | 初始约定 | 项目实际值与依据 |
| --- | --- | --- |
| 适用界面 | Web 管理与业务界面 | `apps/web` 管理平台：概览、项目管理、巡检任务、巡检详情、异常列表、巡检报告、报告列表 |
| 品牌与组件库 | 简洁浅色基线，复用项目已有组件 | Element Plus（Vue 3）+ ECharts；只在 `apps/web/src/styles.css` 覆写主题层，不引入第二套组件库 |
| 样式入口 | 统一维护设计变量与公共组件样式 | `apps/web/src/styles.css`：`:root` 的 `--uiai-*` 设计令牌 → `--el-*` 变量覆盖 → 公共组件样式；页面 `<style>` 只引用令牌 |
| 共享组件 | 三态与页面骨架 | `apps/web/src/components/`：`EmptyState.vue`、`LoadingState.vue`、`ErrorState.vue` |
| 主题与设备 | 浅色、桌面及窄屏 | 浅色主题；桌面优先（内容最大宽 1560px）；响应式三档 1440 / 768 / 390 |

## 设计令牌

### 颜色

颜色只允许引用令牌；页面样式中不写十六进制色值。对比度为按令牌实测值（方法见「对比度实测」）。

| 令牌 | 值 | 用途 | 白底对比度 |
| --- | --- | --- | --- |
| `--uiai-primary` | `#2e4a6b` | 主操作、链接、选中、焦点、图表主系列 | 9.10:1 |
| `--uiai-primary-hover` | `#263d59` | 悬停 | 11.09:1 |
| `--uiai-primary-active` | `#1f3149` | 按下 | — |
| `--uiai-primary-subtle` | `#edf1f6` | 选中底色、轻量强调（主色文字在其上 8.02:1） | — |
| `--uiai-primary-subtle-hover` | `#e2e9f2` | 选中项悬停 | — |
| `--uiai-bg` | `#f6f7f9` | 页面背景 | — |
| `--uiai-surface` | `#ffffff` | 卡片、面板、弹窗、抽屉 | — |
| `--uiai-surface-subtle` | `#fafbfc` | 表头、只读区、代码块底 | — |
| `--uiai-row-hover` | `#f8f9fb` | 表格行悬停 | — |
| `--uiai-border` | `#e4e7ec` | 卡片边界、内容分隔 | — |
| `--uiai-border-soft` | `#eef1f5` | 表格行分隔 | — |
| `--uiai-border-control` | `#8a94a3` | 输入、选择、单选、复选边界 | 3.07:1 |
| `--uiai-text` | `#101828` | 正文标题与数值 | 17.75:1 |
| `--uiai-text-2` | `#475467` | 次级文字、表格内容 | 7.69:1 |
| `--uiai-text-3` | `#667085` | 辅助说明、表头、元信息（页面底色上 4.64:1） | 4.97:1 |
| `--uiai-text-disabled` | `#98a2b3` | 仅禁用态，不用于可读信息 | 2.58:1（禁用态例外） |
| `--uiai-success` / `-bg` / `-border` | `#067647` / `#ecfdf3` / `#abefc6` | 成功状态 | 5.40:1（文字在底色上） |
| `--uiai-warning` / `-bg` / `-border` | `#b54708` / `#fffaeb` / `#fedf89` | 警告状态 | 5.20:1 |
| `--uiai-danger` / `-bg` / `-border` | `#b42318` / `#fef3f2` / `#fecdca` | 错误、高危 | 6.05:1 |
| `--uiai-info` / `-bg` / `-border` | `#475467` / `#f2f4f7` / `#e4e7ec` | 中性标签、排队中 | 6.98:1 |
| `--uiai-chart-grid` | `#eaecf0` | 图表网格与坐标轴 | — |
| `--uiai-focus-ring` | `0 0 0 3px rgba(46, 74, 107, 0.18)` | 键盘焦点环 | — |

图表：单系列使用 `--uiai-primary`；严重度分布使用图表专用低饱和色板 `--uiai-chart-high` / `--uiai-chart-medium` / `--uiai-chart-low`（由语义色与表面色混合降饱和，仅用于环形图、图例圆点与严重度图形）。语义令牌 `--uiai-danger` / `--uiai-warning` / `--uiai-info` 保持高可信度取值，继续用于状态标签、告警底与文字，两者不得互相替代。图表颜色在运行时通过 `getComputedStyle` 读取令牌，不在脚本中写死色值。不引入暗色、渐变与发光效果。

### 字体

| 令牌（简写） | 值 | 用途 |
| --- | --- | --- |
| `--uiai-font-display` | `600 28px / 36px` | 页面标题（每页唯一 `h1`） |
| `--uiai-font-kpi` | `600 34px / 40px` | 备用档（预留，T1 未使用）；概览 KPI 数值复用 display 档 28px、行高 34px，配合 `font-variant-numeric: tabular-nums` |
| `--uiai-font-title` | `600 16px / 24px` | 卡片标题、区块标题、弹窗与抽屉标题 |
| `--uiai-font-body` | `400 14px / 22px` | 正文、表格内容、表单 |
| `--uiai-font-caption` | `400 13px / 20px` | 表头、辅助说明、时间、元信息 |
| `--uiai-font-mono` | `400 13px / 20px`（`ui-monospace` 栈） | 地址、选择器、ID |

按属性拆分的别名（`--uiai-font-{display,title,body,caption}-size`、`-line`、`--uiai-font-weight-{regular,medium,semibold}`）供组件按单一属性引用。字号只有上述四档；不使用 11px/12px/12.5px 等信息性字号。`--el-font-size-base` 为 14px。

### 间距、圆角、阴影、动效

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--uiai-space-1`…`-6` | 4 / 8 / 12 / 16 / 24 / 32 | 唯一间距刻度；页面内边距 24 32，卡片内边距 24，栅格间距 24（768–1199 为 16） |
| `--uiai-radius-xs` / `-sm` / `-md` / `-lg` / `-round` | 4 / 6 / 10 / 14 / 999 | 标签 / 按钮输入 / 卡片 / 弹窗抽屉 / 全圆 |
| `--uiai-shadow-sm` / `-md` / `-overlay` | `0 1px 2px` / `0 4px 12px` / `0 12px 32px`（`rgba(16,24,40,…)`） | 卡片 / 悬停浮层 / 弹窗抽屉 |
| `--uiai-motion-fast` / `-base` | 120ms / 160ms `cubic-bezier(.4,0,.2,1)` | 悬停 / 展开折叠；`prefers-reduced-motion: reduce` 时取消位移与淡入 |
| `--uiai-sidebar-width` / `-rail-width` / `--uiai-topbar-height` | 240px / 72px / 64px | 壳层尺寸 |

### Element Plus 变量覆盖（§4.4 清单勾选结果）

覆盖写在 `apps/web/src/styles.css` 的 `:root`；`node scripts/check-contrast.mjs` 之外的可核验方式为审查时逐项检索变量名。

| 组 | 变量 | 状态 |
| --- | --- | --- |
| 主色 | `--el-color-primary`、`-light-3/-5/-7/-8/-9`、`-dark-2` | 已覆盖 |
| 语义色 | `--el-color-success/warning/danger/error/info` 及各自 `-light-3/-5/-7/-8/-9`、`-dark-2` | 已覆盖（light 系列为白底混色） |
| 文本 | `--el-text-color-primary/regular/secondary/placeholder/disabled` | 已覆盖 |
| 边框 | `--el-border-color`、`-light`、`-lighter`、`-extra-light`、`-dark`、`-darker` | 已覆盖 |
| 填充 | `--el-fill-color`、`-light`、`-lighter`、`-extra-light`、`-dark`、`-blank` | 已覆盖 |
| 背景 | `--el-bg-color`、`-page`、`-overlay` | 已覆盖 |
| 圆角 | `--el-border-radius-base/small/round` | 已覆盖 |
| 字号与尺寸 | `--el-font-size-base/medium/small/extra-small/large`、`--el-component-size*` | 已覆盖 |
| 阴影 | `--el-box-shadow`、`-light`、`-lighter`、`-dark` | 已覆盖 |
| 禁用 | `--el-disabled-bg-color`、`-text-color`、`-border-color` | 已覆盖 |
| 链接 | `--el-link-text-color`、`--el-link-hover-text-color`、`--el-link-disabled-text-color` | 已覆盖 |
| 表格 | `--el-table-header-bg-color`、`-header-text-color`、`-border-color`、`-row-hover-bg-color`、`-current-row-bg-color`、`-text-color`、`-bg-color` | 已覆盖 |
| 分页 | `--el-pagination-button-bg-color`、`-hover-color`、`-text-color`、`-button-color` | 已覆盖 |
| 日期选择 | `--el-datepicker-inrange-bg-color`、`-inrange-hover-bg-color`、`-hover-text-color` | 已覆盖 |
| 遮罩 | `--el-mask-color`、`--el-mask-color-extra-light` | 已覆盖 |
| 空态 | `--el-empty-fill-color-0`…`-9` | 已覆盖（中性灰阶） |
| 消息与通知 | `--el-message-bg-color`、`-border-color`、`-text-color`、`--el-notification-*` | 已覆盖 |

## 组件状态

| 组件 | 基线 | 检查状态 |
| --- | --- | --- |
| 按钮 | 高 40px（小号 32px、大号 44px）、内边距 0 16px、圆角 6px、字重 500；主按钮纯主色无投影；文字链接用主色 | 默认、悬停、焦点、按下、禁用、加载（保持宽度） |
| 输入与选择 | 高 40px，边界 `--uiai-border-control`；聚焦 1px 主色 + 焦点环；错误态 danger 边框；标签与错误说明始终可见 | 空值、编辑、只读、禁用、校验失败、聚焦 |
| 表格 | 表头 44px、13px/500、`--uiai-text-3`、底色 `--uiai-surface-subtle`；行高 48px；行分隔 `--uiai-border-soft`；无斑马纹；悬停 `--uiai-row-hover`；选中 `--uiai-primary-subtle`；单元格内边距 16px | 加载（骨架行）、空数据、失败重试、悬停、选中 |
| 标签 | 高 24px、4px 圆角、13px；**一律浅底深字**：底色 `--uiai-<语义>-bg`、文字 `--uiai-<语义>`、边框 `--uiai-<语义>-border`；不使用高饱和实底反白与白底描边；`effect` 属性（`light`／`plain`／`dark`）不构成约束，计算样式一律归一为上述令牌；状态同时有文字，不单靠颜色 | 成功、警告、危险、中性、信息 |
| 弹窗与抽屉 | 圆角 14px、overlay 阴影、标题 16px/600、正文独立滚动；≤767px 近全屏（宽 100%、圆角 0） | 初始焦点、键盘操作、提交中、失败、关闭后焦点恢复 |
| 进度 | 高 8px、主色、全圆角；成功/失败用语义色 | 进行中、成功、失败 |
| 图表 | 网格 `--uiai-chart-grid`，标签 13px `--uiai-text-3`；无外挂扇区标签；单一图例；中心汇总 | 有数据、空数据（占位不塌陷） |
| 三态组件 | `EmptyState`（title/description/actionText/icon/dense）、`LoadingState`（骨架行、`aria-busy="true"`）、`ErrorState`（title/description/retry、重试按钮） | 空数据、加载、失败重试、局部反馈 |
| 列表工具条 | 位于表格卡片首行：左为计数说明（13px 三级文字、`tabular-nums`），右为筛选与操作（右对齐到内容边界）；≤767 计数独占一行、筛选与操作换行右对齐 | 默认、筛选后、加载中（按钮 loading）、窄屏换行 |
| 表单与抽屉分段 | 弹窗段标题 16px/600，段间 24px 上边距 + 1px `--uiai-border-soft` 分隔；抽屉段同上，正文区独立滚动 | 弹窗（基础信息／登录配置）、抽屉（摘要／证据／AI 诊断） |

表格空态通过 `el-table` 的 `#empty` 插槽渲染 `EmptyState`，不使用 `empty-text`；加载态用骨架行替代整表遮罩。

### 增强配置与证据展示（req#1 T7）

- 配置区沿用弹窗分段与表单标签规则，不新建第二套卡片：交互步骤用表格内编辑（选择器／页面／类型／期望信号／超时／步骤名，行尾删除），接口期望用浅底分组块（`--uiai-surface-subtle` + `--uiai-border` + `--uiai-radius-sm`），视觉阈值为数字输入。
- 提交开关默认关闭；开启后显示写操作风险提示（warning alert），提交类步骤才可选。
- 基线缩略图固定 92×54、圆角 `--uiai-radius-xs`、1px `--uiai-border`；图片 URL 必须附 `?v=<updatedAt>`。
- 服务端字段级错误统一渲染为弹窗顶部 error alert + `字段路径：原因` 列表，路径原样使用服务端 `path`（如 `interactionConfig.steps.0.selector`）。
- 证据块只在有对应 `evidence.kind` 时出现，其余情况保留原始 JSON 折叠；裁剪图缺失降级为文本，不用空白占位。

### 标签口径（严重度与状态）

严重度（高危／中危／低危）与状态（成功／部分成功／失败／执行中／排队中）标签统一「浅底深字」，底色只取语义令牌，不得使用高饱和实底反白：

| 语义 | 底色令牌 | 文字令牌 | 边框令牌 | 文字/底色对比度 |
| --- | --- | --- | --- | --- |
| 危险（高危／失败） | `--uiai-danger-bg` | `--uiai-danger` | `--uiai-danger-border` | 6.05:1 |
| 警告（中危／部分成功） | `--uiai-warning-bg` | `--uiai-warning` | `--uiai-warning-border` | 5.20:1 |
| 成功 | `--uiai-success-bg` | `--uiai-success` | `--uiai-success-border` | 5.40:1 |
| 中性（低危／类型／AI 未诊断） | `--uiai-info-bg` | `--uiai-info` | `--uiai-info-border` | 6.98:1 |
| 主色 | `--uiai-primary-subtle` | `--uiai-primary` | `--uiai-border-soft` | 8.02:1 |

映射在 `apps/web/src/styles.css` 的 `.el-tag.el-tag--<语义>` 组一次性声明，覆盖 Element Plus 的 `dark`／`plain` 变体，因此模板只表达语义、不表达底色深浅；`effect` 属性写 `light` 或 `plain` 均不改渲染，模板层不设约束（架构师 2026-11-23 裁定，见设计 §5.7「模板 effect 口径」），新代码统一写 `light` 仅为可读性。同处出现 hint 文字时，`.el-tag.inline-hint` 保留标签自身语义色。列表页严重度列仍用「色点 + 文字」（见 `.severity`），不使用标签。门禁断言见 `scripts/check-ui-rules.mjs` 第 ⑦ 组：页面内每个可见标签的底色、文字、边框必须等于上表令牌值。

## 响应式规则

| 宽度 | 侧栏 | 顶栏 | 栅格 | 表格 | 其他 |
| --- | --- | --- | --- | --- | --- |
| ≥1200（1440 主验收档） | 240px 常驻 | 64px，面包屑（只显示上级层级）+ 系统状态 | 12 列，间距 24 | 全列 | 图表容器最小高 280px |
| 768–1199 | 72px 图标栏（`aria-label` + `title`） | 64px | 12 列，间距 16；KPI 2 列、主区单列 | 隐藏次要列（地址／时间／类型等），保留主信息与操作；列表页按 `useCompactColumns`（≤1023）切换 | 弹窗宽 92vw |
| ≤767 | 抽屉（菜单按钮 44×44，焦点圈定，Esc 关闭） | 56px | 4 列单栏；KPI 1 列 | 容器内横向滚动（列表页仅「操作」列右固定；列数收敛到 3 时可直接完整适配），页面本身不横向滚动 | 弹窗近全屏；触控目标 ≥44px；图表高度 220px |

三档均要求 `document.documentElement.scrollWidth <= clientWidth`（无页面级横向滚动）。

## 页面范围

| 视图 | 状态 | 说明 |
| --- | --- | --- |
| 概览 `Overview.vue` | 已应用 2.0 | KPI 四卡（13px 标签 / 28px `tabular-nums` 数值 / 13px 上下文行 / 有对比数据时一行文字环比）；趋势只用文字表达，不保留迷你趋势柱与卡内装饰图标——口径为「全宽度不保留」（验收 6/9 与设计 §6.1，架构师 06803a8 定稿），三档实测图标数为 0；数值与上下文首行顶边对齐、环比行贴卡底（四卡卡底一致）；5:7 等高主区、环形图中心总数 + 单一图例、环境区内联状态项、三态接入；≤767 单列、卡间距 16px（req#3 R1 实测 16/16/16）。R1 复核证据：`reports/tests/req-3-ui-continuation/`（after 3 张、responsive 3 张、states 3 张，概览 1440/768/390） |
| 项目管理 `Projects.vue` / 项目编辑 `ProjectEdit.vue` | 已应用 2.1（独立配置页） | 列表页：唯一 `h1` 28px + 描述 + 主操作；表格卡片首行工具条（左计数、右刷新）；列为名称（主信息，紧屏 150px）／访问地址（mono 截断 + `title`，紧屏隐藏）／登录方式中性标签／巡检页面数／密码状态／最近巡检／操作（右固定，配置跳转 `/projects/:id/edit`）；空态含「新增项目」主操作。新增/编辑为独立页面 `/projects/new`、`/projects/:id/edit`：页头返回 + 标题 + 草稿版本标签，正文按编号分卡「1 基础信息／2 登录配置／3 巡检页面／4 高级设置（选填）／视觉基线（编辑态）」；标签 110px；巡检页面卡支持 Agent 自动发现、逐页「发现交互」、手动增删页面与启停，交互明细折叠展示（状态勾选、步骤文案、45 字内标签）；底部吸附操作条「取消／仅保存草稿／保存并应用」，新增态为「保存并进入配置」；登录选择器与多步登录收进「2 登录配置」：「机构名称」「登录成功文字」直接填写页面可见内容，选择器与登录后点击收进「更多登录设置（工程师）」折叠区；高级设置含接口结构期望与视觉比对；视觉基线沿用表格（92×54 缩略图、`imageUrl?v=<updatedAt>` 防缓存、选页覆盖）；服务端字段级校验失败时以顶部 toast 列出字段与原因，合法配置才落库 |
| 巡检任务 `Inspections.vue` | 已应用 2.0（req#3 R2） | 唯一 `h1` 28px；页头右侧项目选择 240px +「开始巡检」；进度卡为状态标签 + 已完成／总页数 + 当前页（13px）+ 8px 进度条；列为项目／状态／页面通过率（`7/8` + 56×4px 细进度条，100% 主色、部分成功 warning、0% danger）／异常·高危／开始时间（紧屏隐藏）／操作（右固定）；空态区分「尚未选择项目」（带「去新增项目」）与「还没有巡检记录」 |
| 异常列表 `Issues.vue` | 已应用 2.0（req#3 R2） | 唯一 `h1` 28px；筛选工具条移入表格卡片首行右对齐（严重度／类型／刷新）；严重度为「色点 + 文字」，AI 状态用语义标签；行标题与「查看」均可打开抽屉（720px，≤767 全宽），抽屉分「摘要／证据／AI 诊断」三段（段标题 16px、正文独立滚动）；两种空态：「暂无异常」与「没有符合条件的异常」（附「清除筛选」）；类型筛选覆盖 `ISSUE_TYPE_LABELS` 全部 12 类（含视觉变化／点击无响应／接口结构／表单提交）；抽屉证据区按 `evidence.kind` 分支：视觉差异列出聚类 bbox、差异占比与阈值、前 3 个聚类裁剪图（`/api/files/visual-diff/<pageResultId>/<index>`，缺图降级为文本）、交互证据显示四类信号（DOM 变化／网络请求／路由变化／可见反馈）、步骤结果与拒绝原因（取页面交互日志同 stepIndex 记录）、提交请求与可见反馈、接口结构显示命中字段表（路径／期望类型／实际）与响应预览；原始证据 JSON 收进折叠面板；紧屏隐藏类型／项目／页面／AI 诊断列，保留标题／严重度／操作 |
| 巡检详情 `InspectionDetail.vue` | 已应用 2.0（req#3 R3；2026-11-27 增补异常与失败信息） | 唯一 `h1`「巡检结果」+ 返回按钮 + 副标题（项目 · 开始 · 耗时）；页头操作区固定「查看报告」主按钮（有失败时并列「查看失败原因（N）」）；摘要为**一张卡片内 4 格分隔条**（状态／页面／异常／耗时，≤767 单列）；页面结果表用统一表格规范，按异常数降序排列（有异常的页面在前，同数保持采集顺序），列为页面／状态／异常类型／交互／路由／截图·失败原因／查看证据（末列），不再展示 HTTP 与加载耗时；路由列保留 pathname 与 hash 路由、去掉协议主机与查询参数；页面结果表首列为展开列，展开后显示该页交互步骤（编号、步骤名或选择器、结果标签、耗时或拒绝原因），未执行时说明「未配置／全局关闭／页面路径未匹配」；「交互」列显示 `已执行/总步数`；「异常类型」列取报告异常清单的类型（最多展示 2 个标签，danger 实底白字）；「查看证据」列打开该页异常证据抽屉（严重度/类型/标题/描述/选择器/截图/原始证据，可跳转异常详情）；失败行以「查看失败原因」入口打开失败原因弹窗（巡检级失败 + 页面级失败原因），弹窗底部可「查看巡检报告」；加载为骨架行、空态「本次巡检没有页面结果」、失败为可重试 ErrorState，巡检自身错误用页面级 danger alert |
| 巡检报告 `Report.vue` | 已应用 2.0（req#3 R3） | 唯一 `h1`「巡检报告」+ 返回 + 导出 JSON 主按钮 + 副标题；摘要条同详情页；文档式 **正文 8 列 + 右栏 4 列**（≤1199 单列），正文分节「页面巡检结果／异常清单（按严重度分组）／AI 诊断／附录·统计」，右栏「项目信息／时间／导出说明」；分节标题 16px + 13px 计数说明；长表在卡片内滚动，导出行为与内容不变 |
| 报告列表 `ReportList.vue` | 已应用 2.0（req#3 R3） | 唯一 `h1`「报告列表」（与报告详情「巡检报告」区分）；工具条在卡片首行（左计数、右刷新）；列为项目／状态／页面通过率（数字 + 细进度条）／异常／高危／开始时间／生成时间／操作（查看报告，右固定）；生成时间取巡检结束时间（报告于结束时生成，无独立生成时刻字段）；空态「暂无可查看报告」 |

壳层（侧栏、顶栏、面包屑、抽屉导航）与三态组件在本轮已全站生效。侧栏主导航为概览／项目管理／巡检任务／报告列表；异常列表不进入主导航，仍可从巡检报告「看证据」进入。七个视图均已落实唯一 `h1` 并由脚本强制断言（概览、项目管理、巡检任务、异常列表、巡检结果、巡检报告、报告列表）；`check-ui-rules` 路由表 `titleStrict` 全部为 true，其中 `/reports` 期望标题为「报告列表」、`/reports/:id` 为「巡检报告」，不再保留过渡判定。面包屑只表达上级层级，当前页名只由内容区 `h1` 承担（需求验收 2 / 范围 11①）：根页与列表页显示产品名 `UI Inspector AI`；巡检详情显示「巡检任务」；报告详情显示「报告列表」（列表页标题同为「巡检报告」，避免与详情标题重名）。

## 可访问性

- 语义结构：每页唯一 `h1`（`.page-title` 28px）；卡片标题用 `h2`；表格保留 `<table>` 语义；图标按钮提供 `aria-label`；顶栏状态点同时给出文字与 `aria-label`。
- 焦点：可见焦点环（`--uiai-focus-ring`），Tab 顺序符合阅读顺序；抽屉使用 Element Plus 焦点圈定并在 Esc 关闭；路由切换后焦点回到页面 `h1`。
- 对比度：正文与辅助文字 ≥4.5:1、控件边界 ≥3:1，实测值见下节。
- 状态不单靠颜色：严重度、成功/失败、AI 状态同时有文字说明。
- 动效尊重 `prefers-reduced-motion`。

## 对比度实测

方法：`node scripts/check-contrast.mjs` 从 `apps/web/src/styles.css` 的 `:root` 解析令牌取值（含 `var()` 引用），按 WCAG 2.1 相对亮度公式 `(L1+0.05)/(L2+0.05)` 计算；判定阈值正文/辅助文字 4.5:1、控件边界 3:1。T1 实测结果（2026-11-23，令牌提交见「实现与证据」）：

| 组合 | 前景 | 背景 | 实测 | 阈值 | 结果 |
| --- | --- | --- | --- | --- | --- |
| 正文标题与数值 / 卡片底色 | `--uiai-text` `#101828` | `--uiai-surface` `#ffffff` | 17.75:1 | 4.5:1 | 通过 |
| 次级文字 / 卡片底色 | `--uiai-text-2` `#475467` | `--uiai-surface` `#ffffff` | 7.69:1 | 4.5:1 | 通过 |
| 辅助说明与表头 / 卡片底色 | `--uiai-text-3` `#667085` | `--uiai-surface` `#ffffff` | 4.97:1 | 4.5:1 | 通过 |
| 辅助说明 / 页面底色 | `--uiai-text-3` `#667085` | `--uiai-bg` `#f6f7f9` | 4.64:1 | 4.5:1 | 通过 |
| 表头文字 / 表头底色 | `--uiai-text-3` `#667085` | `--uiai-surface-subtle` `#fafbfc` | 4.80:1 | 4.5:1 | 通过 |
| 链接与主色文字 / 卡片底色 | `--uiai-primary` `#2e4a6b` | `--uiai-surface` `#ffffff` | 9.10:1 | 4.5:1 | 通过 |
| 选中菜单文字 / 选中底色 | `--uiai-primary` `#2e4a6b` | `--uiai-primary-subtle` `#edf1f6` | 8.02:1 | 4.5:1 | 通过 |
| 主按钮文字 / 主色底 | `--uiai-surface` `#ffffff` | `--uiai-primary` `#2e4a6b` | 9.10:1 | 4.5:1 | 通过 |
| 主按钮文字 / 悬停底色 | `--uiai-surface` `#ffffff` | `--uiai-primary-hover` `#263d59` | 11.09:1 | 4.5:1 | 通过 |
| 成功标签文字 / 标签底色 | `--uiai-success` `#067647` | `--uiai-success-bg` `#ecfdf3` | 5.40:1 | 4.5:1 | 通过 |
| 警告标签文字 / 标签底色 | `--uiai-warning` `#b54708` | `--uiai-warning-bg` `#fffaeb` | 5.20:1 | 4.5:1 | 通过 |
| 危险标签文字 / 标签底色 | `--uiai-danger` `#b42318` | `--uiai-danger-bg` `#fef3f2` | 6.05:1 | 4.5:1 | 通过 |
| 中性标签文字 / 标签底色 | `--uiai-info` `#475467` | `--uiai-info-bg` `#f2f4f7` | 6.98:1 | 4.5:1 | 通过 |
| 表格内容 / 行悬停底色 | `--uiai-text-2` `#475467` | `--uiai-row-hover` `#f8f9fb` | 7.30:1 | 4.5:1 | 通过 |
| 控件边界 / 卡片底色 | `--uiai-border-control` `#8a94a3` | `--uiai-surface` `#ffffff` | 3.07:1 | 3:1 | 通过 |

R4 复核（2026-11-24）：令牌未变，`node scripts/check-contrast.mjs` 逐项复算与上表一致，无新增不达标项。

记录但不判定：卡片边界 `--uiai-border` 对白底 1.24:1、对页面底色 1.16:1（纯装饰分隔，承载信息靠留白与阴影）；图表扇区 `--uiai-chart-high/medium/low` 对白底 2.77/2.40/2.61:1（图形填充，严重度同时由图例文字与计数表达，不单靠颜色区分）；禁用文字 `--uiai-text-disabled` 2.58:1（仅用于禁用态，WCAG 1.4.3 例外）。

## 版本与例外

| 版本 | 适用范围 | 调整或例外及依据 | 实现提交与验证记录 |
| --- | --- | --- | --- |
| 1.0 | `apps/web` 管理平台 | 按导入前实现登记：主色 `#4F46E5`、三级文字 `#9AA1AC`、页面标题 20px、控件圆角 8px | 基线提交 `96069f7` |
| 2.0（草案，已并入下方正式版） | `apps/web` 管理平台，T1 范围内概览页 + 壳层 + 三态 | 主色改深蓝灰 `#2E4A6B`；三级文字改 `#667085`（4.97:1）；字号固定 28/16/14/13 四档；间距 4 的倍数刻度；控件圆角 6px、卡片 10px；按钮与输入 40px（≤767 主操作与输入 44px）；表格行高 48px；每页唯一 `h1`；顶栏改面包屑且移除无交互标签。用户 2026-11-23 四项修订已落地：面包屑不重复当前页名（根页/列表页产品名、详情页上级模块）、环形图与严重度色降饱和（图表专用色板，不改语义令牌）、不保留迷你趋势柱与卡内装饰图标（趋势只用文字；口径经架构师 06803a8 与验收 6/9 统一为全宽度不保留）、窄屏卡间距 16px。已知限制：不支持暗色主题与移动端 App；390 档为响应式最小可用，不提供完整移动交互；导出仍为 JSON | T1 提交（见任务节点）；证据 `reports/tests/req-2-ui-redesign/`（baseline 21 张、after 3 张、responsive 3 张、states 5 张） |
| 2.0 修订 1（草案，已并入下方正式版） | `apps/web` 管理平台：巡检任务、巡检结果、巡检报告、报告列表、异常列表、项目管理 | 标签口径统一为「浅底深字」：严重度（高危／中危／低危）与状态（成功／部分成功／失败）标签的底色、文字、边框只取语义令牌，禁用实底反白与白底描边；`effect` 属性不限，同一语义标签在任一 effect 下计算样式一致（约束在渲染结果，模板层不强制，架构师 2026-11-23 裁定）。依据 req#3 第 8 条（依据 R2 截图核对的配色修正）。列表页严重度列维持「色点 + 文字」 | req#3 R2 返修提交（见任务节点）；证据 `reports/tests/req-3-ui-continuation/`：after 九张（三页 × 三档，`ddbfa0d` 批次，校验清单 `after/SHA256-R2-ddbfa0d.txt`）、`after/tag-tone/` 五张（report-list 3、report 1、inspection-detail 1）、旧批归档 `after/superseded-cc113e1/` |

| **2.0（定稿，2026-11-24）** | `apps/web` 管理平台全部七个视图 + 壳层 + 三态 + 增强配置与证据展示 | 在上述草案与修订 1 的基础上补齐：列表组统一表格规范（表头 44px/13px、行 48px、工具条卡片首行右对齐）；详情/报告组摘要条为单卡 4 格、报告 8+4 栅格、分节标题 16px + 计数 13px；三页 `h1` 依次为巡检结果／巡检报告／报告列表，`/reports` 侧栏导航项与 `document.title` 同步为「报告列表」；req#1 T7 增强配置（交互步骤卡、接口期望、视觉阈值、基线管理）与证据展示（视觉差异聚类/交互信号/接口结构）沿用同一令牌与组件。已知限制：不支持暗色主题与移动端 App；390 档为响应式最小可用；导出为 JSON；分页/复选/日期选择/ElNotification/ElTooltip 当前未使用（审计表登记为不适用） | R2 `b96ac21`、R3 `94cf9ff`、R4 定稿提交（见任务节点 #13/#14/#15）；证据 `reports/tests/req-3-ui-continuation/`：after 7 张（七页 ×1440）、responsive 6 张（三页 ×768/390）、states 9 张三态 + 审计截图 4 张；`reports/tests/req-2-ui-redesign/` 保存 T1 改前基准 |

| 2.0 修订 2（2026-11-27） | `apps/web` 壳层与巡检结果页 | 侧栏移除「异常列表」主导航项（页面保留，仍可从巡检报告「看证据」进入）；巡检结果页页头提供「查看报告」，新增「异常类型」与「查看证据」列（证据抽屉展示该页异常的原始证据，可跳异常详情），失败页提供「查看失败原因」弹窗。**例外**：异常类型标签按用户要求采用 `--uiai-danger` 实底白字（不适用「浅底深字」标签口径，白字对比度经实测满足正文要求） | 用户 2026-11-27 需求；`node scripts/check-failure-types.mjs` 通过，页面实测见 `docs/progress.md` |
| 2.1（2026-11-27） | 项目管理列表与项目编辑页 | 新增/编辑由弹窗改为独立页面 `/projects/new`、`/projects/:id/edit`：按编号分卡「1 基础信息／2 登录配置／3 巡检页面／4 高级设置（选填）／视觉基线（编辑态）」；巡检页面支持 Agent 自动发现、逐页发现交互、手动增删与启停；底部吸附操作条「仅保存草稿／保存并应用」 | 用户 2026-11-27 需求；`node scripts/check-ui-rules.mjs` 全部通过 |

1.0 令牌名到 2.0 的兼容别名（旧版视图重排完成前保留，T4 移除）：`--uiai-accent` → `--uiai-primary`、`--uiai-text-secondary` → `--uiai-text-2`、`--uiai-text-tertiary` → `--uiai-text-3`、`--uiai-radius` → `--uiai-radius-md`。

修订时同步设计变量、公共组件及受影响页面，记录适用范围，并将规范和实现一同提交、审查和合并。
