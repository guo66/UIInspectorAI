// 页面发现冒烟：登录扫链接 → 草稿改名/启停 → 激活 → 按方案执行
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
    name: `discover-smoke-${Date.now()}`,
    baseUrl: MOCK,
    loginUrl: `${MOCK.replace(/\/+$/, '')}/login`,
    loginType: 'form',
    username: 'demo',
    password: 'demo123',
    routes: [{ name: '订单', path: '/orders' }],
    aiEnabled: false,
  }),
});
const project = created.json?.data;
check('创建项目', created.status === 201 && Boolean(project?.id), created.status);

const discovered = await request(`/api/projects/${project.id}/plans/discover`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: '{}',
});
const draft = discovered.json?.data?.plan;
check('发现接口返回 201', discovered.status === 201, discovered.status);
check('生成草稿方案', draft?.status === 'draft', draft?.status);
check('发现多个页面', (draft?.plan?.pages?.length ?? 0) >= 3, draft?.plan?.pages?.length);
check(
  '包含现有页面与发现页面',
  (draft?.plan?.pages ?? []).some((page) => page.path === '/orders') &&
    (draft?.plan?.pages ?? []).some((page) => page.path === '/reports'),
  (draft?.plan?.pages ?? []).map((page) => page.path),
);

const draftPages = (draft?.plan?.pages ?? []).map((page) => ({
  id: page.id,
  name: page.path === '/orders' ? '订单（发现）' : page.name,
  enabled: page.path === '/orders',
}));
const updated = await request(`/api/projects/${project.id}/plans/${draft.id}`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ pages: draftPages }),
});
check('保存草稿', updated.status === 200 && updated.json?.data?.status === 'draft', updated.status);
check(
  '改名与启停生效',
  (updated.json?.data?.plan?.pages ?? []).find((page) => page.path === '/orders')?.name === '订单（发现）' &&
    (updated.json?.data?.plan?.pages ?? []).filter((page) => page.enabled).length === 1,
);

const activated = await request(`/api/projects/${project.id}/plans/${draft.id}/activate`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: '{}',
});
check('激活草稿', activated.status === 200 && activated.json?.data?.status === 'active', activated.status);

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
check('只执行启用的 1 页', done?.totalPages === 1 && done?.donePages === 1, {
  total: done?.totalPages,
  done: done?.donePages,
});

await request(`/api/projects/${project.id}`, { method: 'DELETE' });

const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exitCode = failed.length === 0 ? 0 : 1;
