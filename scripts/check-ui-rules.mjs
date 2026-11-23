// 壳层与控件规则校验：node scripts/check-ui-rules.mjs --base-url <前端地址> --inspection-id <巡检ID>
// 断言：① 概览存在唯一 h1（28px/600），其余六页按其当前标题（h1 或过渡期 .page-title）判定标题存在与唯一；
//       七条路由的面包屑均不重复当前页标题，详情页保留上级；
//       ② KPI 卡内无迷你趋势柱与装饰图标（三档为 0）、四卡基线对齐、390 档卡间距 16px；
//       ③ 环形图严重度色板取 --uiai-chart-high/medium/low；
//       ④ 按钮/输入高度 ≥40px，窄屏（390）实体操作 ≥44px；⑤ 三档无页面级横向滚动。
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

/** 路由 → 期望页面标题与面包屑（parent 表示详情页必须保留的上级） */
const ROUTES = [
  // titleStrict：概览已由 req#2 T1 改为唯一 h1，断言强制生效；
  // 其余六页的 h1 改造归属 req#3 的列表组与详情·报告组，本脚本先校验标题唯一与文本一致，
  // 待对应任务交付后逐条改为 titleStrict。
  { path: '/', name: '概览', parent: null, titleStrict: true },
  { path: '/projects', name: '项目管理', parent: null, titleStrict: false },
  { path: '/inspections', name: '巡检任务', parent: null, titleStrict: false },
  { path: `/inspections/${inspectionId}`, name: '巡检结果', parent: '巡检任务', titleStrict: false },
  { path: '/issues', name: '异常列表', parent: null, titleStrict: false },
  { path: '/reports', name: '巡检报告', parent: null, titleStrict: false },
  { path: `/reports/${inspectionId}`, name: '巡检报告', parent: '报告列表', titleStrict: false },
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
    const h1s = [...document.querySelectorAll('h1')];
    const h1 = h1s[0] ?? null;
    const h1Style = h1 ? getComputedStyle(h1) : null;
    const crumb = document.querySelector('.breadcrumb, [aria-label="面包屑"]');
    const visible = (el) => el.getClientRects().length > 0;
    const heights = (selector, filter) =>
      [...document.querySelectorAll(selector)]
        .filter((el) => visible(el) && (!filter || filter(el)))
        .map((el) => Math.round(el.getBoundingClientRect().height));
    // 令牌值解析：把 var(--token) 交给临时元素求值，得到与组件一致的计算色
    const resolve = (token, prop = 'color') => {
      const probe = document.createElement('span');
      probe.style[prop] = `var(${token})`;
      document.body.appendChild(probe);
      const value = getComputedStyle(probe)[prop];
      probe.remove();
      return value;
    };
    return {
      // 概览必须存在唯一 h1；不使用 .page-title 兜底（验收 2）
      h1Count: h1s.length,
      title: h1?.textContent?.trim() ?? '',
      titleFontSize: h1Style?.fontSize ?? '',
      titleFontWeight: h1Style?.fontWeight ?? '',
      // 过渡期标题：尚未改为 h1 的页面用 .page-title（h2）承载，仅用于非严格断言
      legacyTitle: document.querySelector('.page-title')?.textContent?.trim() ?? '',
      breadcrumb: crumb ? crumb.textContent.replace(/\s+/g, ' ').trim() : '',
      kpiDeco: document.querySelectorAll('.kpi-spark, .spark-bar, .kpi-icon').length,
      // 四卡几何：数值顶边、上下文首行顶边、卡底、卡间距（单列时为纵向间隔）
      kpiCards: [...document.querySelectorAll('.kpi-card')]
        .filter((card) => visible(card) && card.querySelector('.kpi-value'))
        .map((card) => {
          const value = card.querySelector('.kpi-value');
          const context = card.querySelector('.kpi-context');
          const box = card.getBoundingClientRect();
          return {
            valueTop: Math.round(value.getBoundingClientRect().top),
            contextTop: context ? Math.round(context.getBoundingClientRect().top) : null,
            top: Math.round(box.top),
            bottom: Math.round(box.bottom),
            left: Math.round(box.left),
          };
        }),
      chartTokens: {
        high: resolve('--uiai-chart-high', 'backgroundColor'),
        medium: resolve('--uiai-chart-medium', 'backgroundColor'),
        low: resolve('--uiai-chart-low', 'backgroundColor'),
      },
      semanticColors: {
        danger: resolve('--uiai-danger', 'backgroundColor'),
        warning: resolve('--uiai-warning', 'backgroundColor'),
      },
      legendColors: {
        high: (() => {
          const el = document.querySelector('.legend-dot--high');
          return el ? getComputedStyle(el).backgroundColor : '';
        })(),
        medium: (() => {
          const el = document.querySelector('.legend-dot--medium');
          return el ? getComputedStyle(el).backgroundColor : '';
        })(),
        low: (() => {
          const el = document.querySelector('.legend-dot--low');
          return el ? getComputedStyle(el).backgroundColor : '';
        })(),
      },
      solidButtons: heights('.el-button', (el) => !el.classList.contains('is-link') && !el.classList.contains('is-text')),
      inputs: heights('.el-input__wrapper'),
      selects: heights('.el-select__wrapper'),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });

