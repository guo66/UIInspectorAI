# req#2 管理平台 UI 重设计：令牌体系、布局与页面重排

状态：已确认实施，待开发
适用需求：req#2《管理平台 UI 重设计：视觉体系重做与七个页面布局重排》
编写：架构师；最后更新：2026-11-23

本文件定义本轮重设计的令牌契约、布局系统、七个视图的信息架构、三态与响应式规则、任务拆分与验收证据规范。视觉变量与页面范围的正式登记以升级后的 [UI 规范 2.0](../ui-spec/UI-SPEC.md) 为准；本文是设计依据，UI 规范是实现契约。

---

## 1 目标与边界

在不改动后端接口、数据结构、业务逻辑与页面功能的前提下，重做视觉体系与布局，使七个视图达到可对外演示的水平。

| 类型 | 内容 |
| --- | --- |
| 包含 | 设计令牌重做与 Element Plus 变量全覆盖；七个视图的栅格与信息层级重排；侧栏与顶栏重做；空态/加载态/错误态统一；UI 规范升级 2.0；1440/768/390 三档响应式核对 |
| 不包含 | 后端接口与数据字段变更；新增页面或功能；引入第二套组件库或新依赖；移动端 App 适配；暗色主题；国际化；req#1 新增规则的前端展示字段（在其后按 2.0 规范补充） |

约束：现有技术栈（Vue 3 + Element Plus + ECharts）不变；`apps/web` 内实现，不触碰 `apps/server` 与 `packages/shared` 的对外契约；所有改动只影响样式、布局与展示层派生计算。

## 2 现状证据与问题清单

证据来源：`docs/images/stage5-overview.png`（1440 概览页截图）、`apps/web/src/styles.css`、`apps/web/src/layouts/AppLayout.vue`、`apps/web/src/views/*.vue`。

| 编号 | 问题 | 证据位置 | 本轮处置 |
| --- | --- | --- | --- |
| P1 | 主题覆盖不完整：只覆盖主色与少量文本/边框变量，链接、分页、单选/复选、日期选择、消息提示等仍取组件库默认蓝 | `styles.css:29-51` 仅 22 个 `--el-*` 变量；无 `--el-link-*`、`--el-pagination-*`、`--el-table-header-text-color`、语义色 light 系列 | §4 全量覆盖清单 + T4 残留审计 |
| P2 | 页面标题重复：顶栏显示 `meta.title`，内容区再显示 `page-title` | `AppLayout.vue:30`、`Overview.vue:5` | §5 每页唯一 h1；顶栏改为面包屑与全局状态 |
| P3 | 顶栏右侧无交互标签「规则引擎 · AI 诊断」占据视觉权重 | `AppLayout.vue:31-33` | 移除；状态信息下沉到概览页环境区或系统状态入口 |
| P4 | 指标卡只有数字，无口径、无对比、无趋势；图标底色为四套高饱和色 | `Overview.vue:145-175` | §6.1 KPI 结构与 §9 数据真实性契约 |
| P5 | 环形图扇区标签与图例重复表达同一信息；卡片高度被固定 250px 图表撑开，右栏表格仅两行，底部大量留白且左右不等高 | `Overview.vue:188-203`、`.chart{height:250px}`、`.grid{align-items:start}` | §6.1 单图例 + 中心汇总、等高栅格 |
| P6 | 三级文字 `#9AA1AC` 对白底对比度 2.6:1，正文可读性不达标 | `styles.css:21` | §4 三级文字改 `#667085`（4.97:1） |
| P7 | 表格表头 12.5px 弱化、行高与分隔线不统一、各页空态文案与加载表现不一致 | `styles.css:172-193`、各 view 的 `empty-text`/`v-loading` | §7 表格规范与三态组件 |
| P8 | 图表使用高饱和红橙，品牌色未进入数据可视化 | `Overview.vue:121` | §4 图表色板：单色系主蓝灰 + 低饱和语义色仅表严重度 |
| P9 | 页面级栅格以 `el-row/el-col` 手写 span，间距与断点散落在各页 | `InspectionDetail.vue:14-35`、`Report.vue:17-48` | §5 统一 12 栅格与断点 |

