// 真实系统 8 页只读巡检入口：把 8 条 hash 路由写入同一项目，跑一轮并输出逐页 JSON
//
// 用法：
//   SMOKE_BASE=http://<后端主机>:<后端端口> \
//   REAL_BASE=https://<内网主机>:<端口> \
//   REAL_USER=<只读账号> REAL_PASS=<密码> [REAL_ORG=<机构名>] \
//   node scripts/real-system-8pages.mjs [--pages all|<页面名>[,<页面名>...]] [--out <reports 路径>]
//
// 或用仓外凭据文件：REAL_USER_REF=<仓外 JSON>（{"user":"...","pass":"..."}）。
// 可选：REAL_PROJECT_NAME 覆盖项目名；REAL_AI_ENABLED=1 启用 AI（默认关闭，避免页面文本外发）。
//
// 输出：stdout 只输出一段 JSON（供下游采集），过程日志一律写 stderr。
//   { projectId, inspectionId, runStartedAt, runFinishedAt, totalDurationMs,
//     pages: [ { page, routePath, status, durationMs, httpStatus, issueCount,
//                consoleErrors, networkErrors, slowRequests, screenshot } ] }
//
// 只读：巡检期间不配置交互步骤（steps 为空、submitEnabled=false），不做业务写操作。
import fs from 'node:fs';
import path from 'node:path';
import { classifyFailure, loadRealSystemEnv, repoRootDir } from './lib/real-system-env.mjs';

/** 8 个只读页面：名称与 hash 路由一一对应（实际地址为 <REAL_BASE>/login#<route>） */
const PAGES = [
  { name: '工作台', route: '/workpanel' },
  { name: '患者档案', route: '/patientarchieve' },
  { name: '随访患者管理', route: '/visitpatientmanage' },
  { name: '随访项目', route: '/visitproject' },
  { name: '筛查项目', route: '/screeningproject' },
  { name: '设备列表', route: '/device' },
  { name: '机构管理', route: '/organization' },
  { name: '用户管理', route: '/usermanage' },
];

const DEFAULT_PROJECT_NAME = '心吉康心血管健康综合管理平台（真实系统）';
const ROUTE_PREFIX = '/login#';

