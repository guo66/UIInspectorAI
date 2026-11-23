// 壳层与控件规则校验：node scripts/check-ui-rules.mjs --base-url <前端地址> [--inspection-id <ID>]
// 断言：① 面包屑不重复当前页标题（详情页保留上级）；② KPI 卡无迷你趋势柱与装饰图标；
//       ③ 按钮/输入高度 ≥40px，窄屏（390）实体操作 ≥44px；④ 三档无页面级横向滚动。
// 退出码：0 全部通过；1 参数缺失或存在不通过项。
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const readArg = (name, envName) => {
  const index = args.indexOf(`--${name}`);
  if (index >= 0 && args[index + 1] && !args[index + 1].startsWith('--')) return args[index + 1];
  return envName ? process.env[envName] : undefined;
};

const baseUrl = readArg('base-url', 'UI_BASE');
if (!baseUrl) {
  console.error('[check-ui-rules] 缺少前端地址：请传 --base-url 或设置 UI_BASE');
  process.exit(1);
}
const inspectionId = readArg('inspection-id', 'UI_INSPECTION_ID');
if (!inspectionId) {
  console.error('[check-ui-rules] 缺少巡检 ID：请传 --inspection-id 或设置 UI_INSPECTION_ID');
  process.exit(1);
}
const browserChannel = readArg('browser', 'BROWSER_CHANNEL') ?? 'msedge';

/** 路由 → 期望面包屑（null 表示只要求不重复当前页标题） */
const ROUTES = [
  { path: '/', name: '概览', parent: null },
  { path: '/projects', name: '项目管理', parent: null },
  { path: '/inspections', name: '巡检任务', parent: null },
  { path: `/inspections/${inspectionId}`, name: '巡检结果', parent: '巡检任务' },
  { path: '/issues', name: '异常列表', parent: null },
  { path: '/reports', name: '巡检报告', parent: null },
  { path: `/reports/${inspectionId}`, name: '巡检报告', parent: '报告列表' },
];

const failures = [];
function check(ok, message) {
  if (!ok) failures.push(message);
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${message}`);
}

const browser = await chromium.launch({ channel: browserChannel });

async function withPage(width, height, fn) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  try {
    await fn(page);
  } finally {
    await context.close();
  }
  return errors;
}

async function goto(page, path) {
  await page.goto(`${baseUrl.replace(/\/$/, '')}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
}