## 3 设计原则

1. **信息优先**：每屏先回答“现在什么状态、哪里有问题、下一步做什么”，装饰让位于层级。
2. **单一来源**：颜色、字号、间距、圆角只允许引用令牌，页面 `<style>` 中不出现十六进制色值与魔法间距。
3. **克制用色**：主色承担导航与主要动作；语义色只表达状态与严重度；图表默认单色系。
4. **等距与等高**：同一行栅格等高，卡片内边距统一，留白由栅格与间距令牌产生，不靠固定高度硬撑。
5. **数据不伪造**：展示层只使用现有接口可得的真实数据；无法计算的对比值明确标注“数据不足”，不得填充模拟趋势。
6. **可回归**：改动只落在样式、布局与展示层派生计算，页面功能与接口调用不变，便于按视图独立回退。

## 4 设计令牌

### 4.1 颜色

| 令牌 | 值 | 用途 | 白底对比度 |
| --- | --- | --- | --- |
| `--uiai-primary` | `#2E4A6B` | 主操作、链接、选中、焦点、图表主系列 | 9.10:1 |
| `--uiai-primary-hover` | `#263D59` | 悬停 | 11.09:1 |
| `--uiai-primary-active` | `#1F3149` | 按下 | — |
| `--uiai-primary-subtle` | `#EDF1F6` | 选中底色、轻量强调（主色文字在其上 8.02:1） | — |
| `--uiai-primary-subtle-hover` | `#E2E9F2` | 选中项悬停 | — |
| `--uiai-bg` | `#F6F7F9` | 页面背景 | — |
| `--uiai-surface` | `#FFFFFF` | 卡片、面板、弹窗 | — |
| `--uiai-surface-subtle` | `#FAFBFC` | 表头、只读区、代码块底 | — |
| `--uiai-row-hover` | `#F8F9FB` | 表格行悬停 | — |
| `--uiai-border` | `#E4E7EC` | 卡片边界、内容分隔 | — |
| `--uiai-border-soft` | `#EEF1F5` | 表格行分隔 | — |
| `--uiai-border-control` | `#8A94A3` | 输入、选择、单选、复选边界（3.07:1） | — |
| `--uiai-text` | `#101828` | 正文标题与数值 | 17.75:1 |
| `--uiai-text-2` | `#475467` | 次级文字、表格内容 | 7.69:1 |
| `--uiai-text-3` | `#667085` | 辅助说明、表头、元信息（页面底色上 4.64:1） | 4.97:1 |
| `--uiai-text-disabled` | `#98A2B3` | 仅禁用态，不用于可读信息 | — |
| `--uiai-success` / `-bg` / `-border` | `#067647` / `#ECFDF3` / `#ABEFC6` | 成功（文字在 bg 上 5.40:1） | 5.69:1 |
| `--uiai-warning` / `-bg` / `-border` | `#B54708` / `#FFFAEB` / `#FEDF89` | 警告（5.20:1） | 5.43:1 |
| `--uiai-danger` / `-bg` / `-border` | `#B42318` / `#FEF3F2` / `#FECDCA` | 错误、高危（6.05:1） | 6.57:1 |
| `--uiai-info` / `-bg` / `-border` | `#475467` / `#F2F4F7` / `#E4E7EC` | 中性标签、队列中 | 7.69:1 |
| `--uiai-chart-grid` | `#EAECF0` | 图表网格与坐标轴 | — |
| `--uiai-focus-ring` | `0 0 0 3px rgba(46, 74, 107, 0.18)` | 键盘焦点环 | — |

图表色板：单系列用 `--uiai-primary`，面积填充 12% 透明度；严重度分布用 `--uiai-danger` / `--uiai-warning` / `--uiai-info` 三色（低饱和），不使用原高饱和 `#EF4444`/`#F59E0B`。

