// 真实系统接入验证（单页：工作台），9 项断言
//
// 用法（地址与凭据全部由环境注入，脚本内无任何默认值）：
//   SMOKE_BASE=http://<后端主机>:<后端端口> \
//   REAL_BASE=https://<内网主机>:<端口> \
//   REAL_USER=<只读账号> REAL_PASS=<密码> [REAL_ORG=<机构名>] \
//   node scripts/smoke-real-system.mjs
//
// 或用仓外凭据文件（推荐）：REAL_USER_REF=<仓外 JSON>，内容 {"user":"...","pass":"..."}
// 可选：REAL_AI_ENABLED=1 启用 AI 诊断（默认关闭）；REAL_*_SELECTOR 覆盖登录选择器模板。
//
// 缺参立即以非零码退出，不回退任何内置地址/账号；日志对被注入的地址与凭据值做掩码。
import { classifyFailure, loadRealSystemEnv } from './lib/real-system-env.mjs';

const results = [];
const check = (name, cond, extra) => {
  results.push({ name, pass: Boolean(cond) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  -> ' + JSON.stringify(extra) : ''}`);
};
const skip = (name, reason) => {
  results.push({ name, pass: true, skipped: true });
  console.log(`SKIP  ${name}（${reason}）`);
};

let env;
try {
  env = loadRealSystemEnv();
} catch (err) {
  console.error(`✗ ${err.message}`);
  process.exit(2);
}
const { backend, base, user, pass, credentialSource, org, aiEnabled, loginConfig, mask } = env;
const BASE = backend;
const REAL_BASE = base;

console.log(
  `参数：后端=${mask(BASE)} 真实系统=${mask(REAL_BASE)} 凭据来源=${credentialSource}（值不回显）`
  + ` 机构=${org ? '已设置' : '未设置'} AI=${aiEnabled ? '开' : '关'}`,
);

async function req(method, url, body) {
  try {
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
  } catch (err) {
    // 后端不可达时返回 status=0，由断言按失败处理，避免抛栈
    return { status: 0, json: null, text: mask(err?.message ?? 'fetch failed') };
  }
}

/* ------------------------------- 1. 建项目 ------------------------------- */
const created = await req('POST', '/api/projects', {
  name: `心吉康平台-单页验收-${Date.now().toString(36)}`,
  baseUrl: REAL_BASE,
  loginUrl: `${REAL_BASE}/login`,
  loginType: 'form',
  username: user,
  password: pass,
  loginConfig,
  routes: [{ name: '工作台', path: '/login#/workpanel' }],
  aiEnabled,
});
check('创建真实系统项目（单页：工作台）', created.status === 201, created.status);
if (created.status !== 201) {
  console.error(mask(created.text).slice(0, 400));
  process.exit(1);
}
const project = created.json?.data;

/* ------------------------------ 2. 发起巡检 ------------------------------ */
const started = await req('POST', `/api/projects/${project.id}/inspections`);
check('发起巡检', started.status === 202, started.status);
const inspectionId = started.json?.data?.inspectionId;

const deadline = Date.now() + 300_000;
let progress = null;
while (Date.now() < deadline) {
  progress = (await req('GET', `/api/inspections/${inspectionId}/progress`)).json?.data;
  process.stdout.write(`\r进度 ${progress?.donePages}/${progress?.totalPages} · ${progress?.status}   `);
  if (['success', 'partial', 'failed'].includes(progress?.status)) break;
  await new Promise((resolve) => setTimeout(resolve, 800));
}
console.log('');

/* --------------------------- 3. 结果与页面断言 --------------------------- */
const detail = (await req('GET', `/api/inspections/${inspectionId}`)).json?.data;
const inspection = detail?.inspection;
const pages = detail?.pages ?? [];
const issues = (await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=100`)).json?.data ?? [];

console.log('\n=== 任务 ===');
console.log(
  `状态: ${inspection?.status} | 页面: ${inspection?.passedPages}/${inspection?.totalPages}`
  + ` | 异常: ${inspection?.issueCount}（高危 ${inspection?.highCount}）`,
);
if (inspection?.error) {
  const failure = classifyFailure(inspection.error);
  console.log(`错误: ${mask(inspection.error).slice(0, 300)}`);
  console.log(`失败分类: ${failure.label}（${failure.kind}）— ${failure.hint}`);
}

console.log('\n=== 页面结果 ===');
for (const page of pages) {
  console.log(
    `- ${page.routeName} [${page.status}] http=${page.httpStatus ?? '-'}`
    + ` load=${page.loadMs ?? '-'}ms issues=${page.issueCount}`,
  );
  if (page.error) console.log(`  error=${mask(page.error).slice(0, 300)}`);
}

console.log('\n=== 异常 ===');
for (const issue of issues) {
  console.log(`- [${issue.severity}] ${mask(issue.title)} (type=${issue.type}, ai=${issue.aiStatus})`);
}
if (issues.length === 0) console.log('（未发现异常）');

check('巡检未整体失败', inspection?.status !== 'failed', inspection?.status);
check('页面采集成功', pages.some((page) => page.status === 'success'), pages.map((page) => page.status));
check('产出截图', pages.some((page) => page.screenshotUrl));

// 确认采集到的确实是「工作台」页面
const pageRaw = pages[0] ? await req('GET', `/api/pages/${pages[0].id}`) : null;
const dom = pageRaw?.json?.data?.domSummary;
console.log('\n=== 采集到的页面 ===');
console.log('title:', mask(dom?.title));
console.log('正文片段:', mask((dom?.bodyTextSample ?? '').slice(0, 200)));
check('页面标题为心吉康平台', (dom?.title ?? '').includes('心吉康'), mask(dom?.title));
check('页面为工作台', (dom?.bodyTextSample ?? '').includes('工作台'), mask((dom?.bodyTextSample ?? '').slice(0, 40)));
check(
  '工作台内容已渲染（指标总览/患者概览）',
  /指标总览|患者概览|患者人数/.test(dom?.bodyTextSample ?? ''),
  mask((dom?.bodyTextSample ?? '').match(/指标总览|患者概览|患者人数/)?.[0]),
);

// 第 9 项：仅在有异常且开启 AI 时校验诊断，否则记为跳过（保留断言，不删除）
if (issues.length > 0 && aiEnabled) {
  const issueDetail = (await req('GET', `/api/issues/${issues[0].id}`)).json?.data;
  check('真实 AI 完成诊断', Boolean(issueDetail?.diagnosis), issueDetail?.diagnosis?.model);
} else {
  skip('真实 AI 完成诊断', aiEnabled ? '本次无异常' : 'REAL_AI_ENABLED 未开启');
}

/* -------------------------------- 汇总输出 -------------------------------- */
const executed = results.filter((item) => !item.skipped);
const failed = executed.filter((item) => !item.pass);
const skipped = results.length - executed.length;
console.log(
  `\n===== ${executed.length - failed.length}/${executed.length} 通过`
  + `${skipped ? `，${skipped} 项跳过` : ''} =====`,
);
console.log(`项目: ${project.id}`);
console.log(`巡检: ${inspectionId}`);
if (failed.length) {
  console.log('失败项：');
  for (const item of failed) console.log(' -', item.name);
  process.exit(1);
}
