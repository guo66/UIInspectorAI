// req#1 T2 验收冒烟：增强配置读写、校验矩阵、基线 API、数据库迁移
// 用法：SMOKE_BASE=http://<后端地址> [MOCK_BASE=http://<靶站地址>] node scripts/smoke-enhancement-config.mjs
//   后端与靶站地址、数据库文件均由环境变量注入，脚本不写死主机与端口：
//   - SMOKE_BASE  必填，后端根地址（如本轮工作区 http://127.0.0.1:18001）
//   - MOCK_BASE   可选，靶站根地址；提供时执行基线人工覆盖全流程（需真实巡检）
//   - SMOKE_DB_FILE 可选，SQLite 文件绝对路径；缺省按 DATA_DIR（相对项目根，默认 ./data）推导
import { createRequire } from 'node:module';
import path from 'node:path';

const requireFromServer = createRequire(new URL('../apps/server/package.json', import.meta.url));
const Database = requireFromServer('better-sqlite3');

const BASE = process.env.SMOKE_BASE;
const MOCK = process.env.MOCK_BASE;
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DB_FILE = process.env.SMOKE_DB_FILE
  ? path.resolve(process.env.SMOKE_DB_FILE)
  : path.resolve(REPO_ROOT, process.env.DATA_DIR ?? './data', 'inspector.db');

if (!BASE) {
  console.error('缺少 SMOKE_BASE：请以 SMOKE_BASE=http://<后端地址> 运行（不要写死本机端口）');
  process.exit(2);
}