暗色、渐变、发光等效果本轮不引入；品牌渐变 mark 统一改为纯主色块（`#2E4A6B`）＋白色字标。

### 4.2 字体

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--uiai-font-display` | 28px / 36px，600，字距 -0.02em | 页面标题（每页唯一 h1）、KPI 数值（34px 行高，`font-variant-numeric: tabular-nums`） |
| `--uiai-font-title` | 16px / 24px，600 | 卡片标题、区块标题、弹窗与抽屉标题 |
| `--uiai-font-body` | 14px / 22px，400 | 正文、表格内容、表单 |
| `--uiai-font-caption` | 13px / 20px，400 | 表头、辅助说明、时间、元信息 |
| `--uiai-font-mono` | 13px / 20px，`ui-monospace` 栈 | 地址、选择器、ID |

字号只允许上述四档（KPI 数值复用 28px 档）；不使用 11px/12px/12.5px 等信息性文字。全局 `--el-font-size-base: 14px`。

### 4.3 间距、圆角、阴影、动效

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--uiai-space-1`…`-6` | 4 / 8 / 12 / 16 / 24 / 32 | 唯一间距刻度；页面内边距 24 32，卡片内边距 24，卡片间距 24，栅格间距 24（768–1199 为 16） |
| `--uiai-radius-xs` | 4px | 标签、徽标、小色块 |
| `--uiai-radius-sm` | 6px | 按钮、输入、选择 |
| `--uiai-radius-md` | 10px | 卡片、面板、表格容器 |
| `--uiai-radius-lg` | 14px | 弹窗、抽屉 |
| `--uiai-shadow-sm` | `0 1px 2px rgba(16,24,40,.05)` | 卡片默认 |
| `--uiai-shadow-md` | `0 4px 12px rgba(16,24,40,.08)` | 悬停、浮层 |
| `--uiai-shadow-overlay` | `0 12px 32px rgba(16,24,40,.12)` | 弹窗、抽屉 |
| `--uiai-motion-fast` / `-base` | 120ms / 160ms `cubic-bezier(.4,0,.2,1)` | 悬停 / 展开折叠；`prefers-reduced-motion: reduce` 时取消位移与淡入 |

### 4.4 Element Plus 变量覆盖清单（必须全覆盖）

覆盖写在 `apps/web/src/styles.css` 的 `:root`，按组登记，缺一项即视为未完成：

