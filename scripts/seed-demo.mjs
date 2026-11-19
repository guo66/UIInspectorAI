// 演示数据准备：创建演示项目并发起一次完整巡检（8 页，含 7 类缺陷）
// 用法：先 node scripts/reset-data.mjs --all，再 node scripts/seed-demo.mjs
const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3001';
const MOCK = process.env.MOCK_BASE ?? 'http://127.0.0.1:4000';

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

// 靶站可达性
const loginPage = await fetch(`${MOCK}/login`).catch(() => null);
if (!loginPage?.ok) {
  console.error(`靶站不可达：${MOCK}，请先运行 node seed/mock-site/server.mjs`);
  process.exit(1);
}

const created = await req('POST', '/api/projects', {
  name: '演示业务系统',
  baseUrl: MOCK,
  loginUrl: `${MOCK}/login`,
  loginType: 'form',
  username: 'demo',
  password: 'demo123',
  routes: [
    { name: '仪表盘', path: '/dashboard' },
    { name: '订单列表', path: '/orders' },
    { name: '报表中心', path: '/reports' },
    { name: '系统设置', path: '/settings' },
    { name: '遮挡示例', path: '/overlap' },
    { name: '空白页', path: '/empty' },
    { name: '推广位', path: '/clipped' },
    { name: '慢页面', path: '/slow' },
  ],
  aiEnabled: true,
});
if (created.status !== 201) {
  console.error('创建项目失败：', created.text.slice(0, 300));
  process.exit(1);
}
const project = created.json.data;
console.log(`已创建项目：${project.name}（${project.id}）`);

const started = await req('POST', `/api/projects/${project.id}/inspections`);
const inspectionId = started.json?.data?.inspectionId;
console.log(`已发起巡检：${inspectionId}`);

const deadline = Date.now() + 180_000;
let progress = null;
while (Date.now() < deadline) {
  progress = (await req('GET', `/api/inspections/${inspectionId}/progress`)).json?.data;
  process.stdout.write(`\r进度 ${progress?.donePages}/${progress?.totalPages} · ${progress?.status}   `);
  if (['success', 'partial', 'failed'].includes(progress?.status)) break;
  await new Promise((r) => setTimeout(r, 800));
}
console.log('');

const detail = (await req('GET', `/api/inspections/${inspectionId}`)).json?.data;
const issues = (await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=200`)).json?.data ?? [];
const bySeverity = issues.reduce((acc, i) => ((acc[i.severity] = (acc[i.severity] ?? 0) + 1), acc), {});
const byAi = issues.reduce((acc, i) => ((acc[i.aiStatus] = (acc[i.aiStatus] ?? 0) + 1), acc), {});

console.log('\n演示数据就绪：');
console.log(`  巡检 ID：${inspectionId}`);
console.log(`  状态：${detail?.inspection?.status} · 页面 ${detail?.inspection?.passedPages}/${detail?.inspection?.totalPages} 成功`);
console.log(`  异常：${issues.length} 条（高危 ${bySeverity.high ?? 0} / 中危 ${bySeverity.medium ?? 0}）`);
console.log(`  AI：${JSON.stringify(byAi)}`);
console.log(`  报告页：http://localhost:5173/reports/${inspectionId}`);
