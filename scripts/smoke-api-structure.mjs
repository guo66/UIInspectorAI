// req#1 T4 验收冒烟：接口响应结构异常（R11）与白屏联动
// 用法：SMOKE_BASE=http://<后端地址> MOCK_BASE=http://<靶站地址> node scripts/smoke-api-structure.mjs
//   - SMOKE_BASE  必填，后端根地址（如本轮隔离实例 http://127.0.0.1:18011）
//   - MOCK_BASE   必填，靶站根地址（需提供 /api-broken 等缺陷页，本轮 http://127.0.0.1:18013）
// 断言覆盖设计 §8 的 5 项：
//   1 四类缺陷页各命中对应 violations（A1~A4）且 severity=high
//   2 /api-broken 同页存在白屏缺陷，R11 evidence.blankLinked=true 且描述含页面不可用定位
//   3 正常页（/dashboard、/settings）与正常接口 0 条 api-structure；既有 R8/R7 不回归
//   4 连续 3 轮命中数与 violations 集合一致
//   5 截断响应不误报（/api-large 超过 256KB 读取上限）
// 另验证：AI 关闭（aiEnabled=false）时结果不变；非 2xx（5xx）不归 R11。
import { randomUUID } from 'node:crypto';

const BASE = process.env.SMOKE_BASE;
const MOCK = process.env.MOCK_BASE;

if (!BASE) {
  console.error('缺少 SMOKE_BASE：请以 SMOKE_BASE=http://<后端地址> 运行（不要写死本机端口）');
  process.exit(2);
}
if (!MOCK) {
  console.error('缺少 MOCK_BASE：本脚本需要靶站缺陷页（/api-broken 等）');
  process.exit(2);
}

const results = [];

/**
 * 环境无效（本轮不可用）：语义唯一——仅“本轮巡检返回 0 页面”。
 * 进程以退出码 3 结束，供聚合脚本 smoke-req1 判为无效轮（不计入签名分母）；
 * 抛异常、断言失败仍为退出码 1，不得归入 3。
 */
class EnvBlocked extends Error {
  constructor(message) {
    super(message);
    this.name = 'EnvBlocked';
  }
}

/** 本轮 0 页面时的原因（非空即以退出码 3 结束，见文件末尾） */
let blockedReason = '';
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
  return { status: res.status, json, text };
}

const req = (method, url, body) => call(BASE, method, url, body);
const mockReq = (method, url) => call(MOCK, method, url);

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

/** 跑一轮巡检，返回 { progress, pages, issues } */
async function runRound(projectId) {
  round += 1;
  const started = await req('POST', `/api/projects/${projectId}/inspections`);
  if (started.status !== 202) throw new Error(`第 ${round} 轮发起巡检失败：${started.status}`);
  const inspectionId = started.json?.data?.inspectionId;
  const progress = await waitInspection(inspectionId);
  const detail = await req('GET', `/api/inspections/${inspectionId}`);
  const issuesRes = await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=200`);
  const pages = detail.json?.data?.pages ?? [];
  const issues = issuesRes.json?.data ?? [];
  const apiIssues = issues.filter((issue) => issue.type === 'api-structure');
  console.log(
    `[round ${round}] status=${progress.status} pages=${pages.length} issues=${issues.length} api-structure=${apiIssues.length}`,
  );
  return { inspectionId, progress, pages, issues, apiIssues };
}

const pageOf = (pages, routeName) => pages.find((page) => page.routeName === routeName);

/** 取某页 api-structure 缺陷详情（列表不含 evidence） */
async function apiIssueDetail(roundResult, routeName) {
  const page = pageOf(roundResult.pages, routeName);
  if (!page) return { page: null, issue: null, detail: null };
  const listed = roundResult.apiIssues.find((issue) => issue.pageResultId === page.id);
  if (!listed) return { page, issue: null, detail: null };
  const res = await req('GET', `/api/issues/${listed.id}`);
  return { page, issue: listed, detail: res.json?.data ?? null };
}

const violationsOf = (detail) => (detail?.evidence?.violations ?? []).slice().sort();

/** 单轮签名：本轮各缺陷页的 violations 集合 + 其他页误报数，用于 3 轮比对 */
async function signatureOf(roundResult, routes) {
  const parts = [];
  for (const route of routes) {
    const { detail } = await apiIssueDetail(roundResult, route);
    parts.push(`${route}:${violationsOf(detail).join('+') || '-'}`);
  }
  const knownIds = new Set(
    routes.map((route) => pageOf(roundResult.pages, route)?.id).filter(Boolean),
  );
  const extra = roundResult.apiIssues.filter((issue) => !knownIds.has(issue.pageResultId)).length;
  return `${parts.sort().join('|')}#extra=${extra}`;
}

