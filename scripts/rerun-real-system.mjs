// 复跑真实系统（复用已有项目，不重复创建）
// 用法：SMOKE_BASE=http://<后端主机>:<后端端口> [WEB_BASE=http://<前端主机>:<前端端口>] node scripts/rerun-real-system.mjs
// 说明：新入口请优先用 scripts/real-system-8pages.mjs（会输出逐页 JSON）；本脚本仅保留“复用项目快速复跑”。
const BASE = (process.env.SMOKE_BASE ?? '').trim();
if (!BASE) {
  console.error('✗ 缺少 SMOKE_BASE：后端根地址，例如 http://<后端主机>:<后端端口>（不写死在脚本里）');
  process.exit(2);
}
const WEB = (process.env.WEB_BASE ?? '').trim().replace(/\/+$/, '');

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
if (WEB) console.log(`报告链接: ${WEB}/reports/${inspectionId}`);
else console.log(`巡检 ID: ${inspectionId}（未设置 WEB_BASE，不输出报告链接）`);
