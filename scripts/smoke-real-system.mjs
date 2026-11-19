// 真实内网系统接入验证：两步登录（账号密码 → 选机构「2.5.1机构」→ 确认）→ 巡检「工作台」
const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3001';
const TARGET = 'http://192.168.2.81:8000';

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

const created = await req('POST', '/api/projects', {
  name: '心吉康心血管健康综合管理平台（真实系统）',
  baseUrl: TARGET,
  loginUrl: `${TARGET}/login`,
  loginType: 'form',
  username: '15808232526',
  password: 'X12345678',
  loginConfig: {
    usernameSelector: '#mobile',
    passwordSelector: '#password',
    submitSelector: 'button.ant-btn-primary',
    postLoginClicks: ['text=2.5.1机构', 'button.ant-btn-primary:has-text("确")'],
    successSelector: 'text=工作台',
  },
  routes: [{ name: '工作台', path: '/login#/workpanel' }],
  aiEnabled: true,
});
check('创建真实系统项目', created.status === 201, created.status);
if (created.status !== 201) {
  console.log(created.text);
  process.exit(1);
}
const project = created.json.data;

const started = await req('POST', `/api/projects/${project.id}/inspections`);
check('发起巡检', started.status === 202, started.status);
const inspectionId = started.json?.data?.inspectionId;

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
const inspection = detail?.inspection;
const pages = detail?.pages ?? [];
const issues = (await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=100`)).json?.data ?? [];

console.log('\n=== 任务 ===');
console.log(`状态: ${inspection?.status} | 页面: ${inspection?.passedPages}/${inspection?.totalPages} | 异常: ${inspection?.issueCount}（高危 ${inspection?.highCount}）`);
if (inspection?.error) console.log('错误:', inspection.error);

console.log('\n=== 页面结果 ===');
for (const p of pages) {
  console.log(`- ${p.routeName} [${p.status}] http=${p.httpStatus ?? '-'} load=${p.loadMs ?? '-'}ms issues=${p.issueCount}`);
  console.log(`  url=${p.url}`);
  if (p.error) console.log(`  error=${p.error.slice(0, 300)}`);
  if (p.screenshotUrl) console.log(`  screenshot=${BASE}${p.screenshotUrl}`);
}

console.log('\n=== 异常 ===');
for (const i of issues) {
  console.log(`- [${i.severity}] ${i.title} (type=${i.type}, ai=${i.aiStatus})`);
}
if (issues.length === 0) console.log('（未发现异常）');

check('巡检未整体失败', inspection?.status !== 'failed', inspection?.status);
check('页面采集成功', pages.some((p) => p.status === 'success'), pages.map((p) => p.status));
check('产出截图', pages.some((p) => p.screenshotUrl));

// 确认采集到的确实是「工作台」页面
const pageRaw = pages[0] ? await req('GET', `/api/pages/${pages[0].id}`) : null;
const dom = pageRaw?.json?.data?.domSummary;
console.log('\n=== 采集到的页面 ===');
console.log('title:', dom?.title);
console.log('正文片段:', (dom?.bodyTextSample ?? '').slice(0, 200));
check('页面标题为心吉康平台', (dom?.title ?? '').includes('心吉康'), dom?.title);
check('页面为工作台', (dom?.bodyTextSample ?? '').includes('工作台'), (dom?.bodyTextSample ?? '').slice(0, 40));
check(
  '工作台内容已渲染（指标总览/患者概览）',
  /指标总览|患者概览|患者人数/.test(dom?.bodyTextSample ?? ''),
  (dom?.bodyTextSample ?? '').match(/指标总览|患者概览|患者人数/)?.[0],
);

if (issues.length > 0) {
  const issueDetail = (await req('GET', `/api/issues/${issues[0].id}`)).json?.data;
  check('真实 AI 完成诊断', Boolean(issueDetail?.diagnosis), issueDetail?.diagnosis?.model);
}

const failed = results.filter((r) => !r.pass);
console.log(`\n===== ${results.length - failed.length}/${results.length} 通过 =====`);
console.log(`报告链接: http://localhost:5173/reports/${inspectionId}`);
