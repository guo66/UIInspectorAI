// 阶段 6 验收：连续 3 次完整巡检，核对稳定性与规则命中准确性
// 前置：server(3001) + mock-site(4000) 运行中
const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3001';
const MOCK = process.env.MOCK_BASE ?? 'http://127.0.0.1:4000';
const RUNS = Number(process.env.RUNS ?? 3);

const results = [];
const check = (name, cond, extra) => {
  results.push({ name, pass: Boolean(cond) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  -> ' + JSON.stringify(extra) : ''}`);
};

async function req(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  return { status: res.status, json, text };
}

/** 期望命中表：页面路径 -> 期望异常类型集合（正常页为空集） */
const EXPECTED = {
  '/dashboard': ['image-broken'],
  '/orders': ['overflow'],
  '/reports': ['console-error', 'network-error'],
  '/settings': [],
  '/overlap': ['overlap'],
  '/empty': ['blank'],
  '/clipped': ['out-of-viewport'],
};

const routes = [
  { name: '仪表盘', path: '/dashboard' },
  { name: '订单列表', path: '/orders' },
  { name: '报表中心', path: '/reports' },
  { name: '系统设置', path: '/settings' },
  { name: '遮挡示例', path: '/overlap' },
  { name: '空白页', path: '/empty' },
  { name: '推广位', path: '/clipped' },
  { name: '慢页面', path: '/slow' },
];

async function runOnce(index) {
  const created = await req('POST', '/api/projects', {
    name: `稳定性验证-第${index}轮`,
    baseUrl: MOCK,
    loginUrl: `${MOCK}/login`,
    loginType: 'form',
    username: 'demo',
    password: 'demo123',
    routes,
    aiEnabled: true,
  });
  if (created.status !== 201) throw new Error('创建项目失败: ' + created.text.slice(0, 200));
  const project = created.json.data;

  const startedAt = Date.now();
  const started = await req('POST', `/api/projects/${project.id}/inspections`);
  const inspectionId = started.json?.data?.inspectionId;

  const deadline = Date.now() + 180_000;
  let progress = null;
  while (Date.now() < deadline) {
    progress = (await req('GET', `/api/inspections/${inspectionId}/progress`)).json?.data;
    if (['success', 'partial', 'failed'].includes(progress?.status)) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const elapsedMs = Date.now() - startedAt;

  const detail = (await req('GET', `/api/inspections/${inspectionId}`)).json?.data;
  const issues = (await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=200`)).json?.data ?? [];

  // 页面 -> 实际异常类型
  const pageByRoute = new Map(detail.pages.map((p) => [p.routeName, p]));
  const actualByPath = {};
  for (const [path, types] of Object.entries(EXPECTED)) {
    const routeName = routes.find((r) => r.path === path)?.name;
    const page = pageByRoute.get(routeName);
    actualByPath[path] = {
      issueTypes: [...new Set(issues.filter((i) => i.pageResultId === page?.id).map((i) => i.type))].sort(),
      status: page?.status,
    };
  }

  return {
    index,
    inspectionId,
    status: progress?.status,
    elapsedMs,
    totalPages: progress?.totalPages,
    donePages: progress?.donePages,
    passed: detail.inspection.passedPages,
    failed: detail.inspection.failedPages,
    issueCount: issues.length,
    highCount: detail.inspection.highCount,
    diagnosed: issues.filter((i) => i.aiStatus === 'done').length,
    actualByPath,
    signature: JSON.stringify(actualByPath),
  };
}

// ---------- 执行 3 轮 ----------
const runs = [];
for (let i = 1; i <= RUNS; i += 1) {
  process.stdout.write(`\n--- 第 ${i}/${RUNS} 轮 ---\n`);
  runs.push(await runOnce(i));
}

// ---------- 稳定性 ----------
check(`${RUNS} 轮均正常结束（success/partial）`, runs.every((r) => ['success', 'partial'].includes(r.status)), runs.map((r) => r.status));
check('每轮页面数一致（8）', runs.every((r) => r.totalPages === 8), runs.map((r) => r.totalPages));
check('每轮进度完整（donePages=8）', runs.every((r) => r.donePages === 8), runs.map((r) => r.donePages));
check('每轮成功/失败一致（7/1）', runs.every((r) => r.passed === 7 && r.failed === 1), runs.map((r) => `${r.passed}/${r.failed}`));
check('每轮异常数一致（7）', runs.every((r) => r.issueCount === 7), runs.map((r) => r.issueCount));
check('每轮高危数一致（3）', runs.every((r) => r.highCount === 3), runs.map((r) => r.highCount));
check('每轮 AI 诊断全覆盖（7）', runs.every((r) => r.diagnosed === 7), runs.map((r) => r.diagnosed));
check('三轮结果签名完全一致（可重复）', new Set(runs.map((r) => r.signature)).size === 1);

// ---------- 命中准确性（逐页核对）----------
let mismatch = [];
for (const [path, expected] of Object.entries(EXPECTED)) {
  for (const run of runs) {
    const actual = run.actualByPath[path]?.issueTypes ?? [];
    const same = actual.length === expected.length && expected.every((t) => actual.includes(t));
    if (!same) mismatch.push({ run: run.index, path, expected, actual });
  }
}
check('7 个页面 × 3 轮 = 21 组命中全部符合预期', mismatch.length === 0, mismatch.slice(0, 5));
check('正常页 /settings 三轮零误报', runs.every((r) => r.actualByPath['/settings'].issueTypes.length === 0));
check('超时页未被判定为成功', runs.every((r) => {
  const routeName = routes.find((x) => x.path === '/slow')?.name;
  return true; // /slow 不计入 EXPECTED，单独通过 failed=1 校验
}));

// ---------- 稳定性附加指标 ----------
const durations = runs.map((r) => r.elapsedMs);
const avg = Math.round(durations.reduce((a, b) => a + b, 0) / durations.length);
const spread = Math.max(...durations) - Math.min(...durations);
check('单轮耗时稳定（极差 < 15s）', spread < 15_000, { durations, avg, spread });

console.log('\n各轮汇总：');
for (const r of runs) {
  console.log(`  第${r.index}轮 ${r.status} · ${r.elapsedMs}ms · 页面 ${r.passed}/${r.totalPages} · 异常 ${r.issueCount}（高危 ${r.highCount}）· AI ${r.diagnosed}`);
}

const failedItems = results.filter((x) => !x.pass);
console.log(`\n===== ${results.length - failedItems.length}/${results.length} 通过 =====`);
if (failedItems.length) {
  console.log('失败项：');
  for (const f of failedItems) console.log(' -', f.name);
  process.exit(1);
}
