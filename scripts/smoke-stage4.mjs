// 阶段 4 验收：AI 诊断链路（mock provider 打通全链路，真实 Key 由 smoke-stage4-real.mjs 覆盖）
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

async function runInspection(projectBody) {
  const created = await req('POST', '/api/projects', projectBody);
  if (created.status !== 201) throw new Error('创建项目失败: ' + created.text.slice(0, 200));
  const project = created.json.data;
  const started = await req('POST', `/api/projects/${project.id}/inspections`);
  const inspectionId = started.json?.data?.inspectionId;
  const deadline = Date.now() + 120_000;
  let progress = null;
  while (Date.now() < deadline) {
    progress = (await req('GET', `/api/inspections/${inspectionId}/progress`)).json?.data;
    if (['success', 'partial', 'failed'].includes(progress?.status)) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const detail = (await req('GET', `/api/inspections/${inspectionId}`)).json?.data;
  return { project, inspectionId, progress, detail };
}

const routes = [
  { name: '仪表盘', path: '/dashboard' },
  { name: '订单列表', path: '/orders' },
  { name: '报表中心', path: '/reports' },
  { name: '系统设置', path: '/settings' },
  { name: '遮挡示例', path: '/overlap' },
  { name: '空白页', path: '/empty' },
  { name: '推广位', path: '/clipped' },
  { name: '慢页面', path: '/slow' },
];

// ---------- A. AI 启用（mock）----------
const { inspectionId, progress, detail } = await runInspection({
  name: '演示业务系统（阶段4 AI 诊断）',
  baseUrl: MOCK,
  loginUrl: `${MOCK}/login`,
  loginType: 'form',
  username: 'demo',
  password: 'demo123',
  routes,
  aiEnabled: true,
});

check('巡检完成', ['success', 'partial'].includes(progress?.status), progress?.status);

const issues = (await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=200`)).json?.data ?? [];
check('存在待诊断异常', issues.length >= 5, issues.length);

const diagnosed = issues.filter((i) => i.aiStatus === 'done');
check('high/medium 异常全部诊断完成', issues.filter((i) => i.severity !== 'low').every((i) => i.aiStatus === 'done'), {
  total: issues.length,
  done: diagnosed.length,
  statuses: [...new Set(issues.map((i) => i.aiStatus))],
});

const detailOne = (await req('GET', `/api/issues/${diagnosed[0].id}`)).json?.data;
const diag = detailOne?.diagnosis;
check('异常详情带出诊断结果', Boolean(diag));
check('诊断字段完整', Boolean(diag?.rootCause && diag?.suggestion && diag?.category && diag?.title), {
  category: diag?.category,
  confidence: diag?.confidence,
});
check('置信度在 0~1 之间', typeof diag?.confidence === 'number' && diag.confidence >= 0 && diag.confidence <= 1, diag?.confidence);
check('诊断模型可追溯', Boolean(diag?.model), diag?.model);
check('诊断耗时已记录', typeof diag?.latencyMs === 'number', diag?.latencyMs);

// ---------- B. 手动重跑 ----------
const rerun = await req('POST', `/api/issues/${diagnosed[0].id}/diagnose`);
check('手动诊断返回 done', rerun.json?.data?.outcome?.status === 'done', rerun.json?.data?.outcome);
check('重跑后仍有诊断结果', Boolean(rerun.json?.data?.issue?.diagnosis));

// ---------- C. 关闭 AI 的项目 ----------
const disabled = await runInspection({
  name: '演示业务系统（阶段4 AI 关闭）',
  baseUrl: MOCK,
  loginUrl: `${MOCK}/login`,
  loginType: 'form',
  username: 'demo',
  password: 'demo123',
  routes: routes.slice(0, 4),
  aiEnabled: false,
});
const disabledIssues = (await req('GET', `/api/issues?inspectionId=${disabled.inspectionId}&limit=100`)).json?.data ?? [];
check('关闭 AI 后巡检仍产出异常', disabledIssues.length >= 3, disabledIssues.length);
check('关闭 AI 时不写诊断（aiStatus=none）', disabledIssues.every((i) => i.aiStatus === 'none'), [
  ...new Set(disabledIssues.map((i) => i.aiStatus)),
]);
check('关闭 AI 时任务仍正常结束', ['success', 'partial'].includes(disabled.progress?.status), disabled.progress?.status);

// ---------- D. 上下文预算 ----------
const evidenceLen = JSON.stringify(detailOne?.evidence ?? {}).length;
check('证据体量可控（未传整页 DOM）', evidenceLen < 20000, evidenceLen);

// ---------- E. 诊断与证据可关联 ----------
check('诊断可回溯到原始页面', Boolean(detailOne?.pageResultId && detailOne?.screenshotUrl));

const failed = results.filter((r) => !r.pass);
console.log(`\n===== ${results.length - failed.length}/${results.length} 通过 =====`);
if (failed.length) {
  console.log('失败项：');
  for (const f of failed) console.log(' -', f.name);
  process.exit(1);
}
