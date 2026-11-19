// 阶段 2 验收：真实驱动 Playwright 巡检本地靶站，校验 5 类采集产物与容错
// 前置：server(3001) + mock-site(4000) 都在运行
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

// ---------- 1. 准备项目（7 个页面，含 1 个必然超时的 /slow）----------
const routes = [
  { name: '仪表盘', path: '/dashboard' },
  { name: '订单列表', path: '/orders' },
  { name: '报表中心', path: '/reports' },
  { name: '系统设置', path: '/settings' },
  { name: '遮挡示例', path: '/overlap' },
  { name: '空白页', path: '/empty' },
  { name: '慢页面', path: '/slow' },
];

const created = await req('POST', '/api/projects', {
  name: '演示业务系统（阶段2验证）',
  baseUrl: MOCK,
  loginUrl: `${MOCK}/login`,
  loginType: 'form',
  username: 'demo',
  password: 'demo123',
  routes,
  aiEnabled: false,
});
check('创建巡检项目', created.status === 201, created.status);
const project = created.json?.data;

// ---------- 2. 发起巡检 ----------
const started = await req('POST', `/api/projects/${project.id}/inspections`);
check('发起巡检返回 202', started.status === 202, started.status);
const inspectionId = started.json?.data?.inspectionId;

// ---------- 3. 轮询进度 ----------
const deadline = Date.now() + 150_000;
let progress = null;
let sawRunning = false;
let maxDone = 0;
while (Date.now() < deadline) {
  const p = await req('GET', `/api/inspections/${inspectionId}/progress`);
  progress = p.json?.data;
  if (progress?.status === 'running') sawRunning = true;
  if (progress?.donePages > maxDone) maxDone = progress.donePages;
  if (['success', 'partial', 'failed'].includes(progress?.status)) break;
  await new Promise((r) => setTimeout(r, 500));
}

check('进度可轮询到 running 态', sawRunning);
check('任务最终结束', ['success', 'partial', 'failed'].includes(progress?.status), progress?.status);
check('页面总数=7', progress?.totalPages === 7, progress?.totalPages);
check('单页超时不中断整体（status=partial）', progress?.status === 'partial', {
  status: progress?.status,
  done: progress?.donePages,
});

// ---------- 4. 任务详情与页面结果 ----------
const detail = await req('GET', `/api/inspections/${inspectionId}`);
const inspection = detail.json?.data?.inspection;
const pages = detail.json?.data?.pages ?? [];
check('页面结果 7 条', pages.length === 7, pages.length);
check('成功 6 页 / 失败 1 页', inspection?.passedPages === 6 && inspection?.failedPages === 1, {
  passed: inspection?.passedPages,
  failed: inspection?.failedPages,
});

const failedPage = pages.find((p) => p.status === 'failed');
check('失败页为“慢页面”且含超时原因', failedPage?.routeName === '慢页面' && /timeout|Timeout/i.test(failedPage?.error ?? ''), {
  route: failedPage?.routeName,
  error: (failedPage?.error ?? '').slice(0, 80),
});

const okPages = pages.filter((p) => p.status === 'success');
if (okPages.length === 0) {
  console.log('\n没有任何成功页面，后续断言无法进行。失败原因：', failedPage?.error);
  process.exit(1);
}
check('每个成功页都有截图 URL', okPages.every((p) => Boolean(p.screenshotUrl)));
check('每个成功页都有 DOM 快照', okPages.every((p) => p.hasSnapshot === true));
check('每个成功页都记录加载耗时', okPages.every((p) => typeof p.loadMs === 'number' && p.loadMs > 0));
check('记录主文档 HTTP 状态', okPages.every((p) => p.httpStatus === 200), okPages.map((p) => p.httpStatus));

// ---------- 5. 截图与快照文件确实可读 ----------
const shotRes = await fetch(BASE + okPages[0].screenshotUrl);
const shotBuf = Buffer.from(await shotRes.arrayBuffer());
check('截图可下载且为 PNG', shotRes.ok && shotBuf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), {
  status: shotRes.status,
  bytes: shotBuf.length,
});

const snap = await req('GET', `/api/files/snapshot/${okPages[0].id}`);
check('DOM 快照为完整 HTML', snap.status === 200 && snap.text.includes('<!DOCTYPE html>'), {
  status: snap.status,
  len: snap.text.length,
});

// ---------- 6. 四类采集内容非空且结构正确 ----------
const dash = pages.find((p) => p.routeName === '仪表盘');
const dashRaw = await req('GET', `/api/pages/${dash.id}`);
const dom = dashRaw.json?.data?.domSummary;
const consoleLog = dashRaw.json?.data?.consoleLog ?? [];
const networkLog = dashRaw.json?.data?.networkLog ?? [];

check('DOM 摘要含标题与节点数', dom?.title?.includes('仪表盘') && dom?.nodeCount > 10, {
  title: dom?.title,
  nodes: dom?.nodeCount,
});
check('DOM 摘要含滚动尺寸', dom?.scrollWidth > 0 && dom?.clientWidth === 1440, {
  scrollWidth: dom?.scrollWidth,
  clientWidth: dom?.clientWidth,
});
check('Network 记录非空', networkLog.length > 0, networkLog.length);
check('Network 记录含主文档', networkLog.some((n) => n.resourceType === 'document' && n.status === 200));

const reportPage = pages.find((p) => p.routeName === '报表中心');
const reportRaw = await req('GET', `/api/pages/${reportPage.id}`);
const reportConsole = reportRaw.json?.data?.consoleLog ?? [];
const reportNetwork = reportRaw.json?.data?.networkLog ?? [];
check('Console 错误被采集', reportConsole.some((c) => c.type === 'error' || c.type === 'pageerror'), {
  count: reportConsole.length,
  sample: reportConsole[0]?.text?.slice(0, 70),
});
check('接口 500 被采集', reportNetwork.some((n) => n.status === 500), reportNetwork.filter((n) => n.status >= 500));

// ---------- 7. 缺陷页面元素识别（为阶段 3 规则打底）----------
const ordersPage = pages.find((p) => p.routeName === '订单列表');
const ordersRaw = await req('GET', `/api/pages/${ordersPage.id}`);
const ordersDom = ordersRaw.json?.data?.domSummary;
check('订单页检出水平溢出', ordersDom?.scrollWidth > ordersDom?.clientWidth, {
  scrollWidth: ordersDom?.scrollWidth,
  clientWidth: ordersDom?.clientWidth,
});
check('订单页检出越界元素', (ordersDom?.overflowElements?.length ?? 0) > 0, ordersDom?.overflowElements?.[0]);

const dashDom = dom;
check('仪表盘检出破图', (dashDom?.brokenImages?.length ?? 0) > 0, dashDom?.brokenImages);

// ---------- 8. 登录能力验证 ----------
check('自动登录成功（受保护页可访问）', okPages.length >= 6 && !okPages.some((p) => p.url.includes('/login')));

// ---------- 9. 白名单越权拦截 ----------
const evilStart = await req('POST', '/api/projects', {
  name: '越权站点', baseUrl: 'https://example.com', loginType: 'none', routes: [{ name: 'x', path: '/' }],
});
check('非白名单站点无法创建（403）', evilStart.status === 403, evilStart.status);

const failed2 = results.filter((r) => !r.pass);
console.log(`\n===== ${results.length - failed2.length}/${results.length} 通过 =====`);
if (failed2.length) {
  console.log('失败项：');
  for (const f of failed2) console.log(' -', f.name);
  process.exit(1);
}
