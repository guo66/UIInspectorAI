# 视觉基线比对设计（R9 视觉布局变化）

状态：已确认，待开发实施
适用需求：req#1；总体方案见 [req-01-inspection-enhancement.md](req-01-inspection-enhancement.md)
编写：架构师；最后更新：2026-11-23

## 1 设计目标与边界

对同一项目同一页面，保存基线截图，巡检时做像素级比对与差异区域聚类，输出“布局变化”类缺陷，附差异区域 bbox、裁剪图和差异占比。不接视觉大模型，不做差异原因分类。

前提条件：

1. 截图固定为 viewport 截图（1440×900，`fullPage:false`，`animations:'disabled'`），基线键为 `(projectId, routePath)`。
2. 视觉比对在规则层之前完成测量，规则层只做阈值判定，保持规则纯函数、可单测。
3. 与既有静态规则重叠时优先静态规则，视觉缺陷被抑制，避免同一问题重复上报。

## 2 基线生命周期

| 阶段 | 触发 | 行为 | `visual_diff.status` |
| --- | --- | --- | --- |
| 自动建立 | 页面 `status='success'`，无基线，`visual_config.enabled=true` | 将本次截图复制为基线，`source='auto'`，记录尺寸与建立巡检 | `baseline_created` |
| 比对 | 已有基线且尺寸一致 | 计算差异与聚类，按阈值判定 | `compared` |
| 人工覆盖 | `POST /api/projects/:id/baselines` | 用指定巡检截图覆盖，`source='manual'` | 下次巡检生效 |
| 删除重建 | `DELETE /api/projects/:id/baselines/:baselineId` | 删除记录与文件 | 下次巡检重新建立 |
| 跳过 | 全局/项目关闭、尺寸不一致、读图失败、页面非 success | 不比对、不建基线，记录原因 | `skipped` |

基线文件路径：`storage/visual-baselines/{projectId}/{sha1(routePath).slice(0,16)}.png`，DB 存相对路径。覆盖写复用同一路径，避免文件堆积。

## 3 差异计算

实现位置：`apps/server/src/modules/visual/diff.ts`。在巡检 Context 内新建空白页（`about:blank`）执行页面内脚本，完成后关闭该页，避免影响被巡检页面与 CSP：

1. 读取基线与本次截图为 Buffer，转 base64 data URL，交给空白页。
2. 两图分别绘制到同尺寸 canvas，取 `ImageData`。
3. 尺寸不一致直接返回 `dimension_mismatch`，不做裁剪/缩放比对。
4. 逐像素比较：当 `max(|ΔR|,|ΔG|,|ΔB|) > pixelTolerance` 记为差异像素（默认 16/255，抑制抗锯齿与字体渲染噪声）；忽略 alpha（截图为不透明）。
5. 将差异投影到 `cellSize=8px` 网格，对差异网格做 4 邻域连通分量，得到聚类。
6. 每个聚类按其中实际差异像素数降序排列，取前 5 个；聚类 bbox 取该聚类内差异像素的最小/最大坐标（不是网格边界）。
7. 返回：

```ts
interface VisualDiffResult {
  status: 'baseline_created' | 'compared' | 'skipped';
  reason?: string;
  width: number;
  height: number;
  diffPixels: number;
  ratio: number;            // diffPixels / (width*height)
  clusters: { bbox: BBox; pixels: number; cropIndex?: number }[];
  threshold: number;
  pixelTolerance: number;
  suppressed?: boolean;
  suppressedBy?: string[];  // 命中的静态规则 ID
  baselineId?: string;
  cropPaths?: string[];     // 前 3 个聚类的裁剪图（storage 相对路径）
}
```

裁剪图：对差异像素数前 3 的聚类，在空白页用 canvas `getImageData` 截取 bbox（四周各扩 8px，限制在画布内），导出 PNG dataURL，服务端落盘 `storage/visual-diffs/{inspectionId}/{pageResultId}-c{index}.png`，通过 `GET /api/files/visual-diff/:pageResultId/:index` 访问。

