# UI Inspector AI — 踩坑记录

每条记录包含：现象、复现条件、根因、修复、验证、适用版本与参考来源。重要规则同步 [工程约定](engineering/ENGINEERING.md)。

## 多步登录无法用“离开登录页”判断成功

- 现象：登录后仍停留在 `/login`，巡检报未登录或采集到登录页内容。
- 复现条件：被巡检系统采用“账号密码 → 选择机构 → 确认”的多步登录。
- 根因：登录流程包含后续点击步骤，提交表单后页面地址不变，按地址判断会误判失败。
- 修复：在项目 `loginConfig` 中增加 `postLoginClicks`（最多 5 步，按顺序点击），并用 `successSelector` 判定登录完成。
- 验证：真实内网系统（心吉康平台）实测通过；配置示例见 [项目说明](../README.md#接入真实系统已实测心吉康平台)。
- 参考：`apps/server/src/modules/inspector/login.ts`。

## hash 路由页面的路径恒为同一段

- 现象：巡检页面只采到登录页或同一页，无法区分 `#` 后的不同路由。
- 复现条件：被巡检系统使用 hash 路由，如 `/login#/workpanel`。
- 根因：页面路径名不随 hash 变化，无法据此判断页面切换。
- 修复：巡检路由直接填写完整 hash 路径；登录成功判定改用 `successSelector`。
- 验证：真实内网系统实测通过。
- 参考：`apps/server/src/modules/inspector/runner.ts`。

## 全屏遮罩弹窗被识别为元素遮挡

- 现象：真实系统首页巡检命中“元素遮挡”，截图显示整页被半透明遮罩覆盖。
- 复现条件：登录后系统弹出全屏 `ant-modal` 遮罩且未关闭。
- 根因：遮罩层覆盖主区域，规则按元素重叠判定为缺陷；这是被巡检系统的真实缺陷，不是误报。
- 修复：无需改动本平台；在报告中按规则结论交由 AI 诊断，必要时由被巡检方关闭弹窗后复测。
- 验证：真实内网系统实测复现并出具报告。
- 参考：`apps/server/src/modules/rules/elementOverlap.ts`。

## Playwright 浏览器渠道依赖系统 Edge

- 现象：执行巡检时报浏览器启动失败或要求安装浏览器。
- 复现条件：`BROWSER_CHANNEL=chromium` 但未执行 `npx playwright install chromium`，或系统未安装 Edge。
- 根因：默认使用系统 Edge（`channel: 'msedge'`），不下载 Chromium。
- 修复：保持 `BROWSER_CHANNEL=msedge`，或安装 Chromium 后显式切换并验证。
- 验证：本机 `msedge` 运行巡检正常。
- 参考：`.env.example` 的 `BROWSER_CHANNEL` 说明、`apps/server/src/modules/inspector/browser.ts`。

## 表格滚动内容被误判为超出视口与元素遮挡

- 现象：巡检 Ant Design 表格页时，R4 报出表格头部的 `table`/`colgroup`/`col`（如 2320px 超出 1440px 视口），R5 报出固定右列「操作」压住表头/单元格。
- 复现条件：表格开启横向滚动（`scroll.x`）。antd v5 表头 `.ant-table-header` 与表体 `.ant-table-body` 是两套容器：表头 `overflow:hidden`、表体 `overflow:auto`，滚动位置由 JS 同步；右侧固定列为 `position:sticky`。
- 根因：R4 只看元素 rect 是否超出视口，没有判断溢出内容能否通过滚动条查看；R5 只看 `elementsFromPoint` 堆叠序，没有区分表格内滚动/固定列的正常重叠。
- 修复：采集阶段为溢出元素补充 `hasContent` 与 `reachableByScroll`（祖先横向滚动容器；列结构一致的兄弟表格滚动容器），并只保留最外层承载内容的元素；R4 只报界面上看不到且无法滚动查看的内容。重叠候选补充 `tableLayout`（同表格内或 sticky 固定列造成），R5 不再上报。
- 验证：规则单测 192 例通过；本地 Playwright 夹具（2400px 表头/表体、sticky 右列、裁切横幅、纯装饰层）实测表格与装饰层零上报、真实裁切横幅仍报 1 条。
- 参考：`apps/server/src/modules/inspector/collector.ts`、`apps/server/src/modules/rules/elementOutOfViewport.ts`、`apps/server/src/modules/rules/elementOverlap.ts`、`packages/browser-collector/src/index.ts`。

## 无 src 的占位图片被误判为图片加载失败

- 现象：患者档案详情页报 `image-broken`，证据 `src` 为空；页面实际展示正常。
- 复现条件：头像/照片使用未绑定数据的占位 `<img width height>`（无 `src` 属性），且位于 `display:none` 的隐藏卡片或未展开弹窗中。浏览器对“无 src”的 img 同样返回 `complete=true`、`naturalWidth=0`。
- 根因：R6 只按 `complete && naturalWidth === 0` 判定，未区分“没有图片要加载”的占位槽位与真正加载失败。
- 修复：采集阶段过滤未指定 `src`/`srcset`、`about:blank`/`javascript:` 地址、祖先 `display:none`/`visibility:hidden` 的图片；已换默认图/占位图的图片天然 `naturalWidth > 0`，不再进入失败列表。
- 验证：`npm run test -w @uiai/server` 192 例通过；`node scripts/check-image-rules.mjs` 4/4 通过（夹具覆盖可见失败图、空 src、无 src、隐藏容器、`onerror` 默认图、`about:blank`）。
- 参考：`apps/server/src/modules/inspector/collector.ts`、`packages/browser-collector/src/index.ts`、`scripts/check-image-rules.mjs`。
