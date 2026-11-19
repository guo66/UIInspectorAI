// 阶段 4 真实验收（需要有效 DEEPSEEK_API_KEY）
// 用法：在 .env 配置 AI_PROVIDER=deepseek + AI_API_KEY 后重启服务，再运行本脚本
// 无 Key 时脚本会跳过并以 0 退出，便于 CI 中作为可选检查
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

const health = await req('GET', '/api/health');
const ai = health.json?.data?.ai;
if (ai?.provider === 'mock') {
  console.log('SKIP：当前 AI_PROVIDER=mock，真实诊断验收需要配置 AI_PROVIDER=deepseek + AI_API_KEY');
  process.exit(0);
}
if (!ai?.hasApiKey) {
  console.log('SKIP：未配置 AI_API_KEY');
  process.exit(0);
}

console.log(`当前 AI 配置：provider=${ai.provider} model=${ai.model ?? '(由服务端决定)'}`);

const created = await req('POST', '/api/projects', {
  name: '真实 AI 诊断验证',
  baseUrl: MOCK,
  loginUrl: `${MOCK}/login`,
  loginType: 'form',
  username: 'demo',
  password: 'demo123',
  routes: [
    { name: '订单列表', path: '/orders' },
    { name: '报表中心', path: '/reports' },
    { name: '仪表盘', path: '/dashboard' },
    { name: '系统设置', path: '/settings' },
  ],
  aiEnabled: true,
});
check('创建项目', created.status === 201, created.status);

const started = await req('POST', `/api/projects/${created.json.data.id}/inspections`);
const inspectionId = started.json?.data?.inspectionId;

const deadline = Date.now() + 300_000;
let progress = null;
while (Date.now() < deadline) {
  progress = (await req('GET', `/api/inspections/${inspectionId}/progress`)).json?.data;
  if (['success', 'partial', 'failed'].includes(progress?.status)) break;
  await new Promise((r) => setTimeout(r, 1000));
}
check('巡检完成', ['success', 'partial'].includes(progress?.status), progress?.status);

const issues = (await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=100`)).json?.data ?? [];
check('产出异常', issues.length >= 3, issues.length);

const done = issues.filter((i) => i.aiStatus === 'done');
check('真实模型完成诊断', done.length >= 3, { total: issues.length, done: done.length });
check('无诊断失败', issues.every((i) => i.aiStatus !== 'failed'), [
  ...new Set(issues.map((i) => i.aiStatus)),
]);

if (done.length > 0) {
  const detail = (await req('GET', `/api/issues/${done[0].id}`)).json?.data;
  const diag = detail?.diagnosis;
  check('模型名不是 mock', diag?.model && diag.model !== 'mock', diag?.model);
  check('根因分析非空', (diag?.rootCause ?? '').length > 10);
  check('修复建议具体（含技术手段）', /[a-z-]{3,}|[（(]/.test(diag?.suggestion ?? ''), diag?.suggestion?.slice(0, 80));
  check('置信度合理', typeof diag?.confidence === 'number' && diag.confidence > 0 && diag.confidence <= 1, diag?.confidence);

  console.log('\n--- 样例诊断 ---');
  console.log('标题:', diag?.title);
  console.log('根因:', diag?.rootCause);
  console.log('建议:', diag?.suggestion);
  console.log('置信度:', diag?.confidence, '| 模型:', diag?.model);
}

const failed = results.filter((r) => !r.pass);
console.log(`\n===== ${results.length - failed.length}/${results.length} 通过 =====`);
if (failed.length) process.exit(1);
