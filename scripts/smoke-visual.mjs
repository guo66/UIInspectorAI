// req#1 T3 验收冒烟：视觉基线比对（R9）与基线生命周期
// 用法：SMOKE_BASE=http://<后端地址> MOCK_BASE=http://<靶站地址> node scripts/smoke-visual.mjs
//   - SMOKE_BASE  必填，后端根地址（如本轮工作区 http://127.0.0.1:18001）
//   - MOCK_BASE   必填，靶站根地址（需支持 GET/POST /api/mock/layout 切换变体）
// 断言覆盖设计 §7 的 8 项 + T2 审查 P3 裁定的基线来源校验 + §4 OR 判定语义：
//   1 变体 1 首次巡检建立基线、无视觉缺陷
//   2 切变体 2 后输出 1 条 visual-change，含 bbox / ratio / 裁剪图 200 PNG
//   3 变体 2 连续 3 轮 diffPixels 与 ratio 完全一致
//   4 未变化页 /settings 0 条视觉缺陷且 suppressed=false
//   5 判定条件可配置（§4 两条件为 OR）：仅调高 threshold、仅调高 minClusterPixels
//     各自仍上报，两项同时调高才静音，恢复默认后重新上报
//   6 人工覆盖基线后再次巡检 0 条
//   7 /orders（水平溢出）不出现视觉缺陷，suppressedBy 含 R2
//   8 关闭比对仅作为降级手段：项目级 enabled=false 写入 skipped/disabled 且零缺陷
//   9 跨页截图覆盖基线返回 400 BASELINE_SOURCE_INVALID，同页覆盖返回 200
import { randomUUID } from 'node:crypto';

const BASE = process.env.SMOKE_BASE;
const MOCK = process.env.MOCK_BASE;

if (!BASE) {
  console.error('缺少 SMOKE_BASE：请以 SMOKE_BASE=http://<后端地址> 运行（不要写死本机端口）');
  process.exit(2);
}
if (!MOCK) {
  console.error('缺少 MOCK_BASE：本脚本需要靶站变体切换接口（GET/POST /api/mock/layout）');
  process.exit(2);
}