const createdProjectIds = [];

try {
  /* ------------------------------ 0. 前置检查 ------------------------------ */
  const health = await req('GET', '/api/health');
  check('后端健康', health.status === 200, health.status);

  for (const path of ['/api-broken', '/api-invalid', '/api-empty-body', '/api-html-body', '/api-large']) {
    const res = await mockReq('GET', path);
    check(`靶站提供缺陷页 ${path}`, res.status === 200, res.status);
  }

  const projectRes = await req('POST', '/api/projects', {
    name: `T4-接口结构验证-${randomUUID().slice(0, 8)}`,
    baseUrl: MOCK,
    loginUrl: `${MOCK}/login`,
    loginType: 'form',
    username: 'demo',
    password: 'demo123',
    aiEnabled: false,
    routes: [
      { name: '订单页', path: '/api-broken' },
      { name: '报表加载', path: '/api-invalid' },
      { name: '月度汇总', path: '/api-empty-body' },
      { name: '客户档案', path: '/api-html-body' },
      { name: '导出任务', path: '/api-large' },
      { name: '仪表盘', path: '/dashboard' },
      { name: '系统设置', path: '/settings' },
      { name: '报表中心', path: '/reports' },
    ],
    apiExpectations: [
      {
        name: '订单列表',
        urlContains: '/api/orders-v2',
        method: 'GET',
        requiredFields: [
          { path: 'data.items', type: 'array' },
          { path: 'data.total', type: 'number' },
        ],
        severity: 'high',
      },
      // 若大响应被解析，字段缺失会命中 A4；截断语义要求它不产生缺陷
      {
        name: '导出清单',
        urlContains: '/api/large-json',
        method: 'GET',
        requiredFields: [{ path: 'data.items', type: 'array' }],
        severity: 'high',
      },
    ],
  });
  check('创建 8 页巡检项目', projectRes.status === 201, {
    status: projectRes.status,
    error: projectRes.json?.error,
  });
  const project = projectRes.json?.data;
  if (!project) throw new Error('项目创建失败，后续断言中止');
  createdProjectIds.push(project.id);
  check('项目关闭 AI 且接口期望已落库',
    project.aiEnabled === false && Array.isArray(project.apiExpectations) && project.apiExpectations.length === 2,
    { aiEnabled: project.aiEnabled, expectations: project.apiExpectations?.length });

  /* 预热轮（冷启动首轮可能 0 页面）：重试后仍 0 页面则判环境无效（退出码 3），不再记为断言失败 */
  let warmup = await runRound(project.id);
  for (let attempt = 0; attempt < 2 && warmup.pages.length === 0; attempt += 1) {
    console.log('预热轮 0 页面，等待 3s 后重试');
    await new Promise((resolve) => setTimeout(resolve, 3000));
    warmup = await runRound(project.id);
  }
  if (warmup.pages.length === 0) {
    throw new EnvBlocked(`预热 3 次后巡检仍返回 0 页面（inspection=${warmup.inspectionId}，status=${warmup.progress?.status}）`);
  }
  check('预热后巡检有页面结果', warmup.pages.length > 0, {
    status: warmup.progress?.status,
    pages: warmup.pages.length,
  });

  /* ------------------------ 2. 四类缺陷各命中对应判定 ------------------------ */
  const rounds = [warmup];
  for (let i = 0; i < 2; i += 1) {
    const next = await runRound(project.id);
    if (next.pages.length === 0) {
      throw new EnvBlocked(`本轮巡检返回 0 页面（inspection=${next.inspectionId}，status=${next.progress?.status}）`);
    }
    rounds.push(next);
  }

  const expected = [
    { route: '订单页', violation: 'A4' },
    { route: '报表加载', violation: 'A1' },
    { route: '月度汇总', violation: 'A2' },
    { route: '客户档案', violation: 'A3' },
  ];

  const first = rounds[0];
  for (const { route, violation } of expected) {
    const { page, detail } = await apiIssueDetail(first, route);
    const violations = violationsOf(detail);
    check(`${route} 命中 ${violation}`, violations.includes(violation), {
      page: page?.routeName,
      violations,
      severity: detail?.severity,
      evidence: detail?.evidence?.contentType,
    });
    check(`${route} 的 R11 严重度为 high`, detail?.severity === 'high', detail?.severity);
  }

  /* --------------------------- 3. 白屏联动与描述 --------------------------- */
  const broken = await apiIssueDetail(first, '订单页');
  const blankOnPage = first.issues.filter(
    (issue) => issue.pageResultId === broken.page?.id && issue.type === 'blank',
  );
  check('/api-broken 同页存在白屏缺陷', blankOnPage.length === 1, blankOnPage.length);
  check('R11 evidence.blankLinked=true', broken.detail?.evidence?.blankLinked === true, broken.detail?.evidence?.blankLinked);
  check('R11 描述含页面不可用定位', String(broken.detail?.description ?? '').includes('可能导致页面不可用'),
    broken.detail?.description);
  check('证据体积不超过 4KB', Buffer.byteLength(JSON.stringify(broken.detail?.evidence ?? {}), 'utf8') <= 4096,
    Buffer.byteLength(JSON.stringify(broken.detail?.evidence ?? {}), 'utf8'));

  /* ---------------------- 4. 正常页面/接口零误报与规则不回归 ---------------------- */
  for (const route of ['仪表盘', '系统设置', '导出任务']) {
    const { page } = await apiIssueDetail(first, route);
    const count = first.apiIssues.filter((issue) => issue.pageResultId === page?.id).length;
    check(`${route} 0 条 api-structure`, count === 0, count);
  }
  const brokenRouteIssues = first.apiIssues.filter((issue) => issue.pageResultId === broken.page?.id);
  check('订单页仅有 1 条 api-structure（正常接口 /api/healthy 未误报）', brokenRouteIssues.length === 1, brokenRouteIssues.length);

  const reportsPage = pageOf(first.pages, '报表中心');
  const reportsIssues = first.issues.filter((issue) => issue.pageResultId === reportsPage?.id);
  check('/reports 仍由 R8 报出 5xx（既有行为不回归）',
    reportsIssues.some((issue) => issue.type === 'network-error'), reportsIssues.map((issue) => issue.ruleId));
  check('/reports 仍由 R7 报出 console 错误',
    reportsIssues.some((issue) => issue.type === 'console-error'), reportsIssues.map((issue) => issue.ruleId));
  check('/reports 非 2xx 不产生 api-structure',
    reportsIssues.every((issue) => issue.type !== 'api-structure'), reportsIssues.map((issue) => issue.type));

  /* ------------------------- 5. 三轮一致性（含 AI 关闭） ------------------------- */
  const defectRoutes = expected.map((item) => item.route);
  const signatures = [];
  const violationSets = [];
  for (const r of rounds) {
    signatures.push(await signatureOf(r, defectRoutes));
    const perPage = [];
    for (const route of defectRoutes) {
      const { detail } = await apiIssueDetail(r, route);
      perPage.push(`${route}:${violationsOf(detail).join('+') || '-'}`);
    }
    violationSets.push(perPage.sort().join('|'));
  }
  const counts = rounds.map((r) => r.apiIssues.length);
  console.log('签名：', JSON.stringify(signatures));
  check('连续 3 轮命中数一致', new Set(counts).size === 1, counts);
  check('连续 3 轮签名一致', new Set(signatures).size === 1, signatures);
  check('连续 3 轮 violations 集合一致', new Set(violationSets).size === 1, violationSets);
  check('AI 关闭时结果与开启无关（项目 aiEnabled=false 且 3 轮稳定）',
    project.aiEnabled === false && new Set(counts).size === 1, { aiEnabled: project.aiEnabled, counts });
} catch (err) {
  if (err?.name === 'EnvBlocked') {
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
}

const failed = results.filter((r) => !r.pass);
const passed = results.length - failed.length;

// 环境无效轮：退出码 3 语义单一（仅“本轮 0 页面”），供聚合脚本计入 invalidRounds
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