const readShell = (page) =>
  page.evaluate(() => {
    const titleEl = document.querySelector('h1') ?? document.querySelector('.page-title');
    const crumb = document.querySelector('.breadcrumb, [aria-label="面包屑"]');
    const visible = (el) => el.getClientRects().length > 0;
    const heights = (selector, filter) =>
      [...document.querySelectorAll(selector)]
        .filter((el) => visible(el) && (!filter || filter(el)))
        .map((el) => Math.round(el.getBoundingClientRect().height));
    return {
      title: titleEl?.textContent?.trim() ?? '',
      breadcrumb: crumb ? crumb.textContent.replace(/\s+/g, ' ').trim() : '',
      kpiDeco: document.querySelectorAll('.kpi-spark, .spark-bar, .kpi-icon').length,
      // 四卡对齐：数值顶边、上下文首行顶边、卡底
      kpiCards: [...document.querySelectorAll('.kpi-card')]
        .filter((card) => visible(card) && card.querySelector('.kpi-value'))
        .map((card) => {
          const value = card.querySelector('.kpi-value');
          const context = card.querySelector('.kpi-context');
          return {
            valueTop: Math.round(value.getBoundingClientRect().top),
            contextTop: context ? Math.round(context.getBoundingClientRect().top) : null,
            bottom: Math.round(card.getBoundingClientRect().bottom),
          };
        }),
      solidButtons: heights('.el-button', (el) => !el.classList.contains('is-link') && !el.classList.contains('is-text')),
      inputs: heights('.el-input__wrapper'),
      selects: heights('.el-select__wrapper'),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });

console.log('[check-ui-rules] 面包屑与当前页标题');
for (const route of ROUTES) {
  let shell;
  await withPage(1440, 900, async (page) => {
    await goto(page, route.path);
    shell = await readShell(page);
  });
  const titleOk = shell.title === route.name;
  check(titleOk, `${route.path} 页面标题为「${shell.title}」（期望「${route.name}」）`);
  const repeats = shell.breadcrumb.includes(shell.title) && shell.title.length > 0;
  check(!repeats, `${route.path} 面包屑「${shell.breadcrumb}」不重复当前页标题`);
  if (route.parent) {
    check(shell.breadcrumb.includes(route.parent), `${route.path} 面包屑保留上级「${route.parent}」`);
  }
}

console.log('\n[check-ui-rules] 概览 KPI 卡元素与横向滚动');
for (const [width, height] of [
  [1440, 900],
  [768, 1024],
  [390, 844],
]) {
  let shell;
  const errors = await withPage(width, height, async (page) => {
    await goto(page, '/');
    await page.waitForSelector('.kpi-value', { timeout: 8000 }).catch(() => {});
    shell = await readShell(page);
  });
  // 口径：验收 6/9 与设计 §6.1（06803a8）均为「卡内装饰图标全宽度不保留」，故三档都断言 0
  check(shell.kpiDeco === 0, `${width} 档 KPI 卡内迷你趋势柱/装饰图标数量为 0（实测 ${shell.kpiDeco}）`);
  if (width === 1440) {
    const values = shell.kpiCards.map((card) => card.valueTop);
    const contexts = shell.kpiCards.map((card) => card.contextTop).filter((value) => value !== null);
    const bottoms = shell.kpiCards.map((card) => card.bottom);
    const spread = (list) => (list.length > 0 ? Math.max(...list) - Math.min(...list) : 999);
    check(shell.kpiCards.length === 4, `1440 档 KPI 卡数量为 4（实测 ${shell.kpiCards.length}）`);
    check(spread(values) <= 1, `1440 档四卡数值顶边一致（极差 ${spread(values)}px）`);
    check(spread(contexts) <= 1, `1440 档四卡上下文首行顶边一致（极差 ${spread(contexts)}px）`);
    check(spread(bottoms) <= 1, `1440 档四卡卡底一致（极差 ${spread(bottoms)}px）`);
  }
  check(!shell.overflow, `${width} 档无页面级横向滚动`);
  check(errors.length === 0, `${width} 档零 console error（实测 ${errors.length}）`);
}

console.log('');
console.log('[check-ui-rules] 控件高度（按钮 / 选择器 / 弹窗内输入）');
for (const [width, height, minSolid, minInput] of [
  [1440, 900, 40, 40],
  [390, 844, 44, 44],
]) {
  let shell;
  let dialogShell = null;
  await withPage(width, height, async (page) => {
    await goto(page, '/inspections');
    shell = await readShell(page);
    // 项目管理的新建弹窗提供可见输入框，用于第三类控件实测
    await goto(page, '/projects');
    const trigger = page.locator('.page-header .el-button').first();
    if ((await trigger.count()) > 0) {
      await trigger.click();
      await page.waitForSelector('.el-dialog .el-input__wrapper', { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(300);
      dialogShell = await readShell(page);
      await page.keyboard.press('Escape');
    }
  });
  const buttons = shell.solidButtons;
  const selects = shell.selects;
  const inputs = dialogShell ? dialogShell.inputs : [];
  check(
    buttons.length > 0 && buttons.every((value) => value >= minSolid),
    `${width} 档实体按钮高度 ≥${minSolid}px（实测 ${buttons.join('/') || '无'}）`,
  );
  check(
    selects.length > 0 && selects.every((value) => value >= minInput),
    `${width} 档选择器高度 ≥${minInput}px（实测 ${selects.join('/') || '无'}）`,
  );
  check(
    inputs.length > 0 && inputs.every((value) => value >= minInput),
    `${width} 档输入框高度 ≥${minInput}px（实测 ${inputs.join('/') || '无'}）`,
  );
}

await browser.close();

if (failures.length > 0) {
  console.error(`\n[check-ui-rules] ${failures.length} 项不通过`);
  process.exit(1);
}
console.log('\n[check-ui-rules] 全部通过');