const results = [];
function check(name, cond, extra) {
  results.push({ name, pass: Boolean(cond) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  -> ' + JSON.stringify(extra) : ''}`);
}

async function call(root, method, url, body) {
  const res = await fetch(root + url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* 非 JSON 响应留空 */
  }
  return { status: res.status, json, text, headers: res.headers };
}

const req = (method, url, body) => call(BASE, method, url, body);
const mockReq = (method, url, body) => call(MOCK, method, url, body);

const createdProjectIds = [];

async function setVariant(variant) {
  const res = await mockReq('POST', '/api/mock/layout', { variant });
  if (res.status !== 200 || res.json?.variant !== variant) {
    throw new Error(`切换靶站变体失败：status=${res.status} body=${res.text.slice(0, 120)}`);
  }
}

async function waitInspection(inspectionId) {
  const deadline = Date.now() + 240_000;
  let progress = null;
  while (Date.now() < deadline) {
    const res = await req('GET', `/api/inspections/${inspectionId}/progress`);
    progress = res.json?.data;
    if (['success', 'partial', 'failed'].includes(progress?.status)) return progress;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`巡检未在超时内结束：${JSON.stringify(progress)}`);
}

let round = 0;

/**
 * 环境无效（本轮不可用）：语义唯一——仅“本轮巡检返回 0 页面”。
 * 进程以退出码 3 结束，供聚合脚本 smoke-req1 判为无效轮（不计入签名分母）。
 * 注意：单路由缺页、断言失败、巡检 status=failed 且仍有页面，一律不走此通道——
 * 那些是可比对/可归属的结果，若洗成“环境无效”会把真实缺陷移出签名分母。
 */
class EnvBlocked extends Error {
  constructor(message) {
    super(message);
    this.name = 'EnvBlocked';
  }
}

/** 跑一轮巡检，返回 { progress, pages, issues }；整轮 0 页面时抛 EnvBlocked */
async function runRound(projectId) {
  round += 1;
  const startedAt = Date.now();
  const started = await req('POST', `/api/projects/${projectId}/inspections`);
  if (started.status !== 202) throw new Error(`第 ${round} 轮发起巡检失败：${started.status}`);
  const inspectionId = started.json?.data?.inspectionId;
  const progress = await waitInspection(inspectionId);
  const detail = await req('GET', `/api/inspections/${inspectionId}`);
  const issuesRes = await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=200`);
  const pages = detail.json?.data?.pages ?? [];
  const issues = issuesRes.json?.data ?? [];
  console.log(
    `[round ${round}] status=${progress.status} issues=${issues.length} `
    + `pages=${pages.map((p) => `${p.routeName}:${p.visualDiff?.status ?? '-'}`).join(',')}`,
  );
  if (pages.length === 0) {
    throw new EnvBlocked(
      `本轮巡检返回 0 页面（inspection=${inspectionId}，status=${progress.status}，耗时 ${Date.now() - startedAt}ms）`,
    );
  }
  return { inspectionId, progress, pages, issues };
}

const pageOf = (pages, routeName) => pages.find((p) => p.routeName === routeName);

/**
 * 单路由缺页的证据：只记录、不上抛。
 * 缺页可能是采集缺陷（真实产品问题），按失败记并带到 detail，不得作废整轮。
 */
const pageGuardDetail = (pages, routeName, page, extra = {}) => ({
  ...extra,
  pageCount: pages.length,
  pageFound: Boolean(page),
  inspectionError: page?.error ?? null,
  ...(page ? {} : { missingRoute: routeName, routes: pages.map((p) => p.routeName) }),
});
const issuesOf = (issues, page, type) => issues.filter((i) => i.pageResultId === page?.id && i.type === type);

/** 均值容差内相等：同一机器同一视口要求完全一致 */
const sameNumber = (a, b) => typeof a === 'number' && typeof b === 'number' && a === b;

/** 本轮被判「环境无效」时的原因（非空即以退出码 3 结束，见文件末尾） */
let blockedReason = '';

try {
  /* ------------------------------ 0. 前置检查 ------------------------------ */
  const health = await req('GET', '/api/health');
  check('后端健康且视觉开关开启', health.status === 200 && health.json?.data?.enhancement?.visualCompareEnabled === true, {
    status: health.status,
    enhancement: health.json?.data?.enhancement,
  });
  const variantRes = await mockReq('GET', '/api/mock/layout');
  check('靶站支持变体读取', variantRes.status === 200 && [1, 2].includes(variantRes.json?.variant), variantRes.json);

  await setVariant(1);

  const projectRes = await req('POST', '/api/projects', {
    name: `T3-视觉比对验证-${randomUUID().slice(0, 8)}`,
    baseUrl: MOCK,
    loginUrl: `${MOCK}/login`,
    loginType: 'form',
    username: 'demo',
    password: 'demo123',
    routes: [
      { name: '布局巡检', path: '/layout' },
      { name: '系统设置', path: '/settings' },
      { name: '订单列表', path: '/orders' },
    ],
    aiEnabled: false,
  });
  check('创建三页巡检项目', projectRes.status === 201, projectRes.status);
  const project = projectRes.json?.data;
  if (!project) throw new Error('项目创建失败，后续断言中止');
  createdProjectIds.push(project.id);
  check('项目视觉配置默认启用且阈值 0.005',
    project.visualConfig?.enabled === true && project.visualConfig?.threshold === 0.005, project.visualConfig);

  /* ------------------------ 1. 首次巡检自动建立基线 ------------------------ */
  const r1 = await runRound(project.id);
  const layout1 = pageOf(r1.pages, '布局巡检');
  check('首次巡检成功且页面记录完整', r1.progress?.status !== 'failed' && Boolean(layout1), r1.progress?.status);
  check('首次巡检 visual_diff.status=baseline_created', layout1?.visualDiff?.status === 'baseline_created', layout1?.visualDiff);
  check('首次巡检生成基线 ID 且差异为 0',
    typeof layout1?.visualDiff?.baselineId === 'string' && layout1?.visualDiff?.diffPixels === 0, layout1?.visualDiff?.baselineId);
  check('首次巡检无视觉缺陷', issuesOf(r1.issues, layout1, 'visual-change').length === 0, issuesOf(r1.issues, layout1, 'visual-change').length);

  /* --------------------- 2. 切换变体后稳定输出 1 条缺陷 --------------------- */
  await setVariant(2);
  const changedRounds = [];
  for (let i = 0; i < 3; i += 1) {
    const r = await runRound(project.id);
    const page = pageOf(r.pages, '布局巡检');
    const visualIssues = issuesOf(r.issues, page, 'visual-change');
    changedRounds.push({ page, visualIssues });

    if (i === 0) {
      check('变体 2 出现 1 条 visual-change', visualIssues.length === 1, visualIssues.length);
      const issue = visualIssues[0];
      // 列表接口不含证据；逐条详情接口返回 evidence / bbox
      const issueDetail = await req('GET', `/api/issues/${issue?.id}`);
      const detail = issueDetail.json?.data ?? {};
      const evidence = detail.evidence ?? {};
      check('缺陷 bbox 非空', Boolean(detail.bbox) && detail.bbox.width > 0 && detail.bbox.height > 0, detail.bbox);
      // 研究结论：网格只判连通性，bbox 必须按实际差异像素收紧（不得退化为 8px 网格边界）
      const bbox = detail.bbox ?? {};
      const gridAligned = [bbox.x, bbox.y, bbox.x + bbox.width, bbox.y + bbox.height].every((v) => Number(v) % 8 === 0);
      check('bbox 按实际差异像素收紧（未退化为 8px 网格边界）', Boolean(detail.bbox) && !gridAligned, detail.bbox);
      check('证据含 ratio / 阈值 / 聚类与裁剪图序号',
        typeof evidence.ratio === 'number'
          && evidence.ratio >= 0.005
          && evidence.threshold === 0.005
          && Array.isArray(evidence.clusters)
          && evidence.clusters.length >= 1
          && evidence.clusters[0]?.cropIndex === 0, {
          ratio: evidence.ratio,
          threshold: evidence.threshold,
          clusters: (evidence.clusters ?? []).length,
          cropIndex: evidence.clusters?.[0]?.cropIndex,
          baselineWidth: evidence.baselineWidth,
          evidenceBytes: Buffer.byteLength(JSON.stringify(evidence), 'utf8'),
        });
      check('页面 visual_diff.status=compared 且 diffPixels>0',
        page?.visualDiff?.status === 'compared' && page?.visualDiff?.diffPixels > 0, {
          status: page?.visualDiff?.status,
          diffPixels: page?.visualDiff?.diffPixels,
          ratio: page?.visualDiff?.ratio,
        });

      const cropRes = await fetch(`${BASE}/api/files/visual-diff/${page?.id}/0`);
      const cropBuf = Buffer.from(await cropRes.arrayBuffer());
      check('裁剪图 index=0 返回 200 PNG',
        Boolean(page)
          && cropRes.status === 200
          && String(cropRes.headers.get('content-type')).includes('image/png')
          && cropBuf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
          && cropBuf.length > 0,
        pageGuardDetail(r.pages, '布局巡检', page, {
          status: cropRes.status,
          type: cropRes.headers.get('content-type'),
          bytes: cropBuf.length,
        }));
      const badIndex = await req('GET', `/api/files/visual-diff/${page?.id}/9`);
      check('裁剪图序号越界返回 400',
        Boolean(page) && badIndex.status === 400,
        pageGuardDetail(r.pages, '布局巡检', page, { status: badIndex.status }));
    }
  }

  const [first, second, third] = changedRounds.map((r) => r.page?.visualDiff);
  check('变体 2 连续 3 轮均只上报 1 条',
    changedRounds.every((r) => r.visualIssues.length === 1),
    changedRounds.map((r) => r.visualIssues.length));
  check('3 轮 diffPixels 完全一致',
    sameNumber(first?.diffPixels, second?.diffPixels) && sameNumber(second?.diffPixels, third?.diffPixels), {
      diffPixels: [first?.diffPixels, second?.diffPixels, third?.diffPixels],
    });
  check('3 轮 ratio 完全一致',
    sameNumber(first?.ratio, second?.ratio) && sameNumber(second?.ratio, third?.ratio), {
      ratio: [first?.ratio, second?.ratio, third?.ratio],
    });

  /* ------------------------- 3. 未变化页零误报 ------------------------- */
  const lastRound = changedRounds[changedRounds.length - 1];
  // 单路由缺页时 pageOf 返回 undefined：此处不得直接取 lastRound.page.inspectionId，
  // 否则变异 2 第 3 轮缺页会抛 TypeError 并中断后续断言（与「禁 undefined 取值」同一类缺陷）。
  const lastInspectionId = lastRound?.page?.inspectionId ?? null;
  const lastPages = lastInspectionId
    ? ((await req('GET', `/api/inspections/${lastInspectionId}`)).json?.data?.pages ?? [])
    : [];
  const settingsPage = pageOf(lastPages, '系统设置');
  const settingsIssues = lastInspectionId
    ? ((await req('GET', `/api/issues?inspectionId=${lastInspectionId}&limit=200`)).json?.data ?? [])
    : [];
  check('未变化页 /settings 无视觉缺陷',
    Boolean(settingsPage) && issuesOf(settingsIssues, settingsPage, 'visual-change').length === 0,
    pageGuardDetail(lastPages, '系统设置', settingsPage, { inspectionId: lastInspectionId }));
  check('未变化页 visual_diff.suppressed=false',
    settingsPage?.visualDiff?.suppressed === false, settingsPage?.visualDiff);
  check('未变化页 visual_diff.status=compared 且差异为 0',
    settingsPage?.visualDiff?.status === 'compared' && settingsPage?.visualDiff?.diffPixels === 0, settingsPage?.visualDiff);

  /* ------------------- 4. 判定条件可配置（设计 §4 OR 语义） ------------------- */
  // 两条件为 OR：单独调高任一条件都不能静音，必须两项同时调高
  const thresholdOnly = await req('PUT', `/api/projects/${project.id}`, {
    visualConfig: { threshold: 0.9, minClusterPixels: 300 },
  });
  check('仅调高 threshold（0.9，聚类下限仍 300）写入成功',
    thresholdOnly.status === 200
      && thresholdOnly.json?.data?.visualConfig?.threshold === 0.9
      && thresholdOnly.json?.data?.visualConfig?.minClusterPixels === 300, thresholdOnly.status);
  const rThresholdOnly = await runRound(project.id);
  const thresholdOnlyPage = pageOf(rThresholdOnly.pages, '布局巡检');
  const thresholdOnlyIssues = issuesOf(rThresholdOnly.issues, thresholdOnlyPage, 'visual-change');
  const thresholdOnlyDetail = thresholdOnlyIssues[0]
    ? (await req('GET', `/api/issues/${thresholdOnlyIssues[0].id}`)).json?.data ?? {}
    : {};
  const thresholdOnlyClusters = thresholdOnlyDetail.evidence?.clusters ?? [];
  const thresholdOnlyMaxCluster = thresholdOnlyClusters.reduce((max, c) => Math.max(max, c.pixels ?? 0), 0);
  check('仅调高 threshold 时同一变化仍上报（由最大聚类条件触发）',
    thresholdOnlyIssues.length === 1
      && (thresholdOnlyPage?.visualDiff?.ratio ?? 1) < 0.9
      && thresholdOnlyMaxCluster >= 300, {
      issues: thresholdOnlyIssues.length,
      ratio: thresholdOnlyPage?.visualDiff?.ratio,
      threshold: 0.9,
      maxClusterPixels: thresholdOnlyMaxCluster,
    });

  const clusterOnly = await req('PUT', `/api/projects/${project.id}`, {
    visualConfig: { threshold: 0.005, minClusterPixels: 1000000 },
  });
  check('仅调高 minClusterPixels（1e6，阈值仍 0.005）写入成功',
    clusterOnly.status === 200
      && clusterOnly.json?.data?.visualConfig?.minClusterPixels === 1000000
      && clusterOnly.json?.data?.visualConfig?.threshold === 0.005, clusterOnly.status);
  const rClusterOnly = await runRound(project.id);
  const clusterOnlyPage = pageOf(rClusterOnly.pages, '布局巡检');
  const clusterOnlyIssues = issuesOf(rClusterOnly.issues, clusterOnlyPage, 'visual-change');
  const clusterOnlyDetail = clusterOnlyIssues[0]
    ? (await req('GET', `/api/issues/${clusterOnlyIssues[0].id}`)).json?.data ?? {}
    : {};
  const clusterOnlyClusters = clusterOnlyDetail.evidence?.clusters ?? [];
  const clusterOnlyMaxCluster = clusterOnlyClusters.reduce((max, c) => Math.max(max, c.pixels ?? 0), 0);
  check('仅调高 minClusterPixels 时同一变化仍上报（由占比条件触发）',
    clusterOnlyIssues.length === 1
      && (clusterOnlyPage?.visualDiff?.ratio ?? 0) >= 0.005
      && clusterOnlyMaxCluster < 1000000, {
      issues: clusterOnlyIssues.length,
      ratio: clusterOnlyPage?.visualDiff?.ratio,
      maxClusterPixels: clusterOnlyMaxCluster,
      minClusterPixels: 1000000,
      // 定性用最小证据集：区分「R9 未产出差分」与「该轮无页面/仅建基线」
      pageCount: rClusterOnly.pages.length,
      pageFound: Boolean(clusterOnlyPage),
      visualDiffStatus: clusterOnlyPage?.visualDiff?.status ?? null,
      baselineCreated: clusterOnlyPage?.visualDiff?.status === 'baseline_created',
      diffPixels: clusterOnlyPage?.visualDiff?.diffPixels ?? null,
      // 页面级采集错误（后端 page_results.error）：无错误时必须显式为 null，
      // 否则“错误为空”与“没采到”无法区分，该轮失败不可定性。
      inspectionError: clusterOnlyPage?.error ?? null,
    });

  // 两项同时调高才静音
  const muted = await req('PUT', `/api/projects/${project.id}`, {
    visualConfig: { threshold: 0.9, minClusterPixels: 1000000 },
  });
  check('写入两项同时调高的视觉配置返回 200', muted.status === 200
    && muted.json?.data?.visualConfig?.threshold === 0.9
    && muted.json?.data?.visualConfig?.minClusterPixels === 1000000, muted.status);
  const rMuted = await runRound(project.id);
  const mutedPage = pageOf(rMuted.pages, '布局巡检');
  check('两项同时调高后同一变化不上报', issuesOf(rMuted.issues, mutedPage, 'visual-change').length === 0, {
    issues: issuesOf(rMuted.issues, mutedPage, 'visual-change').length,
    diffPixels: mutedPage?.visualDiff?.diffPixels,
  });
  check('静音轮次仍完成比对（measurement 未跳过）', mutedPage?.visualDiff?.status === 'compared', mutedPage?.visualDiff?.status);

  const restored = await req('PUT', `/api/projects/${project.id}`, {
    visualConfig: { threshold: 0.005, minClusterPixels: 300 },
  });
  check('恢复默认阈值返回 200', restored.status === 200 && restored.json?.data?.visualConfig?.threshold === 0.005, restored.status);
  const rRestored = await runRound(project.id);
  const restoredPage = pageOf(rRestored.pages, '布局巡检');
  const restoredIssues = issuesOf(rRestored.issues, restoredPage, 'visual-change');
  // 探针：该断言曾出现「差异一直在、只本轮没上报」。只记计数无法区分
  // 「未比对」与「比对了但被阈值/抑制态挡住」，故一并记录该轮的差分结果与生效配置。
  const configAfterRestore = (await req('GET', `/api/projects/${project.id}`)).json?.data?.visualConfig;
  check('恢复默认阈值后重新上报 1 条', restoredIssues.length === 1,
    pageGuardDetail(rRestored.pages, '布局巡检', restoredPage, {
      issues: restoredIssues.length,
      diffPixels: restoredPage?.visualDiff?.diffPixels ?? null,
      status: restoredPage?.visualDiff?.status ?? null,
      suppressed: restoredPage?.visualDiff?.suppressed ?? null,
      suppressedBy: restoredPage?.visualDiff?.suppressedBy ?? null,
      configAfterRound: {
        threshold: configAfterRestore?.threshold ?? null,
        minClusterPixels: configAfterRestore?.minClusterPixels ?? null,
        enabled: configAfterRestore?.enabled ?? null,
      },
      inspectionStatus: rRestored.progress?.status ?? null,
    }));

  /* ------------------- 5. 基线来源校验（T2 审查 P3）与人工覆盖 ------------------- */
  const wrongPage = pageOf(rRestored.pages, '系统设置');
  const crossOverride = wrongPage
    ? await req('POST', `/api/projects/${project.id}/baselines`, {
      routePath: '/layout',
      pageResultId: wrongPage.id,
    })
    : { status: null, json: null };
  check('跨页截图覆盖基线返回 400 BASELINE_SOURCE_INVALID',
    Boolean(wrongPage)
      && crossOverride.status === 400
      && crossOverride.json?.error?.code === 'BASELINE_SOURCE_INVALID',
    pageGuardDetail(rRestored.pages, '系统设置', wrongPage, {
      status: crossOverride.status,
      code: crossOverride.json?.error?.code,
    }));

  const override = restoredPage
    ? await req('POST', `/api/projects/${project.id}/baselines`, {
      routePath: '/layout',
      pageResultId: restoredPage.id,
    })
    : { status: null, json: null };
  check('同页截图人工覆盖基线返回 200 且 source=manual',
    Boolean(restoredPage)
      && override.status === 200
      && override.json?.data?.source === 'manual',
    pageGuardDetail(rRestored.pages, '布局巡检', restoredPage, {
      status: override.status,
      source: override.json?.data?.source,
      error: override.json?.error,
    }));

  const rAfterOverride = await runRound(project.id);
  const afterOverridePage = pageOf(rAfterOverride.pages, '布局巡检');
  check('人工覆盖基线后再次巡检 0 条视觉缺陷',
    issuesOf(rAfterOverride.issues, afterOverridePage, 'visual-change').length === 0
      && afterOverridePage?.visualDiff?.status === 'compared'
      && afterOverridePage?.visualDiff?.diffPixels === 0, {
      status: afterOverridePage?.visualDiff?.status,
      diffPixels: afterOverridePage?.visualDiff?.diffPixels,
    });

  /* --------------------- 6. 静态布局规则抑制视觉结论 --------------------- */
  const ordersPage = pageOf(rAfterOverride.pages, '订单列表');
  const ordersVisual = issuesOf(rAfterOverride.issues, ordersPage, 'visual-change');
  check('/orders 不出现视觉缺陷', ordersVisual.length === 0, ordersVisual.length);
  check('/orders 已由 R2 报出水平溢出',
    rAfterOverride.issues.some((i) => i.pageResultId === ordersPage?.id && i.ruleId === 'R2_horizontal_overflow'),
    rAfterOverride.issues.filter((i) => i.pageResultId === ordersPage?.id).map((i) => i.ruleId));
  check('/orders visual_diff.suppressedBy 含 R2',
    ordersPage?.visualDiff?.suppressed === true
      && (ordersPage?.visualDiff?.suppressedBy ?? []).includes('R2_horizontal_overflow'), ordersPage?.visualDiff);

  /* --------------------- 7. 项目级关闭时降级为 skipped --------------------- */
  const disabled = await req('PUT', `/api/projects/${project.id}`, { visualConfig: { enabled: false } });
  check('关闭项目视觉比对返回 200', disabled.status === 200 && disabled.json?.data?.visualConfig?.enabled === false, disabled.status);
  const rDisabled = await runRound(project.id);
  const disabledPage = pageOf(rDisabled.pages, '布局巡检');
  check('关闭后 visual_diff.status=skipped reason=disabled',
    disabledPage?.visualDiff?.status === 'skipped' && disabledPage?.visualDiff?.reason === 'disabled', disabledPage?.visualDiff);
  check('关闭后仍保持 0 条视觉缺陷', issuesOf(rDisabled.issues, disabledPage, 'visual-change').length === 0);
  check('关闭后页面结果与巡检任务不受影响',
    disabledPage?.status === 'success' && ['success', 'partial'].includes(rDisabled.progress?.status), {
      pageStatus: disabledPage?.status,
      inspectionStatus: rDisabled.progress?.status,
    });
} catch (err) {
  if (err instanceof EnvBlocked) {
    blockedReason = err.message;
  } else {
    check('冒烟脚本执行未抛错', false, { error: err?.message, stack: err?.stack?.split('\n')[1] });
  }
} finally {
  for (const id of createdProjectIds.filter(Boolean)) {
    try {
      const res = await req('DELETE', `/api/projects/${id}`);
      if (res.status !== 204) console.log(`WARN  清理项目 ${id} 返回 ${res.status}`);
    } catch (err) {
      console.log(`WARN  清理项目 ${id} 失败：${err?.message}`);
    }
  }
  try {
    await setVariant(1);
  } catch (err) {
    console.log(`WARN  恢复靶站变体 1 失败：${err?.message}`);
  }
}

const failed = results.filter((r) => !r.pass);
const passed = results.length - failed.length;

// 环境无效轮：以退出码 3 结束，语义单一（仅“本轮 0 页面/页面缺失”），由聚合脚本计入 blockedRounds
if (blockedReason) {
  console.log(`\n[env-blocked] ${blockedReason}`);
  console.log('本轮判为「环境无效」，不计入签名分母；断言未执行完毕，不据此下结论。');
  process.exit(3);
}

console.log(`\n===== ${passed}/${results.length} 通过 =====`);
if (failed.length) {
  console.log('失败项：');
  for (const item of failed) console.log(' -', item.name);
  process.exit(1);
}
