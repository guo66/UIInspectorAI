// 阶段 4 降级验收：真实供应商不可用时，巡检必须完整可用
// 用法：先以 AI_PROVIDER=deepseek + 无效 Key 启动实例（默认端口 3002），再运行本脚本
const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3002';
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

const health = await req('GET', '/api/health');
check('实例已启动且 AI 配置为真实供应商', health.json?.data?.ai?.provider === 'deepseek', health.json?.data?.ai);

const created = await req('POST', '/api/projects', {
  name: '降级验证项目',
  baseUrl: MOCK,
  loginUrl: `${MOCK}/login`,
  loginType: 'form',
  username: 'demo',
  password: 'demo123',
  routes: [
    { name: '订单列表', path: '/orders' },
    { name: '报表中心', path: '/reports' },
    { name: '系统设置', path: '/settings' },
  ],
  aiEnabled: true,
});
check('创建项目成功', created.status === 201, created.status);

const started = await req('POST', `/api/projects/${created.json.data.id}/inspections`);
const inspectionId = started.json?.data?.inspectionId;
check('发起巡检成功', started.status === 202, started.status);

const deadline = Date.now() + 120_000;
let progress = null;
while (Date.now() < deadline) {
  progress = (await req('GET', `/api/inspections/${inspectionId}/progress`)).json?.data;
  if (['success', 'partial', 'failed'].includes(progress?.status)) break;
  await new Promise((r) => setTimeout(r, 500));
}

check('AI 不可用时巡检仍正常结束', ['success', 'partial'].includes(progress?.status), {
  status: progress?.status,
  done: progress?.donePages,
});
check('页面结果完整采集', progress?.donePages === 3, progress?.donePages);

const issues = (await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=100`)).json?.data ?? [];
check('规则检测照常产出异常', issues.length >= 2, issues.length);
check('AI 失败被记录为 failed（不抛出、不中断）', issues.every((i) => i.aiStatus === 'failed'), [
  ...new Set(issues.map((i) => i.aiStatus)),
]);

const one = (await req('GET', `/api/issues/${issues[0].id}`)).json?.data;
check('失败时无诊断结论', one?.diagnosis === null, one?.diagnosis);
check('异常证据与截图仍可查看', Boolean(one?.screenshotUrl && Object.keys(one?.evidence ?? {}).length > 0));

// 服务仍然健康，没有被 AI 异常拖垮
const health2 = await req('GET', '/api/health');
check('AI 失败后服务依旧健康', health2.status === 200 && health2.json?.data?.status === 'ok');

const failed = results.filter((r) => !r.pass);
console.log(`\n===== ${results.length - failed.length}/${results.length} 通过 =====`);
if (failed.length) {
  console.log('失败项：');
  for (const f of failed) console.log(' -', f.name);
  process.exit(1);
}