const results = [];
function check(name, cond, extra) {
  results.push({ name, pass: Boolean(cond) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  -> ' + JSON.stringify(extra) : ''}`);
}
function skip(name, reason) {
  results.push({ name, pass: true, skipped: true });
  console.log(`SKIP  ${name}  -> ${reason}`);
}

async function req(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* 非 JSON 响应（如图片）留空 */
  }
  return { status: res.status, json, text, headers: res.headers };
}

const detailsPaths = (res) => (res.json?.error?.details ?? []).map((d) => d.path);
const createdProjectIds = [];

try {
  /* ---------------------------- 1. 健康检查与迁移 ---------------------------- */
  const health = await req('GET', '/api/health');
  check('GET /api/health 返回 200 且 db=true', health.status === 200 && health.json?.data?.db === true, {
    status: health.status,
  });
  check('health 暴露增强开关（交互/视觉/步数上限）', health.json?.data?.enhancement?.interactionEnabled === true
    && health.json?.data?.enhancement?.visualCompareEnabled === true
    && health.json?.data?.enhancement?.maxStepsPerPage >= 1, health.json?.data?.enhancement);

  try {
    const db = new Database(DB_FILE, { readonly: true });
    const version = db.pragma('user_version', { simple: true });
    const cols = (table) => new Set(db.pragma(`table_info(${table})`).map((c) => c.name));
    const projectCols = cols('projects');
    const pageCols = cols('page_results');
    const baselineTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='visual_baselines'")
      .get();
    const baselineIndex = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_visual_baselines_project'")
      .get();
    db.close();
    check('user_version=2', version === 2, version);
    check(
      'projects 新增 3 个配置列',
      ['interaction_config', 'api_expectations', 'visual_config'].every((c) => projectCols.has(c)),
      [...projectCols].filter((c) => c.includes('config') || c.includes('expect')),
    );
    check(
      'page_results 新增 interaction_log / visual_diff',
      pageCols.has('interaction_log') && pageCols.has('visual_diff'),
      [...pageCols],
    );
    check('visual_baselines 表与索引存在', Boolean(baselineTable) && Boolean(baselineIndex));
  } catch (err) {
    skip('数据库迁移结构核对', `无法读取 ${DB_FILE}：${err.message}（可用 SMOKE_DB_FILE 指定）`);
  }

  /* ---------------------------- 2. 默认值（未配置） ---------------------------- */
  const plain = await req('POST', '/api/projects', {
    name: 'T2-默认值项目',
    baseUrl: 'http://localhost',
    loginType: 'none',
    routes: [
      { name: '首页', path: '/' },
      { name: '设置', path: '/settings' },
    ],
    aiEnabled: false,
  });
  check('创建未配置增强字段的项目返回 201', plain.status === 201, plain.status);
  const plainProject = plain.json?.data;
  if (plainProject) createdProjectIds.push(plainProject.id);
  check('interactionConfig 默认：无步骤、提交关闭', plainProject?.interactionConfig?.submitEnabled === false
    && Array.isArray(plainProject?.interactionConfig?.steps)
    && plainProject.interactionConfig.steps.length === 0, plainProject?.interactionConfig);
  check('apiExpectations 默认空数组', Array.isArray(plainProject?.apiExpectations) && plainProject.apiExpectations.length === 0);
  check('visualConfig 默认：启用、阈值 0.005、容差 16、最小聚类 300',
    plainProject?.visualConfig?.enabled === true
      && plainProject?.visualConfig?.threshold === 0.005
      && plainProject?.visualConfig?.pixelTolerance === 16
      && plainProject?.visualConfig?.minClusterPixels === 300, plainProject?.visualConfig);

  const plainDetail = await req('GET', `/api/projects/${plainProject.id}`);
  check('GET /api/projects/:id 同样返回默认值',
    plainDetail.json?.data?.visualConfig?.threshold === 0.005
      && plainDetail.json?.data?.interactionConfig?.steps?.length === 0);

  /* ------------------------------ 3. 写入与读回 ------------------------------ */
  const fullConfig = {
    interactionConfig: {
      submitEnabled: true,
      steps: [
        { type: 'click', selector: '#btn-save', label: '保存', routePath: '/settings', expect: 'network', timeoutMs: 4000 },
        { type: 'submit', selector: '#submit-ok', label: '提交', routePath: '/settings' },
      ],
    },
    apiExpectations: [
      {
        name: '订单列表',
        urlContains: '/api/orders',
        method: 'GET',
        requiredFields: [
          { path: 'data.items', type: 'array' },
          { path: 'data.total', type: 'number' },
        ],
      },
    ],
    visualConfig: { threshold: 0.02, pixelTolerance: 24 },
  };
  const updated = await req('PUT', `/api/projects/${plainProject.id}`, fullConfig);
  check('PUT 写入三个配置字段返回 200', updated.status === 200, updated.status);
  check('步骤缺省字段补全（expect/timeoutMs）',
    updated.json?.data?.interactionConfig?.steps?.[1]?.expect === 'any'
      && updated.json?.data?.interactionConfig?.steps?.[1]?.timeoutMs === 3000
      && updated.json?.data?.interactionConfig?.steps?.[0]?.timeoutMs === 4000,
    updated.json?.data?.interactionConfig?.steps);
  check('视觉配置部分字段缺省按默认值补齐',
    updated.json?.data?.visualConfig?.threshold === 0.02
      && updated.json?.data?.visualConfig?.enabled === true
      && updated.json?.data?.visualConfig?.minClusterPixels === 300, updated.json?.data?.visualConfig);
  check('期望结构 severity 默认 high', updated.json?.data?.apiExpectations?.[0]?.severity === 'high');

  const reread = await req('GET', `/api/projects/${plainProject.id}`);
  check('配置持久化后读回一致',
    reread.json?.data?.interactionConfig?.steps?.length === 2
      && reread.json?.data?.apiExpectations?.[0]?.urlContains === '/api/orders'
      && reread.json?.data?.visualConfig?.threshold === 0.02);

  /* ------------------------------ 4. 非法配置矩阵 ------------------------------ */
  const invalid = [
    {
      name: '危险选择器（#btn-delete）',
      body: { interactionConfig: { steps: [{ type: 'click', selector: '#btn-delete', routePath: '/' }] } },
      expectPath: 'interactionConfig.steps.0.selector',
    },
    {
      name: '危险选择器（中文 支付）',
      body: { interactionConfig: { steps: [{ type: 'click', selector: '#btn-支付', routePath: '/' }] } },
      expectPath: 'interactionConfig.steps.0.selector',
    },
    {
      name: '单页第 6 步',
      body: {
        interactionConfig: {
          steps: Array.from({ length: 6 }, (_, i) => ({ type: 'click', selector: `#btn-${i}`, routePath: '/' })),
        },
      },
      expectPath: 'interactionConfig.steps.5.routePath',
    },
    {
      name: 'submit 步骤但未启用提交',
      body: { interactionConfig: { submitEnabled: false, steps: [{ type: 'submit', selector: '#submit', routePath: '/' }] } },
      expectPath: 'interactionConfig.steps.0.type',
    },
    {
      name: 'routePath 不在项目路由中',
      body: { interactionConfig: { steps: [{ type: 'click', selector: '#btn-x', routePath: '/not-exist' }] } },
      expectPath: 'interactionConfig.steps.0.routePath',
    },
    {
      name: '期望字段 path 非法',
      body: { apiExpectations: [{ urlContains: '/api/x', requiredFields: [{ path: 'data..items', type: 'array' }] }] },
      expectPath: 'apiExpectations.0.requiredFields.0.path',
    },
    {
      name: '视觉阈值越界',
      body: { visualConfig: { threshold: 1.5 } },
      expectPath: 'visualConfig.threshold',
    },
  ];

  for (const item of invalid) {
    const res = await req('PUT', `/api/projects/${plainProject.id}`, item.body);
    const paths = detailsPaths(res);
    check(`${item.name} → 400 且 details 定位字段`,
      res.status === 400 && paths.some((p) => String(p).startsWith(item.expectPath)),
      { status: res.status, paths, message: res.json?.error?.message });
  }

  const afterInvalid = await req('GET', `/api/projects/${plainProject.id}`);
  check('非法请求不破坏既有配置',
    afterInvalid.json?.data?.interactionConfig?.steps?.length === 2
      && afterInvalid.json?.data?.visualConfig?.threshold === 0.02);

  /* --------------------------- 5. 基线 API（需靶站） --------------------------- */
  if (!MOCK) {
    skip('基线人工覆盖全流程', '未提供 MOCK_BASE，跳过需要真实巡检的基线用例');
  } else {
    const baselineProjectRes = await req('POST', '/api/projects', {
      name: 'T2-基线项目',
      baseUrl: MOCK,
      loginType: 'none',
      routes: [
        { name: '登录页', path: '/login' },
        { name: '设置', path: '/settings' },
      ],
      aiEnabled: false,
    });
    check('创建靶站项目返回 201', baselineProjectRes.status === 201, baselineProjectRes.status);
    const baselineProject = baselineProjectRes.json?.data;
    createdProjectIds.push(baselineProject.id);

    const started = await req('POST', `/api/projects/${baselineProject.id}/inspections`);
    check('发起巡检返回 202', started.status === 202, started.status);
    const inspectionId = started.json?.data?.inspectionId;

    const deadline = Date.now() + 150_000;
    let progress = null;
    while (Date.now() < deadline) {
      const res = await req('GET', `/api/inspections/${inspectionId}/progress`);
      progress = res.json?.data;
      if (['success', 'partial', 'failed'].includes(progress?.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    check('巡检结束', ['success', 'partial', 'failed'].includes(progress?.status), progress?.status);

    const detail = await req('GET', `/api/inspections/${inspectionId}`);
    const pages = detail.json?.data?.pages ?? [];
    const routePath = '/login';
    // T3 起首次巡检自动建立基线；人工覆盖必须使用同路由页面的截图（P3 裁定）
    const sourcePage = pages.find(
      (p) => p.status === 'success' && p.screenshotUrl && String(p.url).endsWith(routePath),
    );
    check('存在可用于基线覆盖的成功页截图', Boolean(sourcePage), pages.map((p) => `${p.routeName}:${p.status}`));

    const autoList = await req('GET', `/api/projects/${baselineProject.id}/baselines`);
    const autoBaseline = (autoList.json?.data ?? []).find((b) => b.routePath === routePath);
    check('首次巡检自动建立 auto 基线', autoList.status === 200 && autoBaseline?.source === 'auto', {
      status: autoList.status,
      baselines: (autoList.json?.data ?? []).map((b) => `${b.routePath}:${b.source}`),
    });

    const override = await req('POST', `/api/projects/${baselineProject.id}/baselines`, {
      routePath,
      pageResultId: sourcePage.id,
    });
    check('人工覆盖基线返回 200', override.status === 200, {
      status: override.status,
      error: override.json?.error,
    });
    check('基线记录 source=manual 且含尺寸',
      override.json?.data?.source === 'manual'
        && override.json?.data?.width > 0
        && override.json?.data?.height > 0, override.json?.data);

    const listed = await req('GET', `/api/projects/${baselineProject.id}/baselines`);
    const routeBaselines = (listed.json?.data ?? []).filter((b) => b.routePath === routePath);
    const baseline = routeBaselines[0];
    check('该路由出现 manual 基线且 imageUrl 指向文件接口',
      routeBaselines.length === 1
        && baseline?.source === 'manual'
        && baseline?.routePath === routePath
        && String(baseline?.imageUrl).includes('/api/files/baseline/'), routeBaselines);

    const image = await fetch(BASE + baseline.imageUrl);
    const imageBuf = Buffer.from(await image.arrayBuffer());
    check('基线图片返回 image/png 且为 PNG 数据',
      image.status === 200
        && String(image.headers.get('content-type')).includes('image/png')
        && imageBuf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      { status: image.status, type: image.headers.get('content-type'), bytes: imageBuf.length });

    const again = await req('POST', `/api/projects/${baselineProject.id}/baselines`, {
      routePath,
      pageResultId: sourcePage.id,
    });
    const listedAgain = await req('GET', `/api/projects/${baselineProject.id}/baselines`);
    const againForRoute = (listedAgain.json?.data ?? []).filter((b) => b.routePath === routePath);
    check('重复覆盖同一 routePath 幂等（该路由 1 条且 id 不变）',
      again.status === 200
        && againForRoute.length === 1
        && againForRoute[0]?.id === baseline.id, {
        status: again.status,
        count: againForRoute.length,
      });

    const otherProjectRes = await req('POST', '/api/projects', {
      name: 'T2-跨项目校验',
      baseUrl: MOCK,
      loginType: 'none',
      routes: [{ name: '登录页', path: '/login' }],
      aiEnabled: false,
    });
    const otherProject = otherProjectRes.json?.data;
    createdProjectIds.push(otherProject.id);
    const cross = await req('POST', `/api/projects/${otherProject.id}/baselines`, {
      routePath,
      pageResultId: sourcePage.id,
    });
    check('跨项目 pageResultId 返回 BASELINE_SOURCE_INVALID',
      cross.status === 400 && cross.json?.error?.code === 'BASELINE_SOURCE_INVALID', {
        status: cross.status,
        code: cross.json?.error?.code,
      });

    const unknownRoute = await req('POST', `/api/projects/${baselineProject.id}/baselines`, {
      routePath: '/not-in-routes',
      pageResultId: sourcePage.id,
    });
    check('routePath 不在项目路由时返回 400 校验错误',
      unknownRoute.status === 400 && (detailsPaths(unknownRoute).includes('routePath')), {
        status: unknownRoute.status,
        paths: detailsPaths(unknownRoute),
      });

    const removed = await req('DELETE', `/api/projects/${baselineProject.id}/baselines/${baseline.id}`);
    const afterDelete = await req('GET', `/api/projects/${baselineProject.id}/baselines`);
    const afterDeleteForRoute = (afterDelete.json?.data ?? []).filter((b) => b.routePath === routePath);
    check('删除基线返回 204 且该路由基线清空',
      removed.status === 204 && afterDeleteForRoute.length === 0, {
        status: removed.status,
        count: afterDeleteForRoute.length,
      });
    const imageGone = await req('GET', `/api/files/baseline/${baseline.id}`);
    check('删除后基线图片返回 404', imageGone.status === 404, imageGone.status);
  }
} catch (err) {
  check('冒烟脚本执行未抛错', false, { error: err?.message });
} finally {
  /* ------------------------------ 6. 清理本次创建 ------------------------------ */
  for (const id of createdProjectIds.filter(Boolean)) {
    try {
      const res = await req('DELETE', `/api/projects/${id}`);
      if (res.status !== 204) console.log(`WARN  清理项目 ${id} 返回 ${res.status}`);
    } catch (err) {
      console.log(`WARN  清理项目 ${id} 失败：${err?.message}`);
    }
  }
}

const failed = results.filter((r) => !r.pass);
const passed = results.filter((r) => r.pass && !r.skipped).length;
const skippedCount = results.filter((r) => r.skipped).length;
console.log(`\n===== ${passed}/${results.length - skippedCount} 通过${skippedCount ? `，跳过 ${skippedCount} 项（需 MOCK_BASE）` : ''} =====`);
if (failed.length) {
  console.log('失败项：');
  for (const item of failed) console.log(' -', item.name);
  process.exit(1);
}
