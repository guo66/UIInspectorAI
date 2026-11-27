// 插件登录态全量巡检冒烟：真实登录拿 storageState → 发起全量 → 校验任务与页面结果
import { chromium } from 'playwright';

const BASE = process.env.SMOKE_BASE;
const MOCK = process.env.MOCK_BASE;
const TOKEN = process.env.EXTENSION_TOKEN;

if (!BASE || !MOCK || !TOKEN) {
  console.error('[env] 缺少 SMOKE_BASE / MOCK_BASE / EXTENSION_TOKEN');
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

async function loginAndExportState() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${MOCK.replace(/\/+$/, '')}/login`, { waitUntil: 'domcontentloaded' });
    await page.fill('#username', 'demo');
    await page.fill('#password', 'demo123');
    await page.click('button[type=submit]');
    await page.waitForTimeout(800);
    return await context.storageState();
  } finally {
    await browser.close();
  }
}

const storageState = await loginAndExportState();
check('登录后取得 Cookie', storageState.cookies.length > 0, storageState.cookies.length);

const created = await request('/api/projects', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    name: `session-smoke-${Date.now()}`,
    baseUrl: MOCK,
    loginUrl: `${MOCK.replace(/\/+$/, '')}/login`,
    loginType: 'form',
    username: 'demo',
    password: 'demo123',
    routes: [
      { name: '订单', path: '/orders' },
      { name: '报表', path: '/reports' },
    ],
    aiEnabled: false,
  }),
});
const project = created.json?.data;
check('创建双页项目', created.status === 201 && Boolean(project?.id), created.status);

const invalid = await request('/api/extension/full-inspections', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'X-UIAI-EXT-TOKEN': TOKEN },
  body: JSON.stringify({ projectId: project?.id, storageState: { cookies: [], origins: [] } }),
});
check('空登录态返回 400', invalid.status === 400 && invalid.json?.error?.code === 'SESSION_INVALID', invalid.json?.error?.code);

const started = await request('/api/extension/full-inspections', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'X-UIAI-EXT-TOKEN': TOKEN },
  body: JSON.stringify({ projectId: project?.id, storageState }),
});
const inspectionId = started.json?.data?.inspectionId;
check('发起全量返回 202', started.status === 202 && Boolean(inspectionId), started.status);

let progress = null;
for (let i = 0; i < 60; i += 1) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  const current = await request(`/api/inspections/${inspectionId}/progress`);
  progress = current.json?.data;
  if (progress && progress.status !== 'pending' && progress.status !== 'running') break;
}
check('全量巡检完成', progress?.status === 'success' || progress?.status === 'partial', progress?.status);
check('两页均已处理', progress?.donePages === 2 && progress?.totalPages === 2, {
  done: progress?.donePages,
  total: progress?.totalPages,
});
check('命中至少 1 条异常', (progress?.issueCount ?? 0) >= 1, progress?.issueCount);

const detail = await request(`/api/inspections/${inspectionId}`);
check('任务类型为 full', detail.json?.data?.inspection?.kind === 'full');
check('两条页面结果', detail.json?.data?.pages?.length === 2, detail.json?.data?.pages?.length);
check(
  '页面截图齐全',
  (detail.json?.data?.pages ?? []).every((page) => Boolean(page.screenshotUrl)),
);
check(
  '页面来自 Playwright 采集',
  (detail.json?.data?.pages ?? []).every((page) => page.captureSource === 'playwright'),
);

if (project?.id && process.env.KEEP !== '1') {
  const removed = await request(`/api/projects/${project.id}`, { method: 'DELETE' });
  check('清理冒烟项目', removed.status === 204, removed.status);
}

const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exitCode = failed.length === 0 ? 0 : 1;