console.log('[check-ui-rules] 面包屑与页面标题（唯一 h1）');
for (const route of ROUTES) {
  let shell;
  await withPage(1440, 900, async (page) => {
    await goto(page, route.path);
    shell = await readShell(page);
  });
  if (route.titleStrict) {
    check(shell.h1Count === 1, `${route.path} 恰好一个 h1（实测 ${shell.h1Count}）`);
    check(shell.title === route.name, `${route.path} h1 文本为「${shell.title}」（期望「${route.name}」）`);
    check(shell.titleFontSize === '28px', `${route.path} h1 字号 28px（实测 ${shell.titleFontSize || '无'}）`);
    check(
      Number(shell.titleFontWeight) >= 600,
      `${route.path} h1 字重 ≥600（实测 ${shell.titleFontWeight || '无'}）`,
    );
  } else {
    // 过渡判定：不得出现多个 h1，标题文本与期望一致；h1 改造完成后再收紧
    check(shell.h1Count <= 1, `${route.path} 标题未重复（h1 数量 ${shell.h1Count}）`);
    const current = shell.title || shell.legacyTitle;
    check(
      current === route.name,
      `${route.path} 标题为「${current}」（期望「${route.name}」；h1 改造待该页所属任务）`,
    );
  }
  // 面包屑重复判定必须基于页面实际标题：概览为 h1，其余六页在改为 h1 前为 .page-title，
  // 若标题取不到则断言会空转，故先校验标题存在再比对
  const currentTitle = shell.title || shell.legacyTitle;
  check(currentTitle.length > 0, `${route.path} 存在页面标题（h1 或过渡期 .page-title）`);
  const repeats = currentTitle.length > 0 && shell.breadcrumb.includes(currentTitle);
  check(!repeats, `${route.path} 面包屑「${shell.breadcrumb}」不重复当前页标题「${currentTitle}」`);
  if (route.parent) {
    check(shell.breadcrumb.includes(route.parent), `${route.path} 面包屑保留上级「${route.parent}」`);
  }
}

console.log('\n[check-ui-rules] 概览 KPI 卡元素、卡间距与图表色板');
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
  // 口径：req#2 验收 6/9 与设计 §6.1（06803a8）均为「卡内装饰图标全宽度不保留」，三档都断言 0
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
    for (const key of ['high', 'medium', 'low']) {
      // 图例只渲染计数大于 0 的严重度；缺项时跳过色点比对，但仍校验令牌本身
      if (shell.legendColors[key] === '') {
        check(shell.chartTokens[key] !== '', `1440 档图表令牌 --uiai-chart-${key} 已定义（无该严重度数据，跳过色点比对）`);
        continue;
      }
      check(
        shell.legendColors[key] === shell.chartTokens[key],
        `1440 档严重度色点 ${key} 取自图表令牌（色点 ${shell.legendColors[key]} / 令牌 ${shell.chartTokens[key]}）`,
      );
    }
    const semantic = shell.semanticColors ?? {};
    for (const key of ['high', 'medium']) {
      const semanticKey = key === 'high' ? 'danger' : 'warning';
      if (semantic[semanticKey] && shell.chartTokens[key]) {
        check(
          semantic[semanticKey] !== shell.chartTokens[key],
          `1440 档图表色板 ${key} 与语义色 --uiai-${semanticKey} 解耦（图表 ${shell.chartTokens[key]} / 语义 ${semantic[semanticKey]}）`,
        );
      }
    }
  }
  if (width === 390) {
    const cards = [...shell.kpiCards].sort((a, b) => a.top - b.top);
    const gaps = cards.slice(1).map((card, index) => card.top - cards[index].bottom);
    check(shell.kpiCards.length === 4, `390 档 KPI 卡数量为 4（实测 ${shell.kpiCards.length}）`);
    check(
      gaps.length === 3 && gaps.every((gap) => gap === 16),
      `390 档 KPI 卡间距为 16px（实测 ${gaps.join('/') || '无'}）`,
    );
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
