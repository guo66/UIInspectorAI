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