| 组 | 变量 | 取值 |
| --- | --- | --- |
| 主色 | `--el-color-primary`、`-light-3/-5/-7/-8/-9`、`-dark-2` | `#2E4A6B`、`#6D8097`/`#96A4B5`/`#C0C9D3`/`#D5DBE1`/`#EAEDF0`、`#253B56` |
| 语义色 | `--el-color-success/warning/danger/error/info` 及各自 `-light-3/-5/-7/-8/-9` | §4.1 语义色；light 系列由白底混色生成，不保留默认绿/橙/红蓝调 |
| 文本 | `--el-text-color-primary/regular/secondary/placeholder/disabled` | 令牌 1/2/3/占位 `#98A2B3`/禁用 |
| 边框 | `--el-border-color`、`-light`、`-lighter`、`-extra-light`、`-dark`、`-darker` | `#E4E7EC`/`#EEF1F5`/`#EEF1F5`/`#F2F4F7`/`#D0D5DD`/`#B8C0CC` |
| 填充 | `--el-fill-color`、`-light`、`-lighter`、`-extra-light`、`-dark`、`-blank` | `#F2F4F7`/`#F8F9FB`/`#FAFBFC`/`#FCFCFD`/`#EAECF0`/`#FFFFFF` |
| 背景 | `--el-bg-color`、`-page`、`-overlay` | `#FFFFFF`/`#F6F7F9`/`#FFFFFF` |
| 圆角 | `--el-border-radius-base/small/round` | `6px`/`4px`/`999px` |
| 字号 | `--el-font-size-base/medium/small/extra-small/large` | `14px`/`16px`/`13px`/`13px`/`16px` |
| 阴影 | `--el-box-shadow`、`-light`、`-lighter`、`-dark` | 对应 `--uiai-shadow-*` |
| 禁用 | `--el-disabled-bg-color`、`-text-color`、`-border-color` | `#F2F4F7`/`#98A2B3`/`#E4E7EC` |
| 链接 | `--el-link-text-color`、`--el-link-hover-text-color`、`--el-link-disabled-text-color` | `#2E4A6B`/`#263D59`/`#98A2B3` |
| 表格 | `--el-table-header-bg-color`、`-header-text-color`、`-border-color`、`-row-hover-bg-color`、`-current-row-bg-color`、`-text-color`、`-bg-color` | `#FAFBFC`/`#667085`/`#EEF1F5`/`#F8F9FB`/`#EDF1F6`/`#475467`/`#FFFFFF` |
| 分页 | `--el-pagination-button-bg-color`、`--el-pagination-hover-color`、`--el-pagination-text-color`、`--el-pagination-button-color` | `#FFFFFF`/`#2E4A6B`/`#475467`/`#475467` |
| 日期选择 | `--el-datepicker-inrange-bg-color`、`-inrange-hover-bg-color`、`-hover-text-color` | `#EDF1F6`/`#E2E9F2`/`#2E4A6B` |
| 遮罩 | `--el-mask-color`、`--el-mask-color-extra-light` | `rgba(16,24,40,.45)`、`rgba(16,24,40,.06)` |
| 空态 | `--el-empty-fill-color-0`…`-9` | 中性灰阶（`#F9FAFB`→`#E4E7EC`），不使用默认蓝灰插画色 |
| 消息与通知 | `--el-message-bg-color`、`-border-color`、`-text-color`、`--el-notification-*` | 表面色 + 语义边框 + 正文色 |

组件级补充（令牌不足时必须显式写选择器）：`.el-table` 行高与表头高度、`.el-pagination` 间距、`.el-loading-mask` 背景与主色、`.el-dialog/.el-drawer` 圆角与标题字号、`.el-tag` 圆角与字号、`.el-button` 高度与字重、`.el-input/.el-select` 边界色（用 `--uiai-border-control`）、`.el-radio/checkbox/switch` 选中色。

### 4.5 组件状态基线

| 组件 | 基线 |
| --- | --- |
| 按钮 | 主按钮高 40px、内边距 0 16px、圆角 6px、字重 500；次按钮白底细边；文字链接用主色；禁用态降低不透明度并保留可读文字；加载态保持宽度不变 |
| 输入/选择 | 高 40px，边界 `--uiai-border-control`；聚焦 1px 主色 + 焦点环；错误态用 danger 边框并就近显示 13px 说明；标签始终可见 |
| 表格 | 表头 44px、13px/500、`--uiai-text-3`、底色 `--uiai-surface-subtle`；行高 48px（紧凑 44px）；行分隔 `--uiai-border-soft`；无斑马纹；悬停 `--uiai-row-hover`；选中 `--uiai-primary-subtle`；操作列右固定、右对齐 |
| 标签 | 4px 圆角、13px、轻量底色 + 同色文字；严重度必须同时有文字，不单靠颜色 |
| 弹窗/抽屉 | 圆角 14px、阴影 overlay、标题 16px/600、正文独立滚动；≤767px 改为近全屏（宽 100%，高 100%，圆角 0） |
| 进度 | 8px 高、主色、圆角 999px；成功/失败用语义色 |
| 图表 | 坐标轴与网格 `--uiai-chart-grid`，标签 13px `--uiai-text-3`；无 3D、无渐变填充；Tooltip 用表面色 + overlay 阴影 |

## 5 布局系统与壳层

