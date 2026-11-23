// req#1 T6 验收冒烟：表单提交最小版（S1~S7 判定 + R12 + 靶站提交页）
// 用法：SMOKE_BASE=http://<后端> MOCK_BASE=http://<靶站> node scripts/smoke-submit.mjs
//   - SMOKE_BASE 必填，后端根地址（本轮隔离实例，如 http://127.0.0.1:18071）
//   - MOCK_BASE  必填，靶站根地址（需含 /submit-ok、/submit-broken 与 /api/submit-*）
// 断言覆盖设计 §7 的 7 项（其中“未启用提交”按写入期拒绝 + 运行期无写请求核验，见 §6）：
//   0 运行环境：地址由 SMOKE_BASE/MOCK_BASE 注入，脚本不写死端口
//   1 正常提交 /submit-ok：outcome=ok，零 form-submit 缺陷
//   2 S1 /submit-broken#submit-dead：outcome=no-request，命中 1 条 high
//   3 S2 #submit-hang：outcome=no-response，命中 1 条 high
//   4 S3 #submit-silent：outcome=no-feedback，命中 1 条 high
//   5 S4 #submit-error：outcome=error-shown，零缺陷（可接受的校验失败反馈）
//   6 单页上限：同页 3 个缺陷步骤只上报 2 条
//   7 连续 3 轮签名一致（outcome+selector+severity）
//   8 未启用提交：写入期 400 拒绝 submit 步骤；无 submit 配置的项目零缺陷且无写请求
//   9 证据：仅请求元数据与反馈样本，不含响应体；交互日志字段完整
import { randomUUID } from 'node:crypto';

const BASE = process.env.SMOKE_BASE;
const MOCK = process.env.MOCK_BASE;

if (!BASE) {
  console.error('缺少 SMOKE_BASE：请以 SMOKE_BASE=http://<后端地址> 运行（不要写死本机端口）');
  process.exit(2);
}
if (!MOCK) {
  console.error('缺少 MOCK_BASE：本脚本需要靶站提交页（/submit-ok、/submit-broken）');
  process.exit(2);
}

