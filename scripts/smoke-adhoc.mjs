// 插件单页巡检冒烟：合成采集数据 → 校验鉴权、规则命中、落库归属与截图
const BASE = process.env.SMOKE_BASE;
const TOKEN = process.env.EXTENSION_TOKEN;
const TARGET_URL = process.env.SMOKE_TARGET_URL;

if (!BASE || !TOKEN || !TARGET_URL) {
  console.error('[env] 缺少 SMOKE_BASE / EXTENSION_TOKEN / SMOKE_TARGET_URL');
  process.exit(2);
}

const TARGET = new URL(TARGET_URL);
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1QAAAABJRU5ErkJggg==';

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
  return { status: response.status, json, text, headers: response.headers };
}

const created = await request('/api/projects', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    name: `adhoc-smoke-${Date.now()}`,
    baseUrl: TARGET.origin,
    loginType: 'none',
    routes: [{ name: '冒烟页', path: TARGET.pathname || '/' }],
    aiEnabled: false,
  }),
});
const project = created.json?.data;
check('创建冒烟项目', created.status === 201 && Boolean(project?.id), created.status);

const capture = {
  url: TARGET.href,
  title: '冒烟页',
  capturedAt: new Date().toISOString(),
  viewport: { width: 1440, height: 900, devicePixelRatio: 1 },
  screenshotDataUrl: PNG,
  domSummary: {
    title: '冒烟页',
    htmlLen: 1200,
    nodeCount: 2,
    visibleBlockCount: 0,
    bodyTextLen: 0,
    bodyTextSample: '',
    scrollWidth: 2000,
    clientWidth: 1440,
    scrollHeight: 900,
    clientHeight: 900,
    brokenImages: [`${TARGET.origin}/missing.png`],
    overflowElements: [{ tag: 'div', id: 'wide', left: 0, right: 2000 }],
    mainArea: null,
  },
  overlaps: [],
  consoleLog: [{ type: 'error', text: 'TypeError: smoke', ts: Date.now() }],
  networkLog: [{ url: `${TARGET.origin}/api/smoke`, method: 'GET', status: 500, resourceType: 'xhr' }],
};

const unauthorized = await request('/api/extension/adhoc-inspections', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(capture),
});
check('无 token 返回 401', unauthorized.status === 401, unauthorized.status);

const posted = await request('/api/extension/adhoc-inspections', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'X-UIAI-EXT-TOKEN': TOKEN },
  body: JSON.stringify({ ...capture, projectId: project?.id }),
});
const result = posted.json?.data;
check('单页巡检返回 201', posted.status === 201 && posted.json?.ok === true, posted.status);
check('结果归属指定项目', result?.projectId === project?.id, result?.projectId);
check('命中五类规则', (result?.issueCount ?? 0) >= 5, result?.issueCount);

const ruleIds = new Set((result?.issues ?? []).map((issue) => issue.ruleId));
for (const ruleId of [
  'R1_blank_screen',
  'R2_horizontal_overflow',
  'R6_image_broken',
  'R7_console_error',
  'R8_network_error',
]) {
  check(`命中 ${ruleId}`, ruleIds.has(ruleId), [...ruleIds]);
}

const inspection = await request(`/api/inspections/${result?.inspectionId}`);
check('巡检记录 kind=adhoc', inspection.json?.data?.inspection?.kind === 'adhoc');
check('页面结果为 extension 采集', inspection.json?.data?.pages?.[0]?.captureSource === 'extension');
check(
  '视口落库为 1440x900',
  inspection.json?.data?.pages?.[0]?.viewport?.width === 1440 &&
    inspection.json?.data?.pages?.[0]?.viewport?.height === 900,
  inspection.json?.data?.pages?.[0]?.viewport,
);

if (result?.screenshotUrl) {
  const shot = await fetch(BASE.replace(/\/+$/, '') + result.screenshotUrl);
  const buffer = Buffer.from(await shot.arrayBuffer());
  check(
    '截图可访问且为 PNG',
    shot.status === 200 && shot.headers.get('content-type') === 'image/png' && buffer.subarray(1, 4).toString() === 'PNG',
    { status: shot.status, bytes: buffer.length },
  );
} else {
  check('截图可访问且为 PNG', false, '缺少 screenshotUrl');
}

if (project?.id && process.env.KEEP !== '1') {
  const removed = await request(`/api/projects/${project.id}`, { method: 'DELETE' });
  check('清理冒烟项目', removed.status === 204, removed.status);
}

const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exitCode = failed.length === 0 ? 0 : 1;