### 5.1 栅格与容器

- 12 列栅格，`gap: 24px`（1200–1439 用 16px），行间距 24px；内容最大宽 1560px，页面内边距 `24px 32px 32px`。
- 断点：`≥1200` 全栅格；`768–1199` 12 列但间距 16px、次要列合并；`<768` 4 列单栏堆叠。
- 卡片容器统一：白底、`--uiai-border` 1px、`--uiai-radius-md`、`--uiai-shadow-sm`、内边距 24px；卡片标题行高 24px，右侧放可交互操作，不放纯装饰文字。
- 列表页布局序列固定为：页头（标题+描述+主操作）→ 工具条（筛选/搜索，放进内容卡片首行）→ 表格卡片 → 分页（表格内右下）。

### 5.2 壳层（侧栏与顶栏）

| 区域 | 规则 |
| --- | --- |
| 侧栏 | 宽 240px；品牌区（40px 主色方块 + 名称/副标题）顶部内边距 24px；菜单项高 40px、圆角 6px、13px；选中态主色底 `--uiai-primary-subtle` + 主色文字 + 左侧 3px 主色指示条；悬停 `#F8F9FB`；底部显示版本与当前环境，13px 三级文字 |
| 侧栏收起 | 768–1199px 收为 72px 图标栏，图标居中，`title` 与 `aria-label` 提供名称；<768px 隐藏为抽屉，顶栏左侧出现菜单按钮（44×44 触控区），抽屉带焦点圈定，Esc 关闭 |
| 顶栏 | 高 64px（<768 为 56px），白底 88% 透明度 + 8px 模糊，下边界 1px；左侧为面包屑（列表页显示模块名，详情页显示「巡检任务 / 结果」）；右侧只放可交互控件与系统状态指示（服务健康点时同时给出文字与 `aria-label`） |
| 页面标题 | 每页唯一 `h1`，位于内容区顶部，28px/600 + 13px 描述；顶栏不再重复页面标题；删除无交互标签 |

## 6 七个视图的信息架构

### 6.1 概览

| 区域 | 栅格 | 规则 |
| --- | --- | --- |
| KPI 行 | 4 × 3 列，<1200 为 2 列，<768 为 1 列 | 卡内含：13px 标签 + 28px 数值（tabular-nums）+ 13px 上下文行（口径/占比/近 7 日迷你趋势）+ 可选变化值；图标改为 16px 单色线性图标，去除四套高饱和底色块 |
| 主区 | 图表 5 列 / 最近巡检 7 列，等高 | 环形图：中心显示异常总数（28px）与「异常总数」（13px），扇区不再外挂标签，只保留底部图例；容器高度随卡片自适应（最小 280px），空数据时占位区域不塌陷；最近巡检表格行数不足时容器等高而非留白 |
| 环境区 | 12 列整行 | 内联状态项（服务/数据库/AI/浏览器/白名单），每项为「13px 键 + 14px 值 + 状态点」，去掉裸 `ok` 文本；整行可折行 |

### 6.2 项目管理

页头＋「新增项目」主按钮；表格列：名称（主信息 14px 深色）、访问地址（mono 13px 截断 + `title`）、登录方式（中性标签）、巡检页面数、密码状态（成功/中性标签）、最近巡检（状态标签 + 13px 时间）、操作（编辑/删除，删除为危险文字按钮）。新增/编辑弹窗宽 720px、圆角 14px、分两段（基础信息/登录配置）用 16px 小标题分隔，标签宽 110px；空态提供「新增项目」主操作。

### 6.3 巡检任务

页头右侧为项目选择（宽 240px）+「开始巡检」主按钮；执行中显示进度卡：页头行（状态标签 + 已完成/总页数 + 当前页 13px）+ 8px 进度条；表格列：项目、状态、页面通过率（`7/8` + 细进度条）、异常/高危（异常用 danger 文字，高危加实心徽标）、开始时间、操作。空态区分「还没有巡检记录」与「尚未选择项目」。