const results = [];
function check(name, cond, extra) {
  results.push({ name, pass: Boolean(cond) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  -> ' + JSON.stringify(extra) : ''}`);
}

async function call(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* 非 JSON 响应留空 */
  }
  return { status: res.status, json, text };
}

const createdProjectIds = [];

async function createProject(steps, submitEnabled = true) {
  const body = {
    name: `T6-提交验证-${randomUUID().slice(0, 8)}`,
    baseUrl: MOCK,
    loginUrl: `${MOCK}/login`,
    loginType: 'form',
    username: 'demo',
    password: 'demo123',
    routes: [
      { name: '提交正常', path: '/submit-ok' },
      { name: '提交异常', path: '/submit-broken' },
    ],
    aiEnabled: false,
  };
  if (steps) body.interactionConfig = { submitEnabled, steps };
  const res = await call('POST', '/api/projects', body);
  if (res.status !== 201) throw new Error(`创建项目失败：${res.status} ${res.text.slice(0, 160)}`);
  createdProjectIds.push(res.json.data.id);
  return res.json.data;
}

async function waitInspection(inspectionId) {
  const deadline = Date.now() + 300_000;
  let progress = null;
  while (Date.now() < deadline) {
    const res = await call('GET', `/api/inspections/${inspectionId}/progress`);
    progress = res.json?.data;
    if (['success', 'partial', 'failed'].includes(progress?.status)) return progress;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`巡检未在超时内结束：${JSON.stringify(progress)}`);
}

async function runRound(projectId) {
  const started = await call('POST', `/api/projects/${projectId}/inspections`);
  if (started.status !== 202) throw new Error(`发起巡检失败：${started.status}`);
  const inspectionId = started.json.data.inspectionId;
  const progress = await waitInspection(inspectionId);
  const detail = await call('GET', `/api/inspections/${inspectionId}`);
  const issuesRes = await call('GET', `/api/issues?inspectionId=${inspectionId}&limit=200`);
  const pages = detail.json?.data?.pages ?? [];
  const issues = issuesRes.json?.data ?? [];
  const broken = pages.find((p) => p.routeName === '提交异常');
  const okPage = pages.find((p) => p.routeName === '提交正常');
  const submitLogs = (broken?.interactionLog ?? []).filter((entry) => entry.type === 'submit');
  const allSubmitLogs = pages.flatMap((page) => (page.interactionLog ?? []).filter((entry) => entry.type === 'submit'));
  const formIssues = issues.filter((i) => i.type === 'form-submit');
  console.log(
    `[round] status=${progress?.status} 提交步骤=${submitLogs.map((e) => `${e.selector}:${e.outcome}`).join(',') || '-'} `
    + `form-submit=${formIssues.length}`,
  );
  return { inspectionId, progress, pages, issues, broken, okPage, submitLogs, allSubmitLogs, formIssues };
}

const issueDetail = async (id) => (await call('GET', `/api/issues/${id}`)).json?.data ?? {};

try {
  /* ------------------------------ 0. 前置检查 ------------------------------ */
  const health = await call('GET', '/api/health');
  check('后端健康且交互开关开启', health.status === 200 && health.json?.data?.enhancement?.interactionEnabled === true, {
    status: health.status,
    enhancement: health.json?.data?.enhancement,
  });

  /* --------------------- 1. 正常提交：ok 且零缺陷 --------------------- */
  const okProject = await createProject([
    { type: 'submit', selector: '#submit-normal', label: '提交订单', routePath: '/submit-ok' },
  ]);
  // 预热一轮：隔离实例首次拉起浏览器时首轮可能整体失败，避免把环境问题算到断言上
  await runRound(okProject.id);
  const okRound = await runRound(okProject.id);
  check('正常提交页巡检成功', okRound.progress?.status === 'success', okRound.progress?.status);
  check('正常提交 outcome=ok', okRound.allSubmitLogs[0]?.outcome === 'ok', okRound.allSubmitLogs);
  check('正常提交零 form-submit 缺陷', okRound.formIssues.length === 0, okRound.formIssues.length);
  const okLog = okRound.allSubmitLogs[0] ?? {};
  check('正常提交记录请求元数据（POST /api/submit-ok 且 2xx）',
    okLog.request?.method === 'POST'
      && String(okLog.request?.url).includes('/api/submit-ok')
      && okLog.request?.status === 200, okLog.request);
  check('正常提交记录成功反馈样本',
    okLog.feedback?.kind === 'success' && String(okLog.feedback?.text ?? '').includes('保存成功'), okLog.feedback);

  /* ------------------- 2~5. S1/S2/S3/S4 四个独立场景 ------------------- */
  const scenarios = [
    { name: 'S1 未发出请求', selector: '#submit-dead', outcome: 'no-request', expectIssue: true },
    { name: 'S2 请求无响应', selector: '#submit-hang', outcome: 'no-response', expectIssue: true },
    { name: 'S3 无成功反馈', selector: '#submit-silent', outcome: 'no-feedback', expectIssue: true },
    { name: 'S4 错误提示', selector: '#submit-error', outcome: 'error-shown', expectIssue: false },
  ];

  for (const scenario of scenarios) {
    const project = await createProject([
      { type: 'submit', selector: scenario.selector, label: `提交-${scenario.selector.replace('#', '')}`, routePath: '/submit-broken' },
    ]);
    const round = await runRound(project.id);
    const log = round.submitLogs[0] ?? {};
    check(`${scenario.name} 记录 outcome=${scenario.outcome}`, log.outcome === scenario.outcome, log);
    if (scenario.expectIssue) {
      check(`${scenario.name} 命中 1 条 form-submit 且 high`,
        round.formIssues.length === 1 && round.formIssues[0]?.severity === 'high', {
          count: round.formIssues.length,
          severity: round.formIssues[0]?.severity,
        });
      const detail = round.formIssues[0] ? await issueDetail(round.formIssues[0].id) : {};
      const evidence = detail.evidence ?? {};
      check(`${scenario.name} 缺陷带 selector/bbox 与证据字段`,
        detail.selector === scenario.selector
          && Boolean(detail.bbox && detail.bbox.width > 0)
          && evidence.kind === 'form-submit'
          && evidence.outcome === scenario.outcome
          && evidence.submitEnabled === true
          && evidence.submitWindowMs === 5000, {
          selector: detail.selector,
          bbox: detail.bbox,
          evidenceOutcome: evidence.outcome,
          window: evidence.submitWindowMs,
        });
      check(`${scenario.name} 证据 ≤4KB 且不含响应体`,
        Buffer.byteLength(JSON.stringify(evidence), 'utf8') <= 4096
          && !JSON.stringify(evidence).includes('bodyText'), {
          bytes: Buffer.byteLength(JSON.stringify(evidence), 'utf8'),
        });
    } else {
      check(`${scenario.name} 零 form-submit 缺陷`, round.formIssues.length === 0, round.formIssues.length);
      check(`${scenario.name} 记录错误反馈样本`,
        log.feedback?.kind === 'error' && log.feedback?.explicitError === true, log.feedback);
    }
  }

  /* ------------------------- 6. 单页最多 2 条 ------------------------- */
  const capProject = await createProject([
    { type: 'submit', selector: '#submit-dead', label: '提交-1', routePath: '/submit-broken' },
    { type: 'submit', selector: '#submit-hang', label: '提交-2', routePath: '/submit-broken' },
    { type: 'submit', selector: '#submit-silent', label: '提交-3', routePath: '/submit-broken' },
  ]);
  const capRound = await runRound(capProject.id);
  check('同页 3 个缺陷步骤只上报 2 条',
    capRound.submitLogs.filter((e) => ['no-request', 'no-response', 'no-feedback'].includes(e.outcome)).length === 3
      && capRound.formIssues.length === 2, {
      outcomes: capRound.submitLogs.map((e) => e.outcome),
      issues: capRound.formIssues.length,
    });

  /* ------------------------- 7. 连续 3 轮一致性 ------------------------- */
  const signatures = [];
  for (let i = 0; i < 3; i += 1) {
    const round = await runRound(capProject.id);
    signatures.push(
      round.formIssues
        .map((issue) => `${issue.selector}|${issue.severity}|${issue.type}`)
        .sort()
        .join(','),
    );
    if (i === 0) {
      check('3 轮首轮命中 2 条 form-submit', round.formIssues.length === 2, round.formIssues.length);
    }
  }
  check('连续 3 轮结果签名一致', new Set(signatures).size === 1, signatures);

  /* ------------- 8. 未启用提交：写入期拒绝 + 运行期零写请求 ------------- */
  const rejected = await call('PUT', `/api/projects/${okProject.id}`, {
    interactionConfig: {
      submitEnabled: false,
      steps: [{ type: 'submit', selector: '#submit-normal', routePath: '/submit-ok' }],
    },
  });
  const rejectedPaths = (rejected.json?.error?.details ?? []).map((d) => d.path);
  check('未启用提交时写入 submit 步骤返回 400 且定位字段',
    rejected.status === 400 && rejectedPaths.some((p) => String(p).includes('submitEnabled') || String(p).includes('steps')), {
      status: rejected.status,
      paths: rejectedPaths,
    });

  // 无 submit 配置的项目：不应发出任何提交请求（不产生写操作）
  const noSubmitProject = await createProject(null);
  const noSubmitRound = await runRound(noSubmitProject.id);
  const rawPage = noSubmitRound.broken
    ? (await call('GET', `/api/pages/${noSubmitRound.broken.id}`)).json?.data ?? {}
    : {};
  const submitRequests = (rawPage.networkLog ?? []).filter(
    (entry) => entry.method === 'POST' && String(entry.url).includes('/api/submit-'),
  );
  check('未配置提交步骤的项目不产生交互日志', (noSubmitRound.broken?.interactionLog ?? []).length === 0,
    (noSubmitRound.broken?.interactionLog ?? []).length);
  check('未配置提交步骤的项目无任何提交请求', submitRequests.length === 0,
    submitRequests.map((entry) => `${entry.method} ${entry.url}`));
  check('未配置提交步骤的项目零 form-submit 缺陷', noSubmitRound.formIssues.length === 0, noSubmitRound.formIssues.length);
} catch (err) {
  check('冒烟脚本执行未抛错', false, { error: err?.message, stack: err?.stack?.split('\n')[1] });
} finally {
  for (const id of createdProjectIds.filter(Boolean)) {
    try {
      const res = await call('DELETE', `/api/projects/${id}`);
      if (res.status !== 204) console.log(`WARN  清理项目 ${id} 返回 ${res.status}`);
    } catch (err) {
      console.log(`WARN  清理项目 ${id} 失败：${err?.message}`);
    }
  }
}

const failed = results.filter((r) => !r.pass);
const passed = results.length - failed.length;
console.log(`\n===== ${passed}/${results.length} 通过 =====`);
if (failed.length) {
  console.log('失败项：');
  for (const item of failed) console.log(' -', item.name);
  process.exit(1);
}
