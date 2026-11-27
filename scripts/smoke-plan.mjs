// 巡检方案冒烟：自动建版本 → 页面变更生成新版本 → 任务绑定方案版本
const BASE = process.env.SMOKE_BASE;
const MOCK = process.env.MOCK_BASE;

if (!BASE || !MOCK) {
  console.error('[env] 缺少 SMOKE_BASE / MOCK_BASE');
  process.exit(2);
}

const results = [];
const check = (name, condition, extra) => {
  results.push({ name, pass: Boolean(condition) });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${extra === undefined ? '' : `  -> ${JSON.stringify(extra)}`}`);
};

async function request(path, options = {}) {
  const response = await fetch(BASE.replace(/\/+$/, '') + path, options);
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* 非 JSON 由断言处理 */
  }
  return { status: response.status, json, text };
}

const created = await request('/api/projects', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    name: `plan-smoke-${Date.now()}`,
    baseUrl: MOCK,
    loginType: 'none',
    routes: [
      { name: '订单', path: '/orders' },
      { name: '报表', path: '/reports' },
    ],
    aiEnabled: false,
  }),
});
const project = created.json?.data;
check('创建项目', created.status === 201 && Boolean(project?.id), created.status);

const active1 = await request(`/api/projects/${project.id}/plans/active`);
check('自动生成并激活 v1', active1.json?.data?.revision === 1 && active1.json?.data?.status === 'active');
check('方案包含 2 页', active1.json?.data?.plan?.pages?.length === 2, active1.json?.data?.plan?.pages?.length);
check(
  '页面带 canonical 身份',
  active1.json?.data?.plan?.pages?.every((page) => typeof page.canonical === 'string' && page.canonical.startsWith('/')),
);

const updated = await request(`/api/projects/${project.id}`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    routes: [
      { name: '订单', path: '/orders' },
      { name: '报表', path: '/reports' },
      { name: '设置', path: '/settings' },
    ],
  }),
});
check('更新项目页面', updated.status === 200);

const active2 = await request(`/api/projects/${project.id}/plans/active`);
check('页面变更生成 v2', active2.json?.data?.revision === 2, active2.json?.data?.revision);
check('v2 包含 3 页', active2.json?.data?.plan?.pages?.length === 3, active2.json?.data?.plan?.pages?.length);

const plans = await request(`/api/projects/${project.id}/plans`);
const statuses = (plans.json?.data ?? []).map((plan) => `${plan.revision}:${plan.status}`);
check('历史版本保留且旧版归档', statuses.includes('1:archived') && statuses.includes('2:active'), statuses.join(','));

const started = await request(`/api/projects/${project.id}/inspections`, { method: 'POST' });
const inspectionId = started.json?.data?.inspectionId;
check('发起巡检', started.status === 202 && Boolean(inspectionId), started.status);

let done = null;
for (let i = 0; i < 40; i += 1) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  const progress = await request(`/api/inspections/${inspectionId}/progress`);
  done = progress.json?.data;
  if (done && done.status !== 'pending' && done.status !== 'running') break;
}
check('巡检完成', done?.status === 'success' || done?.status === 'partial', done?.status);

const detail = await request(`/api/inspections/${inspectionId}`);
check('任务绑定方案 v2', detail.json?.data?.inspection?.planVersion === 2, detail.json?.data?.inspection?.planVersion);
check('任务按方案执行 3 页', detail.json?.data?.inspection?.totalPages === 3, detail.json?.data?.inspection?.totalPages);

if (project?.id) {
  await request(`/api/projects/${project.id}`, { method: 'DELETE' });
}

const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exitCode = failed.length === 0 ? 0 : 1;