性能：1440×900 全量逐像素约 130 万次比较，浏览器内完成；聚类在 180×113 网格上完成。预计 100~300ms/页。

## 4 判定（R9）

实现位置：`apps/server/src/modules/rules/visualChange.ts`，输入 `RuleContext.visualDiff` 与 `visual_config`（随项目注入规则上下文，见总体设计 §5）。

判定条件（任一成立即缺陷，OR 语义）：

1. `ratio >= config.threshold`（默认 0.005，即约 6480 像素）；
2. 最大聚类 `pixels >= config.minClusterPixels`（默认 300）。

口径说明（2026-11-23 架构师裁定）：两条件为 OR，任一满足即判缺陷。由此推出两条验证前提：仅调高 `threshold` 不能静音“大范围局部变化”（聚类下限仍可独立触发），仅调高 `minClusterPixels` 也不能静音“分散但整体占比高”的变化；需要验证“调高后不上报”时必须两项同时调到同一变化无法满足的水平（如 `threshold=0.9`、`minClusterPixels=1e6`），并在恢复默认后验证重新上报。该语义服务于检测灵敏度：整页小幅变化与局部大幅变化都应被检出，阈值可由项目按噪声水平配置。

输出：

| 字段 | 值 |
| --- | --- |
| `ruleId` | `R9_visual_change` |
| `type` | `visual-change` |
| `severity` | `ratio >= 0.05` 时 `high`，否则 `medium` |
| `title` | `页面视觉布局变化` |
| `description` | 含差异占比、聚类数量、最大聚类区域与 bbox |
| `bbox` | 最大聚类的 bbox |
| `evidence` | 见下，单条 ≤4KB |
| `selector` | 不适用（留空） |

`evidence` 示例：

```json
{
  "kind": "visual-diff",
  "baselineId": "b1",
  "ratio": 0.0123,
  "diffPixels": 15940,
  "clusters": [
    { "bbox": { "x": 24, "y": 120, "width": 640, "height": 220 }, "pixels": 12400, "cropIndex": 0 }
  ],
  "threshold": 0.005,
  "pixelTolerance": 16,
  "baselineWidth": 1440,
  "baselineHeight": 900
}
```

## 5 抑制与去重

1. 同页面已由静态规则报出布局类异常（`blank`、`overflow`、`main-area`、`out-of-viewport`、`overlap`）时，R9 不产出缺陷，`visual_diff.suppressed=true`，`suppressedBy` 记录规则 ID 列表。理由：布局根因已由确定性规则定位，像素差异是同一问题的表现。
2. 抑制标记的语义（2026-11-23 架构师裁定）：`suppressed=true` 表示“该页视觉结论不独立成立”，与本次差异是否达到判定阈值无关——即使 `ratio` 与最大聚类都未达阈值，只要同页命中布局类静态规则，仍记录抑制来源。因此 `suppressed` 不是“被隐藏的缺陷数”，读取方（报告、前端、验收脚本）必须结合 `ratio` 与 `threshold` 判断当次是否存在被抑制的视觉缺陷；界面与报告文案表述为“视觉比对未独立成立（同页已由 R2 等定位）”，不得表述为“已抑制 N 个缺陷”。
3. 同页面最多 1 条视觉缺陷；多个聚类合并到同一条证据。
4. 规则注册表去重键保持 `ruleId + selector + title + evidence.kind`，视觉异常固定 `selector=''`，同页仅一条。

## 6 失败路径

| 情况 | 处理 |
| --- | --- |
| 空白页创建/脚本执行失败 | 捕获后 `status='skipped'`，`reason='probe_error'`；不报缺陷 |
| 基线截图读取失败 | `reason='baseline_unreadable'`；建议人工删除基线后重建 |
| 本次截图缺失 | 不进入比对（页面结果已失败时不采集） |
| 图片解码失败 | `reason='decode_error'`，记录尺寸信息 |
| 比对超时（>5s） | 放弃比对，`reason='timeout'`，巡检继续 |

所有跳过都不产生缺陷，页面结果与巡检任务状态不受影响。

