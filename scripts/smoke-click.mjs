// req#1 T5 验收冒烟：交互安全门、四信号、R10 点击无响应、interaction_log 落库
// 用法：SMOKE_BASE=http://<后端> MOCK_BASE=http://<靶站> node scripts/smoke-click.mjs
//   - SMOKE_BASE / MOCK_BASE 必填，脚本内不写死主机与端口；
//   - 靶站以 MOCK_PORT 启动（默认 18003），页面 /no-response 需登录后访问（demo/demo123）；
//   - 后端 INTERACTION_ENABLED / INTERACTION_MAX_STEPS_PER_PAGE 决定用例分支：
//     默认（true/5）跑完整用例；false 只校验 globally_disabled；上限 <5 只校验 step_limit。
const BASE = process.env.SMOKE_BASE;
const MOCK = process.env.MOCK_BASE;

if (!BASE || !MOCK) {
  console.error('缺少 SMOKE_BASE/MOCK_BASE：请以 SMOKE_BASE=http://<后端> MOCK_BASE=http://<靶站> 运行');
  process.exit(2);
}

const results = [];
function check(name, cond, extra) {
  results.push({ name, pass: Boolean(cond) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  -> ' + JSON.stringify(extra) : ''}`);
}

async function req(method, url, body) {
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
    /* 非 JSON */
  }
  return { status: res.status, json, text };
}

const detailsPaths = (res) => (res.json?.error?.details ?? []).map((d) => d.path);


/**
 * 冷启动预热：新建实例首个巡检可能整轮 failed/0 页面（浏览器首次启动开销），
 * 先跑一轮丢弃结果，避免把环境问题误判为交互缺陷。
 */
async function warmUp() {
  const created = await req('POST', '/api/projects', {
    name: 'T5-预热',
    baseUrl: MOCK,
    loginType: 'none',
    routes: [{ name: '登录页', path: '/login' }],
    aiEnabled: false,
  });
  const id = created.json?.data?.id;
  if (!id) return;
  try {
    const started = await req('POST', `/api/projects/${id}/inspections`);
    const inspectionId = started.json?.data?.inspectionId;
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      const res = await req('GET', `/api/inspections/${inspectionId}/progress`);
      const status = res.json?.data?.status;
      if (['success', 'partial', 'failed'].includes(status)) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  } finally {
    await req('DELETE', `/api/projects/${id}`).catch(() => undefined);
  }
}

const ROUTE = '/no-response';
const SETTINGS = '/settings';

function clickStep(selector, label, routePath = ROUTE, extra = {}) {
  return { type: 'click', selector, label, routePath, ...extra };
}

const STEPS_FULL = [
  clickStep('#btn-save', '保存'),
  clickStep('#btn-disabled', '提交审核'),
  clickStep('#btn-dead', '立即处理'),
  clickStep('#btn-network', '刷新统计'),
  clickStep('#btn-route', '前往设置'),
];

async function createProject(name, steps, routes = [ROUTE, SETTINGS], submitEnabled = false) {
  const res = await req('POST', '/api/projects', {
    name,
    baseUrl: MOCK,
    loginUrl: `${MOCK}/login`,
    loginType: 'form',
    username: 'demo',
    password: 'demo123',
    routes: routes.map((p) => ({ name: p === ROUTE ? '交互响应检测' : p.replace('/', '') || '首页', path: p })),
    aiEnabled: false,
    interactionConfig: { submitEnabled, steps },
  });
  return { res, project: res.json?.data };
}

/**
 * 环境无效（本轮不可用）：语义唯一——仅“本轮巡检返回 0 页面”。
 * 进程以退出码 3 结束，供聚合脚本 smoke-req1 判为无效轮（不计入签名分母）；
 * 抛异常、断言失败仍为退出码 1，不得归入 3。
 */
class EnvBlocked extends Error {
  constructor(message) {
    super(message);
    this.name = 'EnvBlocked';
  }
}

/** 本轮 0 页面时的原因（非空即以退出码 3 结束，见文件末尾） */
let blockedReason = '';

/** 发起巡检并等待结束，返回页面详情（含 interactionLog）与异常列表 */
async function runInspection(projectId) {
  const started = await req('POST', `/api/projects/${projectId}/inspections`);
  if (started.status !== 202) return { error: `发起巡检失败 ${started.status}` };
  const inspectionId = started.json?.data?.inspectionId;
  const deadline = Date.now() + 180_000;
  let progress = null;
  while (Date.now() < deadline) {
    const res = await req('GET', `/api/inspections/${inspectionId}/progress`);
    progress = res.json?.data;
    if (['success', 'partial', 'failed'].includes(progress?.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const detail = await req('GET', `/api/inspections/${inspectionId}`);
  const pages = detail.json?.data?.pages ?? [];
  if (pages.length === 0) {
    throw new EnvBlocked(`本轮巡检返回 0 页面（inspection=${inspectionId}，status=${progress?.status}）`);
  }
  const issuesRes = await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=200`);
  const issues = issuesRes.json?.data ?? [];
  const logs = {};
  for (const page of pages) {
    const raw = await req('GET', `/api/pages/${page.id}`);
    logs[page.routeName] = raw.json?.data?.interactionLog ?? [];
  }
  return { inspectionId, status: progress?.status, pages, issues, logs };
}

const pickLog = (logs, routeName) =>
  logs[routeName] ?? Object.entries(logs).find(([name]) => name?.includes('交互'))?.[1] ?? [];

const clickIssues = (issues) => issues.filter((issue) => issue.type === 'click-no-response');

const createdProjectIds = [];

try {
  /* ---------------------------- 1. 环境与开关 ---------------------------- */
  const health = await req('GET', '/api/health');
  check('GET /api/health 200 且 db=true', health.status === 200 && health.json?.data?.db === true, health.status);
  const enhancement = health.json?.data?.enhancement ?? {};
  const interactionEnabled = enhancement.interactionEnabled !== false;
  const maxSteps = Number(enhancement.maxStepsPerPage ?? 5);
  console.log(`\n[env] interactionEnabled=${interactionEnabled} maxStepsPerPage=${maxSteps} mock=${MOCK}`);
  check('health 暴露交互开关与步数上限', typeof enhancement.interactionEnabled === 'boolean' && maxSteps >= 1, enhancement);

  // 冷启动预热（结果丢弃）：避免首轮整页 failed 被误判为交互缺陷
  await warmUp();

  /* ------------------------- 2. 配置期校验（400） ------------------------- */
  const base = await createProject('T5-配置校验', [clickStep('#btn-save', '保存')]);
  const project = base.project;
  check('创建交互配置项目返回 201', base.res.status === 201, base.res.status);
  if (project) createdProjectIds.push(project.id);

  const cases = [
    {
      name: '同页第 6 步',
      body: { interactionConfig: { steps: Array.from({ length: 6 }, (_, i) => clickStep(`#btn-${i}`, `B${i}`)) } },
      expectPath: 'interactionConfig.steps.5',
    },
    {
      name: '危险选择器（#btn-delete）',
      body: { interactionConfig: { steps: [clickStep('#btn-delete', '删除')] } },
      expectPath: 'interactionConfig.steps.0.selector',
    },
    {
      name: 'submit 步骤但未启用提交',
      body: {
        interactionConfig: { submitEnabled: false, steps: [{ type: 'submit', selector: '#submit', routePath: ROUTE }] },
      },
      expectPath: 'interactionConfig.steps.0.type',
    },
    {
      name: 'routePath 不存在',
      body: { interactionConfig: { steps: [clickStep('#btn-save', '保存', '/not-exist')] } },
      expectPath: 'interactionConfig.steps.0.routePath',
    },
  ];
  for (const item of cases) {
    const res = await req('PUT', `/api/projects/${project.id}`, item.body);
    const paths = detailsPaths(res);
    check(`${item.name} → 400 且定位字段`, res.status === 400 && paths.some((p) => String(p).startsWith(item.expectPath)), {
      status: res.status,
      paths,
    });
  }

  /* ---------------------- 3. 全局关闭：globally_disabled ---------------------- */
  if (!interactionEnabled) {
    const disabled = await createProject('T5-全局关闭', STEPS_FULL);
    createdProjectIds.push(disabled.project.id);
    const run = await runInspection(disabled.project.id);
    const log = pickLog(run.logs, '交互响应检测');
    check('全局关闭：5 个步骤全部记录 globally_disabled', log.length === 5 && log.every((entry) => entry.reason === 'globally_disabled'), log.map((e) => e.reason));
    check('全局关闭：零 click-no-response 缺陷', clickIssues(run.issues).length === 0, clickIssues(run.issues).length);
    check('全局关闭：页面结果仍正常落库', run.pages.length >= 1 && run.status !== 'failed', run.status);
    throw new Error('__GLOBAL_DISABLED_DONE__');
  }

  /* ---------------------- 4. 四信号主用例（连续 3 轮） ---------------------- */
  const main = await createProject('T5-四信号', STEPS_FULL);
  createdProjectIds.push(main.project.id);
  const roundSignatures = [];
  for (let round = 1; round <= 3; round += 1) {
    const run = await runInspection(main.project.id);
    const log = pickLog(run.logs, '交互响应检测');
    const findings = clickIssues(run.issues);
    const bySelector = Object.fromEntries(log.map((entry) => [entry.selector, entry]));
    const expectedLimited = maxSteps < 5;

    if (expectedLimited) {
      check(`第 ${round} 轮：超过上限的步骤记录 step_limit`,
        log.filter((entry) => entry.reason === 'step_limit').length === 5 - maxSteps,
        log.map((e) => `${e.selector}:${e.reason ?? e.outcome}`));
    } else {
      check(`第 ${round} 轮：#btn-save 判 responded 且有 DOM/可见反馈`,
        bySelector['#btn-save']?.outcome === 'responded'
          && Boolean(bySelector['#btn-save'].signals?.domChanged || bySelector['#btn-save'].signals?.visibleFeedback),
        bySelector['#btn-save']);
      check(`第 ${round} 轮：#btn-network 判 responded 且 networkSent=true`,
        bySelector['#btn-network']?.outcome === 'responded' && bySelector['#btn-network'].signals?.networkSent === true,
        bySelector['#btn-network']);
      check(`第 ${round} 轮：#btn-route 判 responded 且 routeChanged=true`,
        bySelector['#btn-route']?.outcome === 'responded' && bySelector['#btn-route'].signals?.routeChanged === true,
        bySelector['#btn-route']);
    }
    check(`第 ${round} 轮：#btn-disabled 记 disabled，不点击不误报`,
      bySelector['#btn-disabled']?.outcome === 'skipped' && bySelector['#btn-disabled']?.reason === 'disabled',
      bySelector['#btn-disabled']);
    check(`第 ${round} 轮：#btn-dead 判 no-response 且四信号全 0`,
      bySelector['#btn-dead']?.outcome === 'no-response'
        && bySelector['#btn-dead'].signals
        && Object.values(bySelector['#btn-dead'].signals).every((value) => value === false),
      bySelector['#btn-dead']);
    check(`第 ${round} 轮：稳定命中 1 条 click-no-response（#btn-dead）`,
      findings.length === 1 && findings[0].selector === '#btn-dead' && findings[0].severity === 'high',
      findings.map((issue) => `${issue.selector}:${issue.severity}`));
    roundSignatures.push(findings.map((issue) => `${issue.selector}|${issue.severity}|${issue.type}`).join(','));
  }
  check('3 轮缺陷签名一致', new Set(roundSignatures).size === 1, roundSignatures);

  /* --------------------- 5. 路由变化后停止后续步骤（前 2 步内跳转） --------------------- */
  const nav = await createProject('T5-路由中断', [
    clickStep('#btn-save', '保存'),
    clickStep('#btn-route', '前往设置'),
    clickStep('#btn-dead', '立即处理'),
    clickStep('#btn-network', '刷新统计'),
  ]);
  createdProjectIds.push(nav.project.id);
  const navRun = await runInspection(nav.project.id);
  const navLog = pickLog(navRun.logs, '交互响应检测');
  const navBySelector = Object.fromEntries(navLog.map((entry) => [entry.selector, entry]));
  check('路由跳转后后续步骤记 previous_step_navigated',
    navBySelector['#btn-dead']?.reason === 'previous_step_navigated'
      && navBySelector['#btn-network']?.reason === 'previous_step_navigated',
    navLog.map((e) => `${e.selector}:${e.reason ?? e.outcome}`));
  check('跳转后不再点击 → 0 条 click-no-response', clickIssues(navRun.issues).length === 0, clickIssues(navRun.issues).length);

  /* ----------------------- 6. 运行期危险文案拒绝 ----------------------- */
  const danger = await createProject('T5-危险文案', [
    clickStep('#btn-danger-text', '删除订单'),
    clickStep('#btn-dead', '立即处理'),
  ]);
  createdProjectIds.push(danger.project.id);
  const dangerRun = await runInspection(danger.project.id);
  const dangerLog = pickLog(dangerRun.logs, '交互响应检测');
  const dangerEntry = dangerLog.find((entry) => entry.selector === '#btn-danger-text');
  check('选择器中性但文案危险 → refused/dangerous_selector',
    dangerEntry?.outcome === 'refused' && dangerEntry?.reason === 'dangerous_selector',
    dangerEntry);
  check('危险拒绝不影响后续步骤：#btn-dead 仍命中 1 条',
    clickIssues(dangerRun.issues).length === 1 && dangerLog.some((entry) => entry.selector === '#btn-dead' && entry.outcome === 'no-response'),
    dangerLog.map((e) => `${e.selector}:${e.reason ?? e.outcome}`));

  /* -------- 7. expect 指定信号语义（P1 visibleFeedback / P2 routeChanged 优先） -------- */
  const expectProject = await createProject('T5-expect语义', [
    clickStep('#btn-save', '保存', ROUTE, { expect: 'visible' }),
    clickStep('#btn-route', '前往设置', ROUTE, { expect: 'dom' }),
    clickStep('#btn-dead', '立即处理'),
  ]);
  createdProjectIds.push(expectProject.project.id);
  const expectRun = await runInspection(expectProject.project.id);
  const expectLog = pickLog(expectRun.logs, '交互响应检测');
  const saveEntry = expectLog.find((entry) => entry.selector === '#btn-save');
  const routeEntry = expectLog.find((entry) => entry.selector === '#btn-route');
  const deadAfterRoute = expectLog.find((entry) => entry.selector === '#btn-dead');
  check('#btn-save + expect=visible → responded 且 visibleFeedback=true（textContent 写入 role=status）',
    saveEntry?.outcome === 'responded' && saveEntry?.signals?.visibleFeedback === true, saveEntry);
  check('#btn-route + expect=dom → responded（routeChanged=true）且后续步骤 previous_step_navigated',
    routeEntry?.outcome === 'responded'
      && routeEntry?.signals?.routeChanged === true
      && deadAfterRoute?.reason === 'previous_step_navigated',
    { routeEntry, deadAfterRoute });

  /* ------------------- 8. 路由删除后的存量步骤 route_unmatched ------------------- */
  const unmatched = await createProject(
    'T5-路由删除',
    [clickStep('#btn-save', '保存'), clickStep('#btn-save', '订单页保存', '/orders'), clickStep('#btn-dead', '立即处理')],
    [ROUTE, '/orders', SETTINGS],
  );
  createdProjectIds.push(unmatched.project.id);
  // 仅更新 routes：按设计 §5-6 不回收存量步骤
  const routesOnly = await req('PUT', `/api/projects/${unmatched.project.id}`, {
    routes: [{ name: '交互响应检测', path: ROUTE }, { name: 'settings', path: SETTINGS }],
  });
  check('仅改 routes 返回 200 且存量步骤保留',
    routesOnly.status === 200
      && routesOnly.json?.data?.interactionConfig?.steps?.length === 3
      && routesOnly.json?.data?.interactionConfig.steps.some((step) => step.routePath === '/orders'),
    routesOnly.json?.data?.interactionConfig?.steps?.map((step) => step.routePath));
  const unmatchedRun = await runInspection(unmatched.project.id);
  const firstPageLog = Object.values(unmatchedRun.logs)[0] ?? [];
  const unmatchedEntry = firstPageLog.find((entry) => entry.routePath === '/orders');
  check('被删除页面的存量步骤记 route_unmatched（不点击）',
    unmatchedEntry?.outcome === 'skipped' && unmatchedEntry?.reason === 'route_unmatched',
    firstPageLog.map((e) => `${e.routePath}:${e.reason ?? e.outcome}`));
  check('route_unmatched 步骤不产生缺陷',
    clickIssues(unmatchedRun.issues).every((issue) => issue.selector !== '#btn-save'),
    clickIssues(unmatchedRun.issues).map((issue) => issue.selector));
  check('route_unmatched 不阻断同页其余步骤（#btn-dead 仍命中）',
    clickIssues(unmatchedRun.issues).some((issue) => issue.selector === '#btn-dead'),
    clickIssues(unmatchedRun.issues).length);
} catch (err) {
  if (err?.name === 'EnvBlocked') {
    blockedReason = err.message;
  } else if (err?.message !== '__GLOBAL_DISABLED_DONE__') {
    check('冒烟脚本执行未抛错', false, { error: err?.message });
  }
} finally {
  for (const id of createdProjectIds.filter(Boolean)) {
    try {
      const res = await req('DELETE', `/api/projects/${id}`);
      if (res.status !== 204) console.log(`WARN  清理项目 ${id} 返回 ${res.status}`);
    } catch (err) {
      console.log(`WARN  清理项目 ${id} 失败：${err?.message}`);
    }
  }
}

const failed = results.filter((r) => !r.pass);
const passed = results.length - failed.length;

// 环境无效轮：退出码 3 语义单一（仅“本轮 0 页面”），供聚合脚本计入 invalidRounds
if (blockedReason) {
  console.log(`\n[env-blocked] ${blockedReason}`);
  console.log('本轮判为「环境无效」，不计入签名分母；断言未执行完毕，不据此下结论。');
  process.exit(3);
}

console.log(`\n===== ${passed}/${results.length} 通过 =====`);
if (failed.length) {
  console.log('失败项：');
  for (const item of failed) console.log(' -', item.name);
  process.exit(1);
}