### 6.4 巡检详情

页头：返回按钮 + 标题「巡检结果」+ 13px 副标题（项目 · 开始时间 · 耗时）；摘要条为一张卡片内 4 格（状态/页面/异常/耗时），格间 1px 分隔，不用 4 张独立卡片；错误用页面级 danger alert；页面结果表：页面、状态、HTTP、加载耗时、异常数、地址、操作；行内展开保留现有证据能力；空态提示「本次巡检没有页面结果」。

### 6.5 异常列表

页头：标题 + 描述；工具条（严重度、类型、刷新）移入表格卡片首行，右对齐；表格列：标题（主信息）、类型（中性标签）、严重度（色点 + 文字）、项目、页面（mono 截断）、AI 诊断（成功/中性/危险标签）；行点击打开右侧抽屉（720px，≤767 近全屏），抽屉内分「摘要 / 证据 / AI 诊断」三段，段标题 16px；两种空态：「暂无异常」（无数据）与「没有符合条件的异常」（筛选无结果，提供「清除筛选」）。

### 6.6 巡检报告

文档式布局：页头（返回、导出 JSON 主按钮、标题「巡检报告」、13px 副标题）；摘要条同 6.4；正文 8 列 + 右栏 4 列（右栏：项目信息、生成时间、导出说明）；正文分节：页面巡检结果、异常清单（按严重度分组）、AI 诊断、附录；分节标题 16px 且带 13px 计数说明；长表格在卡片内滚动，不撑破页面；打印/导出功能不变（JSON 导出）。

### 6.7 报告列表

页头＋刷新；表格列：项目、状态、页面通过率、异常、高危、开始时间、生成时间、操作（查看报告，主色文字按钮）；与巡检任务列表的差异在于信息重点是「可导出的报告」；空态提示「暂无可查看报告」。

## 7 三态与反馈

共享组件放在 `apps/web/src/components/`，七个视图统一使用：

| 组件 | 用途 | 规范 |
| --- | --- | --- |
| `EmptyState.vue` | 无数据/筛选无结果 | props：`title`、`description`、`actionText`、`icon`、`dense`；主操作按钮为主色文字按钮或次按钮；区分「无数据」与「筛选无结果」 |
| `LoadingState.vue` | 页面/卡片/表格加载 | 骨架屏（卡片 3 行、表格 5 行），带 `aria-busy="true"`；不用全屏 spinner；加载中保留页头与工具条 |
| `ErrorState.vue` | 请求失败 | props：`title`、`description`、`retry`；文案区分网络不可达与接口错误；提供「重试」主按钮 |
| 局部反馈 | 保存失败、导出失败 | 表格上方 `el-alert`（danger/warning），保留用户输入与筛选状态 |

表格空态不直接使用 `el-table` 的 `empty-text`，统一通过 `#empty` 插槽渲染 `EmptyState`；加载态用骨架行替代 `v-loading` 遮罩，避免整表变灰。

## 8 响应式规则

| 宽度 | 侧栏 | 顶栏 | 栅格 | 表格 | 其他 |
| --- | --- | --- | --- | --- | --- |
| 1440（主验收档） | 240px 常驻 | 64px，面包屑 + 状态 | 12 列，间距 24 | 全列 | 图表最小高 280 |
| 768 | 72px 图标栏 | 64px | 12 列，间距 16；KPI 2 列、主区单列 | 隐藏次要列（地址/耗时等），保留主信息与操作 | 弹窗宽 92vw |
| 390 | 抽屉（菜单按钮触发） | 56px | 4 列单栏；KPI 1 列 | 容器内横向滚动（`overflow-x:auto`），关键列固定，页面本身不横向滚动 | 弹窗近全屏；触控目标 ≥44px；图表高度 220 |

验收要求：三档均无页面级横向滚动（`document.documentElement.scrollWidth <= clientWidth`）；390 档关键操作可触达（菜单、主按钮、行操作）；768/390 表格内部滚动可接受且在证据中说明。