/* -------------------------------- 参数解析 -------------------------------- */
const argv = process.argv.slice(2);
function argValue(flag) {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

const pagesArg = (argValue('--pages') ?? 'all').trim();
const outArg = argValue('--out');

/** --out 必须落在仓库的 reports/ 下（证据不入 Git）；仓库根由脚本位置推导，不依赖 cwd */
const outPath = (() => {
  if (!outArg) return null;
  const abs = path.resolve(outArg);
  const reportsRoot = path.join(repoRootDir(), 'reports');
  if (!abs.startsWith(reportsRoot + path.sep)) {
    console.error(`✗ --out 必须位于 <仓库>/reports/ 下（证据不入 Git）：${outArg}`);
    process.exit(2);
  }
  return abs;
})();

let env;
try {
  env = loadRealSystemEnv();
} catch (err) {
  console.error(`✗ ${err.message}`);
  process.exit(2);
}
const { backend, base, user, pass, credentialSource, org, aiEnabled, loginConfig, mask } = env;

const projectName = (process.env.REAL_PROJECT_NAME ?? '').trim() || DEFAULT_PROJECT_NAME;
const selected = pagesArg === 'all'
  ? PAGES
  : PAGES.filter((page) => pagesArg.split(',').map((s) => s.trim()).includes(page.name));
if (selected.length === 0) {
  console.error(`✗ --pages 未匹配到任何页面：${pagesArg}（可选：${PAGES.map((p) => p.name).join('、')}）`);
  process.exit(2);
}
// 单页/子集运行使用独立项目，避免改动 8 页主项目的 routes
const targetProjectName = selected.length === PAGES.length
  ? projectName
  : `${projectName}（子集：${selected.map((page) => page.name).join('+')}）`;

console.error(
  `参数：后端=${mask(backend)} 真实系统=${mask(base)} 凭据来源=${credentialSource}（值不回显）`
  + ` 机构=${org ? '已设置' : '未设置'} AI=${aiEnabled ? '开' : '关'}`
  + ` 页面=${selected.length === PAGES.length ? '全部 8 页' : selected.map((p) => p.name).join('、')}`,
);

/* -------------------------------- 后端调用 -------------------------------- */
async function req(method, url, body) {
  try {
    const res = await fetch(backend + url, {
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
    // 后端不可达时返回 status=0，由调用方按失败处理，避免抛栈
    return { status: 0, json: null, text: mask(err?.message ?? 'fetch failed') };
  }
}

const routes = selected.map((page) => ({ name: page.name, path: `${ROUTE_PREFIX}${page.route}` }));
// 只读口径：不配置交互步骤、不做接口断言、AI 默认关闭
const projectPayload = {
  name: targetProjectName,
  baseUrl: base,
  loginUrl: `${base}/login`,
  loginType: 'form',
  username: user,
  password: pass,
  loginConfig,
  routes,
  aiEnabled,
  interactionConfig: { version: 1, submitEnabled: false, steps: [] },
  apiExpectations: [],
};

/* -------------------------- 1. 创建或对齐项目配置 -------------------------- */
const listRes = await req('GET', '/api/projects');
if (listRes.status !== 200) {
  console.error(`✗ 读取项目列表失败：HTTP ${listRes.status} ${mask(listRes.text).slice(0, 200)}`);
  process.exit(1);
}
const existing = (listRes.json?.data ?? []).find((item) => item.name === targetProjectName);

let project;
if (existing) {
  const updated = await req('PUT', `/api/projects/${existing.id}`, projectPayload);
  if (updated.status !== 200) {
    console.error(`✗ 更新项目配置失败：HTTP ${updated.status} ${mask(updated.text).slice(0, 300)}`);
    process.exit(1);
  }
  project = updated.json.data;
  console.error(`复用项目 ${project.id}，routes 已对齐 ${routes.length} 页`);
} else {
  const created = await req('POST', '/api/projects', projectPayload);
  if (created.status !== 201) {
    console.error(`✗ 创建项目失败：HTTP ${created.status} ${mask(created.text).slice(0, 300)}`);
    process.exit(1);
  }
  project = created.json.data;
  console.error(`创建项目 ${project.id}，写入 ${routes.length} 页`);
}

/* ------------------------------ 2. 发起一轮巡检 ------------------------------ */
const started = await req('POST', `/api/projects/${project.id}/inspections`);
if (started.status !== 202) {
  console.error(`✗ 发起巡检失败：HTTP ${started.status} ${mask(started.text).slice(0, 300)}`);
  process.exit(1);
}
const inspectionId = started.json.data.inspectionId;
console.error(`巡检 ${inspectionId} 已入队（登录耗时由执行器内部完成，不单独暴露）`);

const deadline = Date.now() + 900_000;
let progress = null;
while (Date.now() < deadline) {
  progress = (await req('GET', `/api/inspections/${inspectionId}/progress`)).json?.data;
  console.error(`进度 ${progress?.donePages}/${progress?.totalPages} · ${progress?.status}`);
  if (['success', 'partial', 'failed'].includes(progress?.status)) break;
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
if (!progress || !['success', 'partial', 'failed'].includes(progress.status)) {
  console.error(`✗ 巡检未在超时内结束：${JSON.stringify(progress)}`);
  process.exit(1);
}

/* ------------------------------ 3. 汇总逐页数据 ------------------------------ */
const detail = (await req('GET', `/api/inspections/${inspectionId}`)).json?.data;
const inspection = detail?.inspection ?? {};
const pages = detail?.pages ?? [];
const issues = (await req('GET', `/api/issues?inspectionId=${inspectionId}&limit=500`)).json?.data ?? [];

const routePathOf = new Map(routes.map((route) => [route.name, route.path]));
const startedAt = inspection.startedAt ?? null;
const finishedAt = inspection.finishedAt ?? null;
const totalDurationMs = startedAt && finishedAt
  ? new Date(finishedAt).getTime() - new Date(startedAt).getTime()
  : null;

const outputPages = [];
for (const page of pages) {
  let consoleErrors = 0;
  let networkErrors = 0;
  let slowRequests = 0;
  const raw = await req('GET', `/api/pages/${page.id}`);
  const rawData = raw.json?.data;
  if (raw.status === 200 && rawData) {
    const consoleLog = rawData.consoleLog ?? [];
    const networkLog = rawData.networkLog ?? [];
    consoleErrors = consoleLog.filter((entry) => entry.type === 'error' || entry.type === 'pageerror').length;
    networkErrors = networkLog.filter(
      (entry) => entry.failure || (typeof entry.status === 'number' && entry.status >= 400),
    ).length;
    slowRequests = networkLog.filter((entry) => typeof entry.durationMs === 'number' && entry.durationMs > 1000).length;
  } else {
    console.error(`! 页面 ${page.routeName} 原始采集读取失败：HTTP ${raw.status}`);
  }
  outputPages.push({
    page: page.routeName ?? '',
    routePath: routePathOf.get(page.routeName ?? '') ?? null,
    status: page.status,
    durationMs: page.loadMs ?? null,
    httpStatus: page.httpStatus ?? null,
    issueCount: page.issueCount ?? 0,
    consoleErrors,
    networkErrors,
    slowRequests,
    screenshot: page.screenshotUrl ?? null,
    // 失败页附掩码后的错误与分类（证书/握手、网络不可达、登录判据、其他）
    error: page.error ? mask(page.error).slice(0, 300) : null,
    errorKind: page.error ? classifyFailure(page.error).kind : null,
  });
}

const output = {
  projectId: project.id,
  inspectionId,
  inspectionStatus: inspection.status ?? progress.status,
  runStartedAt: startedAt,
  runFinishedAt: finishedAt,
  totalDurationMs,
  passedPages: inspection.passedPages ?? null,
  totalPages: inspection.totalPages ?? null,
  issueTotal: issues.length,
  pages: outputPages,
};

if (outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf8');
  console.error(`JSON 已写入 ${outPath}`);
}

const failedPages = outputPages.filter((page) => page.status !== 'success');
console.error(
  `汇总：${inspection.status} | 通过 ${inspection.passedPages ?? '-'}/${inspection.totalPages ?? '-'}`
  + ` | 总耗时 ${totalDurationMs ?? '-'}ms | 未通过页 ${failedPages.length}`,
);
for (const page of failedPages) {
  const failure = page.errorKind ? classifyFailure(page.error) : null;
  console.error(
    ` - ${page.page} [${page.status}] http=${page.httpStatus ?? '-'}`
    + `${failure ? ` 分类=${failure.label}（${failure.kind}）` : ''}`,
  );
}
if (inspection.error) {
  const failure = classifyFailure(inspection.error);
  console.error(`任务级失败分类: ${failure.label}（${failure.kind}）— ${failure.hint}`);
  console.error(`任务级错误: ${mask(inspection.error).slice(0, 300)}`);
}

process.stdout.write(JSON.stringify(output, null, 2) + '\n');
if (inspection.status === 'failed') process.exit(1);
