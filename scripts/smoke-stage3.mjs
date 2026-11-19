// 阶段 3 验收：真实巡检靶站 8 页，校验规则命中、类型覆盖与正常页零误报
const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3001';
const MOCK = process.env.MOCK_BASE ?? 'http://127.0.0.1:4000';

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

// 8 个页面：7 个各带一类缺陷 + 1 个正常对照 + 1 个超时
const routes = [
  { name: '仪表盘', path: '/dashboard' },   // 破图
  { name: '订单列表', path: '/orders' },     // 水平溢出
  { name: '报表中心', path: '/reports' },    // Console 错误 + 接口 500
  { name: '系统设置', path: '/settings' },   // 正常对照
  { name: '遮挡示例', path: '/overlap' },    // 元素遮挡
  { name: '空白页', path: '/empty' },        // 白屏
  { name: '推广位', path: '/clipped' },      // 元素超出视口
  { name: '慢页面', path: '/slow' },         // 超时失败
];

const created = await req('POST', '/api/projects', {
  name: '演示业务系统（阶段3规则验证）',
  baseUrl: MOCK,
  loginUrl: `${MOCK}/login`,
  loginType: 'form',
  username: 'demo',
  password: 'demo123',
  routes,
  aiEnabled: false,
});
check('创建 8 页巡检项目', created.status === 201, created.status);
const project = created.json.data;

const started = await req('POST', `/api/projects/${project.id}/inspections`);
const inspectionId = started.json?.data?.inspectionId;
check('发起巡检', started.status === 202, started.status);

const deadline = Date.now() + 150_000;
let progress = null;
while (Date.now() < deadline) {
  const p = await req('GET', `/api/inspections/${inspectionId}/progress`);
  progress = p.json?.data;
  if (['success', 'partial', 'failed'].includes(progress?.status)) break;
  await new Promise((r) => setTimeout(r, 500));
}
check('8 页跑完（7 成功 1 超时）', progress?.totalPages === 8 && progress?.status === 'partial', {
  status: progress?.status,
  done: progress?.donePages,
});
check('进度中已累计异常数', progress?.issueCount > 0, { issues: progress?.issueCount, high: progress?.highCount });

// ---- 异常列表 ----
const issuesRes = await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=200`);
const issues = issuesRes.json?.data ?? [];
check('异常列表可查询', issuesRes.status === 200 && issues.length > 0, issues.length);

const types = new Set(issues.map((i) => i.type));
const expectedTypes = ['blank', 'overflow', 'out-of-viewport', 'overlap', 'image-broken', 'console-error', 'network-error'];
check('至少覆盖 5 类异常', expectedTypes.filter((t) => types.has(t)).length >= 5, [...types]);
check('7 类缺陷全部命中', expectedTypes.every((t) => types.has(t)), expectedTypes.filter((t) => !types.has(t)));

const byType = (t) => issues.filter((i) => i.type === t);
check('白屏=1', byType('blank').length === 1, byType('blank').length);
check('水平溢出=1', byType('overflow').length === 1, byType('overflow').map((i) => i.title));
check('元素超出视口=1', byType('out-of-viewport').length === 1, byType('out-of-viewport').map((i) => i.selector));
check('元素遮挡=1', byType('overlap').length === 1, byType('overlap').map((i) => i.title));
check('破图=1', byType('image-broken').length === 1, byType('image-broken').length);
check('Console 错误=1', byType('console-error').length === 1, byType('console-error').length);
check('网络异常≥1（5xx）', byType('network-error').some((i) => i.title.includes('5xx')), byType('network-error').map((i) => i.title));

// ---- 正常页零误报 ----
const detail = await req('GET', `/api/inspections/${inspectionId}`);
const settingsPage = detail.json?.data?.pages?.find((p) => p.routeName === '系统设置');
const settingsIssues = issues.filter((i) => i.pageResultId === settingsPage.id);
check('正常页零误报', settingsIssues.length === 0, settingsIssues.map((i) => i.type));

// ---- 证据完整性 ----
check('每条异常都有描述', issues.every((i) => i.description.length > 5));
check('每条异常都有严重度', issues.every((i) => ['high', 'medium', 'low'].includes(i.severity)));
const sevCount = { high: 0, medium: 0, low: 0 };
for (const i of issues) sevCount[i.severity] += 1;
check('存在高危异常', sevCount.high >= 1, sevCount);

// ---- 严重度过滤 ----
const highOnly = await req('GET', `/api/issues?inspectionId=${inspectionId}&severity=high`);
check('按严重度过滤生效', highOnly.json?.data?.every((i) => i.severity === 'high'), highOnly.json?.data?.length);

// ---- 异常详情 ----
const overflowIssue = byType('overflow')[0];
const issueDetail = await req('GET', `/api/issues/${overflowIssue.id}`);
const d = issueDetail.json?.data;
check('异常详情含证据与截图', issueDetail.status === 200 && Boolean(d?.screenshotUrl) && Object.keys(d?.evidence ?? {}).length > 0, {
  selector: d?.selector,
  evidenceKeys: Object.keys(d?.evidence ?? {}),
  screenshot: d?.screenshotUrl,
});
check('异常详情关联原始采集页面', Boolean(d?.pageResultId));

// ---- 页面级异常计数 ----
const reportsPage = detail.json?.data?.pages?.find((p) => p.routeName === '报表中心');
check('单页可关联多个异常', reportsPage?.issueCount === 2, reportsPage?.issueCount);

// ---- 任务汇总 ----
const inspection = detail.json?.data?.inspection;
check('任务异常总数与列表一致', inspection?.issueCount === issues.length, {
  inspection: inspection?.issueCount,
  list: issues.length,
});
check('高危计数与列表一致', inspection?.highCount === sevCount.high, {
  inspection: inspection?.highCount,
  list: sevCount.high,
});

const failed = results.filter((r) => !r.pass);
console.log(`\n===== ${results.length - failed.length}/${results.length} 通过 =====`);
if (failed.length) {
  console.log('失败项：');
  for (const f of failed) console.log(' -', f.name);
  process.exit(1);
}