## 9 数据可用性契约（不伪造）

现有接口可提供：`GET /api/stats/overview`（`projectCount`、`inspectionCount`、`issueCount`、`highIssueCount`、`recentInspections`、`severityDistribution`）与 `GET /api/inspections?limit=50`（含 `startedAt`、`issueCount`、`highCount`、`passedPages`、`totalPages`）。

| KPI | 数值 | 上下文行 | 趋势/对比 |
| --- | --- | --- | --- |
| 项目数量 | `projectCount` | 「累计注册项目」 | 无历史数据，不显示趋势 |
| 巡检任务 | `inspectionCount` | 「近 7 天 N 次」 | 近 7 日迷你柱（由巡检列表按 `startedAt` 分组派生）；仅当上一 7 日周期存在 ≥1 次巡检时显示「较前 7 天 +N%」，否则不显示 |
| 发现异常 | `issueCount` | 「其中高危 N 条」 | 同上，按巡检 `issueCount` 汇总派生 |
| 高危异常 | `highIssueCount` | 「占全部异常 N%」；分母为 0 显示「—」 | 无 |

派生计算在 `apps/web/src/utils/` 内实现为纯函数并配单测（`apps/web` 目前无测试运行器时改为脚本断言，见 T1 交付要求）；后端无对比字段时不新增接口，不为演示编造数字。

## 10 可访问性

- 语义结构：每页唯一 `h1`；卡片标题用 `h2`；表格保留 `<table>` 语义与 `scope`；图标按钮必须有 `aria-label`。
- 焦点：可见焦点环（令牌 `--uiai-focus-ring`），Tab 顺序符合阅读顺序；自定义导航与抽屉实现 focus trap 与 Esc 关闭；路由切换后焦点回到 `h1`。
- 对比度：正文与辅助文字 ≥4.5:1，控件边界 ≥3:1；实测值登记到 UI 规范 2.0 的第 11 节表格（T4 复核）。
- 状态不单靠颜色：严重度、成功/失败、AI 状态同时有文字或图标。
- 动效尊重 `prefers-reduced-motion`。

## 11 任务拆分、依赖与排期

| 任务 | 内容 | 前置 | 接手 | 计划完成 |
| --- | --- | --- | --- | --- |
| T1 令牌体系、全局壳层与概览页视觉样例 | 令牌全量重写、壳层重做、概览页重排、三态组件、UI 规范 2.0 草案、截图脚本 | 无 | 前端开发 | 11/24 样例交付并送用户确认 |
| T2 列表类页面组（项目管理/巡检任务/异常列表） | 列表页栅格与表格规范、工具条、弹窗/抽屉、三态落地 | T1 | 前端开发 | 11/26 |
| T3 详情与报告页组（巡检详情/巡检报告/报告列表） | 摘要条、文档式分节、报告列表、报告页响应式 | T1 | 前端开发 | 11/27 |
| T4 全站令牌残留审计、三档响应式核对与证据归档 | Element Plus 覆盖审计、对比度实测、全站截图、UI 规范 2.0 定稿 | T2、T3 | 前端开发 | 11/28 |

后续流程沿用项目约定：开发自测交付 → 审查员独立审查 → 架构师合并 → 架构师验收。T1 关闭以「用户确认样例」为条件（确认结论写入 T1 节点），未确认不得关闭，T2/T3 保持依赖不派发。

## 12 与 req#1 的排期交叉裁定

req#1 的前端任务 T7（增强配置与证据展示）与 req#2 修改同一批文件：`Projects.vue`、`Issues.vue`、`InspectionDetail.vue`、`api/projects.ts`、`api/issues.ts`、`docs/ui-spec/UI-SPEC.md`。

裁定：

