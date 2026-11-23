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

const DEFAULT_ROUTES = [
  { name: '提交正常', path: '/submit-ok' },
  { name: '提交异常', path: '/submit-broken' },
];

async function createProject(steps, options = {}) {
  const { submitEnabled = true, routes = DEFAULT_ROUTES } = options;
  const body = {
    name: `T6-提交验证-${randomUUID().slice(0, 8)}`,
    baseUrl: MOCK,
    loginUrl: `${MOCK}/login`,
    loginType: 'form',
    username: 'demo',
    password: 'demo123',
    routes,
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

async function runRound(projectId, options = {}) {
  // 冷启动/并发下首轮可能整轮 failed 且 0 页面（TEST_INDEX 已登记该现象）：自动重试一次再断言
  let round = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    round = await runRoundOnce(projectId, options);
    const empty = (round.pages ?? []).length === 0;
    if (!(round.progress?.status === 'failed' && empty)) return round;
    if (attempt === 0) console.log('[retry] 首轮巡检 failed 且 0 页面，重跑一次');
  }
  return round;
}

async function runRoundOnce(projectId, options = {}) {
  const started = await call('POST', `/api/projects/${projectId}/inspections`);
  if (started.status !== 202) throw new Error(`发起巡检失败：${started.status}`);
  const inspectionId = started.json.data.inspectionId;
  const progress = await waitInspection(inspectionId);
  const detail = await call('GET', `/api/inspections/${inspectionId}`);
  const issuesRes = await call('GET', `/api/issues?inspectionId=${inspectionId}&limit=200`);
  const pages = detail.json?.data?.pages ?? [];
  const allIssues = issuesRes.json?.data ?? [];
  // 目标页面：显式 routeName > “提交异常” > 首屏（单路由项目）
  const broken =
    pages.find((p) => p.routeName === (options.routeName ?? '提交异常'))
    ?? pages.find((p) => p.routeName === '提交异常')
    ?? pages[0];
  const okPage = pages.find((p) => p.routeName === '提交正常');
  const submitLogs = (broken?.interactionLog ?? []).filter((entry) => entry.type === 'submit');
  const allSubmitLogs = pages.flatMap((page) => (page.interactionLog ?? []).filter((entry) => entry.type === 'submit'));
  const formIssues = allIssues.filter(
    (issue) => issue.type === 'form-submit' && (!broken || issue.pageResultId === broken.id),
  );
  console.log(
    `[round] status=${progress?.status} 提交步骤=${submitLogs.map((e) => `${e.selector}:${e.outcome}`).join(',') || '-'} `
    + `form-submit=${formIssues.length}`,
  );
  return { inspectionId, progress, pages, issues: allIssues, broken, okPage, submitLogs, allSubmitLogs, formIssues };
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

  /* ---------- 5b. 审查 B1：成功提交 + 无关跨域失败请求 → ok 且零缺陷 ---------- */
  const noiseProject = await createProject(
    [{ type: 'submit', selector: '#submit-noise', label: '提交-噪声', routePath: '/submit-noise' }],
    { routes: [{ name: '提交噪声', path: '/submit-noise' }] },
  );
  const noiseRound = await runRound(noiseProject.id, { routeName: '提交噪声' });
  const noiseLog = noiseRound.submitLogs[0] ?? {};
  check('B1 无关失败请求不抢占：outcome=ok', noiseLog.outcome === 'ok', noiseLog);
  check('B1 记录的是成功提交请求而非无关失败',
    noiseLog.request?.status === 200 && !noiseLog.request?.failure, noiseLog.request);
  check('B1 零 form-submit 缺陷（无 request-failed 误报）', noiseRound.formIssues.length === 0, noiseRound.formIssues.length);

  /* ---------- 5c. 审查 B2：静态 live 文案 + 无 UI 变化 → no-feedback / error-no-feedback ---------- */
  const staleProject = await createProject(
    [
      { type: 'submit', selector: '#submit-stale', label: '提交-旧成功提示', routePath: '/submit-stale' },
      { type: 'submit', selector: '#submit-stale-err', label: '提交-旧失败提示', routePath: '/submit-stale' },
    ],
    { routes: [{ name: '提交旧提示', path: '/submit-stale' }] },
  );
  const staleRound = await runRound(staleProject.id, { routeName: '提交旧提示' });
  const staleOutcomes = staleRound.submitLogs.map((entry) => entry.outcome);
  check('B2 静态成功文案 + 200 无变化 → no-feedback', staleOutcomes[0] === 'no-feedback', staleRound.submitLogs[0]);
  check('B2 静态错误文案 + 400 无变化 → error-no-feedback', staleOutcomes[1] === 'error-no-feedback', staleRound.submitLogs[1]);
  check('B2 两步均未把静态文案当反馈（feedback.kind=none）',
    staleRound.submitLogs.every((entry) => entry.feedback?.kind === 'none'),
    staleRound.submitLogs.map((entry) => entry.feedback));
  check('B2 两步各命中 1 条 high form-submit',
    staleRound.formIssues.length === 2 && staleRound.formIssues.every((issue) => issue.severity === 'high'), {
      count: staleRound.formIssues.length,
      severity: staleRound.formIssues.map((issue) => issue.severity),
    });

  /* ---------- 5d. 设计 §9-7：整页表单提交 → unobservable 且零缺陷 ---------- */
  const navProject = await createProject(
    [{ type: 'submit', selector: '#submit-nav', label: '提交-整页', routePath: '/submit-nav' }],
    { routes: [{ name: '提交导航', path: '/submit-nav' }] },
  );
  const navRound = await runRound(navProject.id, { routeName: '提交导航' });
  const navLog = navRound.submitLogs[0] ?? {};
  check('整页表单提交记 outcome=unobservable', navLog.outcome === 'unobservable', navLog);
  check('整页提交 reason=navigation_after_submit 且 request.navigation=true',
    navLog.reason === 'navigation_after_submit' && navLog.request?.navigation === true, {
      reason: navLog.reason,
      request: navLog.request,
    });
  check('整页提交零 form-submit 缺陷（不判 no-request）', navRound.formIssues.length === 0, navRound.formIssues.length);

  /* ---------- 5e. T8/M1：仅同源 GET 断连 → no-request（high），不得报 request-failed ---------- */
  const getAbortProject = await createProject(
    [{ type: 'submit', selector: '#submit-get-abort', label: '提交-GET断连', routePath: '/submit-get-abort' }],
    { routes: [{ name: '提交仅GET', path: '/submit-get-abort' }] },
  );
  const getAbortRound = await runRound(getAbortProject.id, { routeName: '提交仅GET' });
  const getAbortLog = getAbortRound.submitLogs[0] ?? {};
  check('M1 仅同源 GET 断连 → outcome=no-request（非 request-failed）',
    getAbortLog.outcome === 'no-request', getAbortLog);
  check('M1 reason=no-write-request 且弱候选不带 failure',
    getAbortLog.reason === 'no-write-request' && !getAbortLog.request?.failure, {
      reason: getAbortLog.reason,
      request: getAbortLog.request,
    });
  check('M1 命中 1 条 high form-submit（类别与严重度正确）',
    getAbortRound.formIssues.length === 1 && getAbortRound.formIssues[0]?.severity === 'high', {
      count: getAbortRound.formIssues.length,
      severity: getAbortRound.formIssues[0]?.severity,
    });

  /* ---------- 5f. T8/M2：写方法 500 + 导航 → 按响应定性报缺陷（不静默 unobservable） ---------- */
  const writeNavProject = await createProject(
    [{ type: 'submit', selector: '#submit-write-nav', label: '提交-500后跳转', routePath: '/submit-write-nav' }],
    { routes: [{ name: '提交写后跳转', path: '/submit-write-nav' }] },
  );
  const writeNavRound = await runRound(writeNavProject.id, { routeName: '提交写后跳转' });
  const writeNavLog = writeNavRound.submitLogs[0] ?? {};
  check('M2 写方法 500 后导航 → outcome 为失败类（非 unobservable）',
    ['error-no-feedback', 'request-failed'].includes(writeNavLog.outcome), writeNavLog);
  check('M2 记录写方法 500 响应元数据',
    writeNavLog.request?.method === 'POST' && writeNavLog.request?.status === 500, writeNavLog.request);
  check('M2 命中 1 条 high form-submit（不静默吞掉）',
    writeNavRound.formIssues.length === 1 && writeNavRound.formIssues[0]?.severity === 'high', {
      count: writeNavRound.formIssues.length,
      severity: writeNavRound.formIssues[0]?.severity,
    });

  /* ---------- 5g. T8/M3：role=status + aria-live="off" 不计入反馈（成功面 + explicitError 面） ---------- */
  // 先清空 DOM 写入回执，确保下面的「文案确实写进 DOM」断言只归因于本轮两次点击
  await fetch(`${MOCK}/api/mock/p5-text`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reset: true }),
  }).catch(() => {});
  const p5Project = await createProject(
    [
      { type: 'submit', selector: '#p5-submit', label: '提交-关闭播报区-成功文案', routePath: '/p5' },
      { type: 'submit', selector: '#p5-submit-err', label: '提交-关闭播报区-错误文案', routePath: '/p5' },
    ],
    { routes: [{ name: '关闭播报区', path: '/p5' }] },
  );
  const p5Round = await runRound(p5Project.id, { routeName: '关闭播报区' });
  const [p5OkLog, p5ErrLog] = p5Round.submitLogs;
  const p5Writes = (await fetch(`${MOCK}/api/mock/p5-text`).then((r) => r.json()).catch(() => null))?.writes ?? [];
  check('M3 DOM 证据：成功文案与错误关键词文案均已实际写入 off 区（排除≠没写）',
    p5Writes.includes('保存成功') && p5Writes.some((t) => /(错误|失败|异常|请重试|不能为空|必填|不合法|无权限)/.test(t)),
    p5Writes);
  check('M3 aria-live=off 区域写入成功文案仍判 no-feedback（不计为反馈）',
    p5OkLog?.outcome === 'no-feedback', p5OkLog);
  check('M3 off 区写入错误关键词文案仍判 no-feedback（explicitError 面同样排除）',
    p5ErrLog?.outcome === 'no-feedback', p5ErrLog);
  check('M3 两步 feedback.kind=none 且无 explicitError',
    (p5OkLog?.feedback?.kind ?? 'none') === 'none' && p5OkLog?.feedback?.explicitError !== true
      && (p5ErrLog?.feedback?.kind ?? 'none') === 'none' && p5ErrLog?.feedback?.explicitError !== true,
    { ok: p5OkLog?.feedback, err: p5ErrLog?.feedback });
  check('M3 两步各命中 1 条 high form-submit（单页 2 条）',
    p5Round.formIssues.length === 2 && p5Round.formIssues.every((i) => i.severity === 'high'), {
      count: p5Round.formIssues.length,
      severity: p5Round.formIssues.map((i) => i.severity),
    });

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
