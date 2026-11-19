// 复跑真实系统（复用已有项目，不重复创建）
const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3001';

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

const projects = (await req('GET', '/api/projects')).json?.data ?? [];
const project = projects.find((p) => p.name.includes('心吉康'));
if (!project) {
  console.error('未找到真实系统项目');
  process.exit(1);
}

const started = await req('POST', `/api/projects/${project.id}/inspections`);
const inspectionId = started.json?.data?.inspectionId;
console.log('巡检 ID:', inspectionId);

const deadline = Date.now() + 240_000;
let progress = null;
while (Date.now() < deadline) {
  progress = (await req('GET', `/api/inspections/${inspectionId}/progress`)).json?.data;
  process.stdout.write(`\r进度 ${progress?.donePages}/${progress?.totalPages} · ${progress?.status}   `);
  if (['success', 'partial', 'failed'].includes(progress?.status)) break;
  await new Promise((r) => setTimeout(r, 800));
}
console.log('');

const detail = (await req('GET', `/api/inspections/${inspectionId}`)).json?.data;
const issues = (await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=100`)).json?.data ?? [];
console.log(`状态: ${detail?.inspection?.status} | 页面 ${detail?.inspection?.passedPages}/${detail?.inspection?.totalPages} | 异常 ${issues.length}`);

for (const i of issues) console.log(`- [${i.severity}] ${i.type} | ${i.title}`);
if (issues.length === 0) console.log('（本次未发现异常）');

const raw = detail.pages[0] ? (await req('GET', `/api/pages/${detail.pages[0].id}`)).json?.data : null;
console.log('\n采集页面标题:', raw?.domSummary?.title);
console.log('正文片段:', (raw?.domSummary?.bodyTextSample ?? '').slice(0, 60).replace(/\n/g, ' '));
console.log('报告链接: http://localhost:5173/reports/' + inspectionId);