1. req#2 的 T1~T3 先落地结构与样式，req#1 T7 追加前置依赖 req#2 T2、T3，待两者合并验收后再按 UI 规范 2.0 实现新增配置与证据展示，避免同一文件双向修改。
2. req#1 T7 的新增界面必须复用 2.0 令牌与组件（表格、标签、抽屉、三态、图表色板），不得新建第二套卡片或表单样式，不得改动 req#2 已定的令牌值；确需新增令牌时先在 UI 规范 2.0 登记并通过架构师确认。
3. req#1 后端任务（T1~T6）与其接口契约不受本裁定影响，可继续并行推进；req#2 不改 `packages/shared` 与 `apps/server`。
4. 若 req#1 T7 因排期需要提前，须由架构师在新话题重排并在任务节点记录，不得直接在 req#2 分支上并行修改同一文件。

## 13 验收与证据规范

证据目录（项目主目录绝对路径 `F:\AI\UIInspectorAI` 下的相对路径）：

```text
reports/tests/req-2-ui-redesign/
├─ baseline/     改前截图（改动前从 main 采集）
├─ after/        改后截图
├─ responsive/   三档宽度对照
├─ states/       空态/加载态/错误态/弹窗抽屉
└─ README.md     证据索引（页面、状态、宽度、采集时间、被测提交）
```

- 文件命名：`<page>-<state>-<width>-<before|after>.png`，`page` ∈ `overview|projects|inspections|inspection-detail|issues|report|report-list`，`state` ∈ `default|empty|loading|error|dialog|drawer`，`width` ∈ `1440|768|390`。
- 采集脚本：`scripts/capture-ui.mjs`，`--base-url`/`UI_BASE` 注入前端地址（工作区前端 18000，缺失即报错退出，不写死），`--out`、`--pages`、`--widths` 显式传入；等待网络空闲与图表渲染完成后截图；脚本与命令登记到 `scripts/TEST_INDEX.md`。
- 对比要求：同一分辨率、同一数据快照（`scripts/seed-demo.mjs` 准备的数据）、同一页面状态；判定维度为信息层级、留白分布、对齐、颜色、字号与表格密度。
- 每任务交付：typecheck/build 结果、七个页面零 console error（含三档）、对比度实测值（T1 起逐页累计，T4 复核）、截图路径与证据索引。
- 全站完成标准（T4）：七个视图 × 三档宽度改前/改后对照齐全；Element Plus 残留审计表逐项勾选；390 档无页面横向滚动；三态各至少一例截图；UI 规范 2.0 与实现同一次提交。

## 14 风险与回退

| 风险 | 影响 | 处置 |
| --- | --- | --- |
| 主题全量覆盖引发组件样式回归（表格、分页、下拉、日期） | 中 | 按 §4.4 清单逐项审计；T4 用真实交互截图核对；发现问题在同一任务修订 |
| 用户确认样例延后 | 高（压缩后续页面时间） | T1 11/24 完成并当日送确认；若 11/25 12:00 前未确认，由项目负责人决定是否按风险推进或裁剪（如合并 T4、压缩 390 证据范围），不得静默延期 |
| 390 档表格与图表溢出 | 中 | 表格容器内滚动、图表高度下限 220px；T1 起每页自测 |
| KPI 派生趋势被误解为后端指标 | 低 | 文案标注「近 7 天」「较前 7 天」，数据不足不显示；不写入后端 |
| 单前端成员串行排期紧 | 高 | 任务按可独立验收粒度拆分，先交付概览样例；T2/T3 只依赖 T1，可按实际进度调序 |
| 与 req#1 文件冲突 | 中 | 按 §12 裁定，T7 阻塞到 T2/T3 合并 |

回退：令牌集中在 `styles.css`；壳层改动在 `AppLayout.vue`；每页改动在各自 `.vue` 文件。任一步可用单一提交回退，不涉及数据迁移或接口回退。已知限制：不支持暗色主题与移动端 App；390 档为响应式最小可用，不做完整移动交互设计；导出格式仍为 JSON。