## 7 阈值与验收验证

靶站新增 `/layout` 页面，服务端内存变量 `layoutVariant`（1/2），通过 `POST /api/mock/layout {variant}` 切换；两个变体在卡片顺序、横幅高度、表格列宽上产生确定性差异，且不触发静态布局规则。

验收脚本 `scripts/smoke-visual.mjs` 断言：

1. 变体 1 首次巡检：`visual_diff.status='baseline_created'`，无视觉缺陷。
2. 切换到变体 2 再巡检：出现 1 条 `visual-change`，`bbox` 非空、`cropIndex=0` 的裁剪图 HTTP 200 且为 PNG、`ratio ≥ threshold`。
3. 保持变体 2 连续 3 轮巡检：每轮 1 条，`ratio` 差值与 `diffPixels` 完全一致（同一机器、同一视口）。
4. 未变化页面（`/settings`）：0 条视觉缺陷，`suppressed=false`。
5. 阈值与聚类下限同时调高（`threshold=0.9` 且 `minClusterPixels=1e6`）后同一变化不再上报；单独调高其一、另一条件仍满足时仍应上报（§4 的 OR 语义）；恢复默认后重新上报。
6. 人工覆盖基线后，再次巡检 0 条视觉缺陷（基线已对齐当前布局）。
7. 有静态布局缺陷的页面（`/orders` 水平溢出）不出现视觉缺陷，`suppressedBy` 含对应规则 ID。
8. 默认开启不得掩盖真实误报：既有 `smoke-stage3` / `stability-3x` 如因视觉新增真实误报，按缺陷在 T3 或 T8 内修复，不得以关闭开关通过；仅当页面含不可控动态内容且非本轮验收范围时，才允许临时以 `VISUAL_COMPARE_ENABLED=false` 运行旧脚本，并在 `scripts/TEST_INDEX.md` 与交付记录注明原因与覆盖范围。

单测（Vitest，不启浏览器，传入构造的 `VisualDiffResult`）：阈值边界、聚类阈值、严重度、抑制、证据字段完整性。

## 8 已知限制

1. 动态区域（时钟、轮播、随机推荐）会造成持续差异；按项目调高阈值或将该页面移出巡检范围，本轮不提供区域遮罩。
2. 字体/浏览器版本变化会整体改变渲染，导致基线失效；更换运行环境后需删除基线重建。
3. 只判断“是否变化”，不判断“变化是否错误”；是否属于缺陷由报告读者与 AI 诊断结合业务判断。
4. 基线按 `routePath` 精确匹配，带查询参数的路由需作为单独路由配置，基线互不共享。人工覆盖的来源校验（`isSameRouteSource`）只比较 origin 与 pathname，因此**同路径不同 query 的截图会被放行**——按 query 区分内容的路由需人工按 `routePath` 分别核对，不能依赖该校验。
5. 多进程共享同一 `storage/` 与数据库时，自动建立基线的实现是“先写文件、再 INSERT 元数据”（`repositories/baselines.ts`），并发命中 `UNIQUE(project_id, route_path)` 时可能留下“基线文件已覆盖、DB 元数据仍旧”的静默不一致。触发条件是同一套 storage 与 DB 被多个写进程共用；单实例部署（当前工作区形态）下不触发。规避：保持单写进程；需要多实例时改为先插库后写临时文件再 `rename`。按 2026-11-23 架构师裁定，本轮不新建修复任务，作为已知限制由 T8 写入工程文档，并在多实例部署前重新评估。
6. 视觉差异裁剪图与基线文件按巡检累积，不自动清理；删除项目时只清理 `visual-baselines/{projectId}`。清理策略（保留期、按巡检删除）由 T8 登记为运维事项。
7. `dimension_mismatch` 的 `skipped` 结果只记录本次截图尺寸，未回填基线尺寸；排查时需要人工读取基线图片尺寸。
8. 抑制结果对 `skipped`/`disabled` 状态也统一写 `suppressed=false`；读取方必须以 `status` 判断是否有比对结论，不能只看 `suppressed`。
