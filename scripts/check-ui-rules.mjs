// 界面规则校验（壳层 + 概览 + 列表组）：node scripts/check-ui-rules.mjs --base-url <前端地址> --inspection-id <巡检ID>
// 断言分组（与控制台输出的编号一致）：
//   ① 页面标题与面包屑：概览、项目管理、巡检任务、异常列表（req#3 R2）为唯一 h1（28px/600）；
//      其余页面按其当前标题（h1 或过渡期 .page-title）判定标题唯一与一致，待所属任务改为 h1 后置 titleStrict；
//      七条路由面包屑不重复当前页标题、详情页保留上级；
//   ② 概览 KPI：装饰元素三档为 0、四卡基线对齐、390 卡间距 16px、严重度色点取图表令牌且与语义色解耦；
//   ③ 列表页表格规范：表头 44px/13px、行 48px、工具条位于卡片首行且操作右对齐到内容边界；
//   ④ 响应式：768 隐藏次要列、390 表格在容器内滚动且页面无横向滚动；
//   ⑤ 三态：空态（含两种空态与清除筛选）、加载骨架、错误重试；
//   ⑥ 弹窗两段结构、抽屉三段结构与宽度（720px，窄屏近全屏），异常列表行点击可打开抽屉；
//   ⑦ 标签口径：严重度与状态标签一律浅底深字，底色/文字/边框必须等于对应语义令牌，
//      防止 effect="dark" 的实底反白回潮（req#3 第 8 条）；
//   ⑨ 详情·报告组结构：摘要条为单卡片 4 格、报告页 8+4 栅格、分节标题 16px 带计数说明；
//   ⑩ 增强配置与证据展示：项目弹窗增强三块与视觉基线表、异常类型筛选 12 项、巡检详情交互日志展开面板；
//   ⑪ 侧栏导航项名与页面标题一致：/reports 导航与本页 h1 均为「报告列表」，侧栏不得再出现「巡检报告」；
//   ⑧ 控件高度：实体按钮/输入/选择器 ≥40px，390 档 ≥44px。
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
const root = baseUrl.replace(/\/$/, '');

/** 路由 → 期望标题与面包屑；titleStrict=true 表示该页必须存在唯一 h1（28px/600） */
const ROUTES = [
  { path: '/', name: '概览', parent: null, titleStrict: true },
  { path: '/projects', name: '项目管理', parent: null, titleStrict: true },
  { path: '/inspections', name: '巡检任务', parent: null, titleStrict: true },
  { path: `/inspections/${inspectionId}`, name: '巡检结果', parent: '巡检任务', titleStrict: true },
  { path: '/issues', name: '异常列表', parent: null, titleStrict: true },
  // 报告列表与报告详情必须区分标题：列表为「报告列表」，详情为「巡检报告」（设计 §5.1 裁定）
  { path: '/reports', name: '报告列表', parent: null, titleStrict: true },
  { path: `/reports/${inspectionId}`, name: '巡检报告', parent: '报告列表', titleStrict: true },
];

const LIST_PAGES = [
  { path: '/projects', name: '项目管理' },
  { path: '/inspections', name: '巡检任务' },
  { path: '/issues', name: '异常列表' },
  // /reports 此前只有 1440 的 ⑨ 组结构断言，没有 ③/④ 的具名数值断言；
  // 加入后其 768 隐藏次要列、390 容器内滚动与零 console error 才被真正覆盖（R4 裁定第 4 条）
  { path: '/reports', name: '报告列表' },
];

/** 接口路径锚定正则：不可用通配前缀，否则 Vite 的 /src/api/x.ts 模块会被拦成 JSON（设计 §15） */
const API = {
  stats: /\/api\/stats\/overview(\?|$)/,
  projects: /\/api\/projects(\?|$)/,
  inspections: /\/api\/inspections(\?|$)/,
  issues: /\/api\/issues(\?|$)/,
};

const EMPTY_OVERVIEW = {
  projectCount: 0,
  inspectionCount: 0,
  issueCount: 0,
  highIssueCount: 0,
  recentInspections: [],
  severityDistribution: [
    { severity: 'high', count: 0 },
    { severity: 'medium', count: 0 },
    { severity: 'low', count: 0 },
  ],
};
const SAMPLE_PROJECT = {
  id: 'p-check-1',
  name: '校验用项目',
  baseUrl: 'http://127.0.0.1:1',
  loginUrl: null,
  loginType: 'none',
  username: null,
  routes: [{ name: '首页', path: '/' }],
  aiEnabled: false,
  hasPassword: false,
  lastInspectionStatus: null,
  lastInspectionAt: null,
};

const okBody = (data) => JSON.stringify({ ok: true, data });
const errBody = (code, message) => JSON.stringify({ ok: false, error: { code, message } });

const failures = [];
function check(ok, message) {
  if (!ok) failures.push(message);
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${message}`);
}

const browser = await chromium.launch({ channel: browserChannel });

async function withPage(width, height, fn, routes = []) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  for (const [pattern, handler] of routes) await context.route(pattern, handler);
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
  await page.goto(`${root}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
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
    // 令牌值解析：交给临时元素求值，得到与组件一致的计算色
    const resolve = (token, prop = 'color') => {
      const probe = document.createElement('span');
      probe.style[prop] = `var(${token})`;
      document.body.appendChild(probe);
      const value = getComputedStyle(probe)[prop];
      probe.remove();
      return value;
    };
    const card = document.querySelector('.card');
    const toolbar = document.querySelector('.table-toolbar');
    const scroller = document.querySelector('.el-table .el-scrollbar__wrap');
    const actions = document.querySelector('.table-toolbar__actions');
    return {
      h1Count: h1s.length,
      title: h1?.textContent?.trim() ?? '',
      titleFontSize: h1Style?.fontSize ?? '',
      titleFontWeight: h1Style?.fontWeight ?? '',
      // 过渡期标题：尚未改为 h1 的页面用 .page-title（h2）承载，仅用于非严格断言
      legacyTitle: document.querySelector('.page-title')?.textContent?.trim() ?? '',
      breadcrumb: crumb ? crumb.textContent.replace(/\s+/g, ' ').trim() : '',
      kpiDeco: document.querySelectorAll('.kpi-spark, .spark-bar, .kpi-icon').length,
      kpiCards: [...document.querySelectorAll('.kpi-card')]
        .filter((element) => visible(element) && element.querySelector('.kpi-value'))
        .map((element) => {
          const value = element.querySelector('.kpi-value');
          const context = element.querySelector('.kpi-context');
          const box = element.getBoundingClientRect();
          return {
            valueTop: Math.round(value.getBoundingClientRect().top),
            contextTop: context ? Math.round(context.getBoundingClientRect().top) : null,
            top: Math.round(box.top),
            bottom: Math.round(box.bottom),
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
      table: {
        headerHeights: heights('.el-table__header th'),
        headerFontSize: (() => {
          const th = document.querySelector('.el-table__header th .cell');
          return th ? getComputedStyle(th).fontSize : '';
        })(),
        rowHeights: heights('.el-table__body .el-table__row'),
        headerCells: document.querySelectorAll('.el-table__header th').length,
        rows: document.querySelectorAll('.el-table__body .el-table__row').length,
        toolbarInsideCard: Boolean(card && toolbar && card.contains(toolbar)),
        // 与工具条内容右边界比较：工具条自身有 padding-right，不能直接比卡片外边界
        actionsInsetToContent: (() => {
          if (!actions || !toolbar) return null;
          const style = getComputedStyle(toolbar);
          const contentRight = toolbar.getBoundingClientRect().right - parseFloat(style.paddingRight || '0');
          return Math.round(contentRight - actions.getBoundingClientRect().right);
        })(),
        // Element Plus 的实际横向滚动容器是 .el-scrollbar__wrap
        containerScrollable: scroller ? scroller.scrollWidth > scroller.clientWidth + 1 : false,
        severityDots: document.querySelectorAll('.el-table__body .severity__dot').length,
        fixedRightCells: document.querySelectorAll('.el-table__body tr td.el-table-fixed-column--right').length,
      },
      emptyStateText: document.querySelector('[data-testid="empty-state"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      skeletonRows: document.querySelectorAll('[data-testid="skeleton"] .skeleton-row').length,
      errorState: Boolean(document.querySelector('[data-testid="error-state"]')),
      solidButtons: heights('.el-button', (el) => !el.classList.contains('is-link') && !el.classList.contains('is-text')),
      inputs: heights('.el-input__wrapper'),
      selects: heights('.el-select__wrapper'),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });

const spread = (list) => (list.length > 0 ? Math.max(...list) - Math.min(...list) : 999);

console.log('[check-ui-rules] ① 页面标题与面包屑');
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
    check(shell.h1Count <= 1, `${route.path} 标题未重复（h1 数量 ${shell.h1Count}）`);
    const current = shell.title || shell.legacyTitle;
    check(
      current === route.name,
      `${route.path} 标题为「${current}」（期望「${route.name}」；h1 改造待该页所属任务）`,
    );
  }
  // 面包屑重复判定必须基于页面实际标题：概览/列表页为 h1，其余在改为 h1 前为 .page-title，
  // 若标题取不到则断言会空转，故先校验标题存在再比对
  const currentTitle = shell.title || shell.legacyTitle;
  check(currentTitle.length > 0, `${route.path} 当前页标题可识别（h1 或过渡期 .page-title）`);
  const repeats = currentTitle.length > 0 && shell.breadcrumb.includes(currentTitle);
  check(!repeats, `${route.path} 面包屑「${shell.breadcrumb}」不重复当前页标题「${currentTitle}」`);
  if (route.parent) {
    check(shell.breadcrumb.includes(route.parent), `${route.path} 面包屑保留上级「${route.parent}」`);
  }
}

console.log('\n[check-ui-rules] ② 概览 KPI 卡元素、卡间距与图表色板');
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
  check(shell.kpiDeco === 0, `${width} 档 KPI 卡内迷你趋势柱/装饰图标数量为 0（实测 ${shell.kpiDeco}）`);
  if (width === 1440) {
    const values = shell.kpiCards.map((card) => card.valueTop);
    const contexts = shell.kpiCards.map((card) => card.contextTop).filter((value) => value !== null);
    const bottoms = shell.kpiCards.map((card) => card.bottom);
    check(shell.kpiCards.length === 4, `1440 档 KPI 卡数量为 4（实测 ${shell.kpiCards.length}）`);
    check(spread(values) <= 1, `1440 档四卡数值顶边一致（极差 ${spread(values)}px）`);
    check(spread(contexts) <= 1, `1440 档四卡上下文首行顶边一致（极差 ${spread(contexts)}px）`);
    check(spread(bottoms) <= 1, `1440 档四卡卡底一致（极差 ${spread(bottoms)}px）`);
    for (const key of ['high', 'medium', 'low']) {
      if (shell.legendColors[key] === '') {
        check(shell.chartTokens[key] !== '', `1440 档图表令牌 --uiai-chart-${key} 已定义（无该严重度数据，跳过色点比对）`);
        continue;
      }
      check(
        shell.legendColors[key] === shell.chartTokens[key],
        `1440 档严重度色点 ${key} 取自图表令牌（色点 ${shell.legendColors[key]} / 令牌 ${shell.chartTokens[key]}）`,
      );
    }
    for (const key of ['high', 'medium']) {
      const semanticKey = key === 'high' ? 'danger' : 'warning';
      if (shell.semanticColors[semanticKey] && shell.chartTokens[key]) {
        check(
          shell.semanticColors[semanticKey] !== shell.chartTokens[key],
          `1440 档图表色板 ${key} 与语义色 --uiai-${semanticKey} 解耦（图表 ${shell.chartTokens[key]} / 语义 ${shell.semanticColors[semanticKey]}）`,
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
  check(errors.length === 0, `${width} 档概览零 console error（实测 ${errors.length}）`);
}

console.log('\n[check-ui-rules] ③ 列表页表格规范与工具条（1440）');
const headerCounts = {};
for (const target of LIST_PAGES) {
  let shell;
  const errors = await withPage(1440, 900, async (page) => {
    await goto(page, target.path);
    shell = await readShell(page);
  });
  headerCounts[target.path] = shell.table.headerCells;
  const headerOk = shell.table.headerHeights.length > 0 && shell.table.headerHeights.every((value) => value === 44);
  check(headerOk, `${target.path} 表头行高 44px（实测 ${shell.table.headerHeights.join('/') || '无'}）`);
  const rowsOk = shell.table.rowHeights.length === 0 || shell.table.rowHeights.every((value) => value === 48);
  check(rowsOk, `${target.path} 数据行高 48px（实测 ${shell.table.rowHeights.join('/') || '无数据行'}）`);
  check(shell.table.headerFontSize === '13px', `${target.path} 表头字号 13px（实测 ${shell.table.headerFontSize || '无'}）`);
  check(shell.table.toolbarInsideCard, `${target.path} 工具条位于表格卡片首行`);
  check(
    shell.table.actionsInsetToContent !== null && Math.abs(shell.table.actionsInsetToContent) <= 1,
    `${target.path} 工具条操作右对齐到内容边界（距内容右边界 ${shell.table.actionsInsetToContent}px）`,
  );
  check(!shell.overflow, `${target.path} 1440 档无页面级横向滚动`);
  check(errors.length === 0, `${target.path} 1440 档零 console error（实测 ${errors.length}）`);
}

console.log('\n[check-ui-rules] ④ 响应式：768 隐藏次要列、390 容器内滚动');
for (const target of LIST_PAGES) {
  for (const [width, height] of [
    [768, 1024],
    [390, 844],
  ]) {
    let shell;
    const errors = await withPage(width, height, async (page) => {
      await goto(page, target.path);
      shell = await readShell(page);
    });
    check(
      shell.table.headerCells < headerCounts[target.path],
      `${target.path} ${width} 档隐藏次要列（表头列数 ${shell.table.headerCells} < 1440 的 ${headerCounts[target.path]}）`,
    );
    check(!shell.overflow, `${target.path} ${width} 档无页面级横向滚动`);
    if (width === 390) {
      // 390 档允许两种正确形态：列宽超出时只在表格容器内滚动（读 .el-scrollbar__wrap）；
      // 或隐藏次要列后完整适配（表头列数 ≤3）。两种都不允许页面级横向滚动（上面已断言）。
      check(
        shell.table.containerScrollable || shell.table.headerCells <= 3,
        `${target.path} 390 档表格仅容器内滚动或完整适配（容器滚动 ${shell.table.containerScrollable} / 表头列数 ${shell.table.headerCells}）`,
      );
      check(shell.table.fixedRightCells > 0, `${target.path} 390 档行操作列固定（右固定单元格 ${shell.table.fixedRightCells} 个）`);
    }
    check(errors.length === 0, `${target.path} ${width} 档零 console error（实测 ${errors.length}）`);
  }
}

console.log('\n[check-ui-rules] ⑤ 三态：空态 / 加载骨架 / 错误重试');
{
  let shell;
  await withPage(
    1440,
    900,
    async (page) => {
      await goto(page, '/projects');
      await page.waitForSelector('[data-testid="empty-state"]', { timeout: 6000 }).catch(() => {});
      shell = await readShell(page);
    },
    [[API.projects, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: okBody([]) })]],
  );
  check(shell.emptyStateText.includes('还没有项目'), `项目管理空态文案为「还没有项目」（实测「${shell.emptyStateText}」）`);
  check(shell.emptyStateText.includes('新增项目'), '项目管理空态提供「新增项目」主操作');
  check(shell.table.headerHeights.length > 0, '项目管理空态仍保留表头（EmptyState 在 #empty 插槽内）');
}
{
  let shell;
  await withPage(
    1440,
    900,
    async (page) => {
      await goto(page, '/inspections');
      await page.waitForSelector('[data-testid="empty-state"]', { timeout: 6000 }).catch(() => {});
      shell = await readShell(page);
    },
    [
      [API.projects, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: okBody([]) })],
      [API.inspections, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: okBody([]) })],
    ],
  );
  check(shell.emptyStateText.includes('尚未选择项目'), `巡检任务无项目时空态为「尚未选择项目」（实测「${shell.emptyStateText}」）`);
}
{
  let shell;
  await withPage(
    1440,
    900,
    async (page) => {
      await goto(page, '/inspections');
      await page.waitForSelector('[data-testid="empty-state"]', { timeout: 6000 }).catch(() => {});
      shell = await readShell(page);
    },
    [
      [API.projects, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: okBody([SAMPLE_PROJECT]) })],
      [API.inspections, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: okBody([]) })],
    ],
  );
  check(
    shell.emptyStateText.includes('还没有巡检记录'),
    `巡检任务有项目无记录时空态为「还没有巡检记录」（实测「${shell.emptyStateText}」）`,
  );
}
{
  let shell;
  await withPage(
    1440,
    900,
    async (page) => {
      await goto(page, '/issues');
      await page.waitForSelector('[data-testid="empty-state"]', { timeout: 6000 }).catch(() => {});
      shell = await readShell(page);
    },
    [[API.issues, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: okBody([]) })]],
  );
  check(shell.emptyStateText.includes('暂无异常'), `异常列表无数据空态为「暂无异常」（实测「${shell.emptyStateText}」）`);
}
{
  let filtered;
  let cleared;
  await withPage(
    1440,
    900,
    async (page) => {
      await goto(page, '/issues');
      await page.locator('.filter-severity').first().click();
      const option = page.locator('.el-select-dropdown__item', { hasText: '高危' }).first();
      await option.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
      await option.click();
      await page.waitForSelector('[data-testid="empty-state"]', { timeout: 6000 }).catch(() => {});
      filtered = await page.evaluate(() => ({
        text: document.querySelector('[data-testid="empty-state"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        hasClear: [...document.querySelectorAll('[data-testid="empty-state"] .el-button')].some((el) =>
          el.textContent.includes('清除筛选'),
        ),
      }));
      const clear = page.locator('[data-testid="empty-state"] .el-button', { hasText: '清除筛选' }).first();
      if ((await clear.count()) > 0) await clear.click();
      await page.waitForTimeout(600);
      cleared = await page.evaluate(() => ({
        stillFilteredEmpty: (document.querySelector('[data-testid="empty-state"]')?.textContent ?? '').includes('没有符合条件'),
      }));
    },
    [[API.issues, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: okBody([]) })]],
  );
  check(filtered.text.includes('没有符合条件的异常'), `筛选用尽时空态为「没有符合条件的异常」（实测「${filtered.text}」）`);
  check(filtered.hasClear, '筛选空态提供「清除筛选」操作');
  check(!cleared.stillFilteredEmpty, '点击「清除筛选」后空态切换为「暂无异常」');
}
{
  let shell;
  const errors = await withPage(
    1440,
    900,
    async (page) => {
      // 加载态不等 networkidle：否则延迟接口先返回、骨架已经消失了
      await page.goto(`${root}/issues`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForSelector('[data-testid="skeleton"]', { timeout: 8000 }).catch(() => {});
      shell = await readShell(page);
    },
    [
      [
        API.issues,
        async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 20000));
          await route.fulfill({ status: 200, contentType: 'application/json', body: okBody([]) });
        },
      ],
    ],
  );
  check(shell.skeletonRows >= 5, `异常列表加载态为骨架行（实测 ${shell.skeletonRows} 行）`);
  check(!shell.errorState, '异常列表加载态不同时显示错误态');
  check(errors.length === 0, `异常列表加载态零 console error（实测 ${errors.length}）`);
}
{
  let shell;
  let retried = false;
  await withPage(
    1440,
    900,
    async (page) => {
      await goto(page, '/projects');
      await page.waitForSelector('[data-testid="error-state"]', { timeout: 6000 }).catch(() => {});
      shell = await readShell(page);
      const retry = page.locator('[data-testid="error-state"] .el-button').first();
      if ((await retry.count()) > 0) {
        const request = page.waitForRequest(API.projects, { timeout: 5000 }).catch(() => null);
        await retry.click();
        retried = Boolean(await request);
      }
    },
    [[API.projects, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: errBody('INTERNAL_ERROR', '列表接口暂时不可用') })]],
  );
  check(shell.errorState, '项目管理请求失败时显示错误态');
  check(shell.emptyStateText === '', '错误态不与空态同时出现');
  check(retried, '点击「重试」重新发起列表请求');
}

console.log('\n[check-ui-rules] ⑥ 弹窗两段结构与抽屉三段结构');
{
  let dialog;
  await withPage(1440, 900, async (page) => {
    await goto(page, '/projects');
    await page.locator('.page-header .el-button').first().click();
    await page.waitForSelector('.el-dialog .form-section', { timeout: 6000 }).catch(() => {});
    dialog = await page.evaluate(() => {
      const body = document.querySelector('.el-dialog__body');
      const sections = [...document.querySelectorAll('.el-dialog .form-section')];
      const titles = sections.map((section) => {
        const heading = section.querySelector('.form-section__title');
        return { text: heading?.textContent?.trim() ?? '', fontSize: heading ? getComputedStyle(heading).fontSize : '' };
      });
      const label = document.querySelector('.el-dialog .el-form-item__label');
      return {
        sections: sections.length,
        titles,
        labelWidth: label ? Math.round(label.getBoundingClientRect().width) : null,
        bodyScrollable: body ? getComputedStyle(body).overflowY : '',
      };
    });
  });
  check(
    dialog.sections >= 3 &&
      dialog.titles.some((title) => title.text.includes('基础信息')) &&
      dialog.titles.some((title) => title.text.includes('登录配置')) &&
      dialog.titles.some((title) => title.text.includes('巡检增强')),
    `项目弹窗分段含「基础信息」「登录配置」「巡检增强」（实测 ${dialog.sections} 段：${dialog.titles.map((title) => title.text).join(' / ')}）`,
  );
  check(
    dialog.titles.every((title) => title.fontSize === '16px'),
    `弹窗段标题 16px（实测 ${dialog.titles.map((title) => title.fontSize).join('/') || '无'}）`,
  );
  check(
    dialog.titles.every((title) => title.text.length > 0),
    `弹窗段标题均有文本（实测「${dialog.titles.map((title) => title.text).join(' / ')}」）`,
  );
  check(dialog.labelWidth === 110, `弹窗表单标签宽 110px（实测 ${dialog.labelWidth}px）`);
  check(dialog.bodyScrollable === 'auto', `弹窗正文独立滚动（overflow-y: ${dialog.bodyScrollable}）`);
}
{
  const listResponse = await fetch(`${root}/api/issues?limit=1`).then((res) => res.json()).catch(() => null);
  const issue = listResponse?.data?.[0];
  if (!issue) {
    console.log('  skip  当前库无异常数据，跳过抽屉结构与行点击断言（需先执行一次巡检）');
  } else {
    // 行点击打开抽屉：设计 §6.5 与交付物 3 要求行本身可点开，不能只靠操作列按钮
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ]) {
      let rowClick;
      await withPage(width, height, async (page) => {
        await goto(page, '/issues');
        const row = page.locator('.issues-table .el-table__body .el-table__row').first();
        if ((await row.count()) > 0) {
          // 点标题单元格（而非操作列按钮），验证行级点击
          await row.locator('td').first().click();
        }
        await page.waitForSelector('.el-drawer .drawer-section', { timeout: 6000 }).catch(() => {});
        rowClick = await page.evaluate(() => {
          const el = document.querySelector('.el-drawer');
          return {
            hasRow: document.querySelectorAll('.issues-table .el-table__body .el-table__row').length > 0,
            opened: Boolean(el && el.getBoundingClientRect().width > 0),
            width: el ? Math.round(el.getBoundingClientRect().width) : 0,
            sections: document.querySelectorAll('.el-drawer .drawer-section').length,
          };
        });
      });
      // 按钮入口：@click.stop 后不应再叠加 row-click，详情请求应为 1 次
      let buttonHits = 0;
      await withPage(width, height, async (page) => {
        page.on('request', (request) => {
          if (/\/api\/issues\/[0-9a-f-]{8,}/.test(request.url())) buttonHits += 1;
        });
        await goto(page, '/issues');
        const btn = page.locator('.issues-table .el-table__body .el-table__row').first().locator('.el-button');
        if ((await btn.count()) > 0) {
          buttonHits = 0;
          await btn.click();
          await page.waitForSelector('.el-drawer .drawer-section', { timeout: 6000 }).catch(() => {});
          await page.waitForTimeout(600);
        }
      });
      check(rowClick.hasRow, `${width} 档异常列表有数据行可供点击`);
      check(buttonHits === 1, `${width} 档「查看」按钮只发 1 次详情请求（实测 ${buttonHits} 次，M1 回归）`);
      check(rowClick.opened, `${width} 档点击首行打开抽屉（实测抽屉宽度 ${rowClick.width}px）`);
      check(rowClick.sections === 3, `${width} 档行点击打开的抽屉仍为三段（实测 ${rowClick.sections} 段）`);
    }
    for (const [width, height, expected] of [
      [1440, 900, 720],
      [390, 844, 390],
    ]) {
      let drawer;
      await withPage(width, height, async (page) => {
        await goto(page, `/issues?focus=${issue.id}`);
        await page.waitForSelector('.el-drawer .drawer-section', { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(400);
        drawer = await page.evaluate(() => {
          const el = document.querySelector('.el-drawer');
          const titles = [...document.querySelectorAll('.el-drawer .drawer-section__title')].map((node) => ({
            text: node.textContent.trim(),
            fontSize: getComputedStyle(node).fontSize,
          }));
          return { width: el ? Math.round(el.getBoundingClientRect().width) : 0, titles };
        });
      });
      check(Math.abs(drawer.width - expected) <= 1, `${width} 档抽屉宽度 ${expected}px（实测 ${drawer.width}px）`);
      check(drawer.titles.length === 3, `${width} 档抽屉分三段（实测 ${drawer.titles.length} 段）`);
      check(
        ['摘要', '证据', 'AI 诊断'].every((name) => drawer.titles.some((title) => title.text === name)),
        `${width} 档抽屉段标题为「${drawer.titles.map((title) => title.text).join(' / ')}」`,
      );
      check(
        drawer.titles.every((title) => title.fontSize === '16px'),
        `${width} 档抽屉段标题 16px（实测 ${drawer.titles.map((title) => title.fontSize).join('/')}）`,
      );
    }
  }
}

console.log('\n[check-ui-rules] ⑦ 标签口径（严重度/状态标签一律浅底深字）');
/** 标签族 → 令牌；primary 无独立语义底，用主色浅底与柔和边框 */
const TAG_FAMILIES = ['primary', 'success', 'warning', 'danger', 'info'];
for (const path of ['/inspections', '/issues', `/reports/${inspectionId}`]) {
  let tagFacts = null;
  await withPage(1440, 900, async (page) => {
    await goto(page, path);
    tagFacts = await page.evaluate((families) => {
      const probeValue = (token, prop) => {
        const probe = document.createElement('span');
        probe.style[prop] = `var(${token})`;
        document.body.appendChild(probe);
        const value = getComputedStyle(probe)[prop];
        probe.remove();
        return value;
      };
      const tokens = {};
      for (const family of families) {
        tokens[family] = {
          // primary 没有独立 -bg 令牌（实现用主色浅底 + border-soft），不能按 --uiai-<family>-bg 取
          bg: probeValue(family === 'primary' ? '--uiai-primary-subtle' : `--uiai-${family}-bg`, 'backgroundColor'),
          fg: probeValue(`--uiai-${family}`, 'color'),
          border: probeValue(
            family === 'primary' ? '--uiai-border-soft' : `--uiai-${family}-border`,
            'borderTopColor',
          ),
        };
      }
      const tags = [...document.querySelectorAll('.el-tag')].filter((el) => el.getClientRects().length > 0);
      const mismatched = [];
      for (const el of tags) {
        const family = families.find((f) => el.classList.contains(`el-tag--${f}`)) ?? 'info';
        const style = getComputedStyle(el);
        const expect = tokens[family];
        const diff = [];
        if (style.backgroundColor !== expect.bg) diff.push(`底色 ${style.backgroundColor}≠${expect.bg}`);
        if (style.color !== expect.fg) diff.push(`文字 ${style.color}≠${expect.fg}`);
        if (style.borderTopColor !== expect.border) diff.push(`边框 ${style.borderTopColor}≠${expect.border}`);
        if (diff.length > 0) {
          mismatched.push(`「${el.textContent.trim().slice(0, 12)}」${family}：${diff.join('；')}`);
        }
      }
      return { total: tags.length, mismatched };
    }, TAG_FAMILIES);
  });
  const { total, mismatched } = tagFacts ?? { total: 0, mismatched: [] };
  check(
    total > 0 && mismatched.length === 0,
    `${path} 标签底色/文字/边框取语义令牌且无实底反白（${total} 个标签，偏离 ${mismatched.length} 处${
      mismatched.length > 0 ? `：${mismatched.slice(0, 3).join(' | ')}` : ''
    }）`,
  );
}

console.log('\n[check-ui-rules] ⑨ 详情·报告组结构（摘要条 / 8+4 栅格 / 分节标题 / 报告列表列）');
{
  let detail;
  await withPage(1440, 900, async (page) => {
    await goto(page, `/inspections/${inspectionId}`);
    await page.waitForSelector('.summary-strip', { timeout: 8000 }).catch(() => {});
    detail = await page.evaluate(() => {
      const strip = document.querySelector('.summary-strip');
      const cells = [...document.querySelectorAll('.summary-strip .summary-cell')];
      const style = strip ? getComputedStyle(strip) : null;
      return {
        stripFound: Boolean(strip),
        cells: cells.length,
        containerBordered: Boolean(style && style.borderTopWidth !== '0px' && style.borderRadius !== '0px'),
        cardsInside: document.querySelectorAll('.summary-strip .card, .summary-strip .el-card').length,
        tableRows: document.querySelectorAll('.el-table__body .el-table__row').length,
      };
    });
  });
  check(detail.stripFound, '/inspections/:id 存在摘要条（.summary-strip）');
  check(detail.cells === 4, `/inspections/:id 摘要条为 4 格（实测 ${detail.cells}）`);
  check(detail.containerBordered, '/inspections/:id 摘要条为单容器（自身带边框与圆角）');
  check(detail.cardsInside === 0, `/inspections/:id 摘要条内无独立卡片（实测 ${detail.cardsInside} 个）`);
  check(detail.tableRows > 0, `/inspections/:id 页面结果表有数据行（实测 ${detail.tableRows}）`);
}
{
  let reportFacts;
  await withPage(1440, 900, async (page) => {
    await goto(page, `/reports/${inspectionId}`);
    await page.waitForSelector('.report-grid', { timeout: 8000 }).catch(() => {});
    reportFacts = await page.evaluate(() => {
      const main = document.querySelector('.report-main');
      const aside = document.querySelector('.report-aside');
      const titles = [...document.querySelectorAll('.section-head__title')];
      const metas = [...document.querySelectorAll('.section-head__meta')];
      const box = (el) => (el ? el.getBoundingClientRect().width : 0);
      return {
        gridFound: Boolean(document.querySelector('.report-grid')),
        mainWidth: Math.round(box(main)),
        asideWidth: Math.round(box(aside)),
        titleSizes: titles.map((el) => getComputedStyle(el).fontSize),
        titleTexts: titles.map((el) => el.textContent.trim()),
        metaSizes: metas.map((el) => getComputedStyle(el).fontSize),
        metaCount: metas.length,
      };
    });
  });
  const ratio = reportFacts.asideWidth > 0 ? reportFacts.mainWidth / reportFacts.asideWidth : 0;
  check(reportFacts.gridFound, '/reports/:id 存在文档式栅格（.report-grid）');
  check(
    ratio > 1.7 && ratio < 2.3,
    `/reports/:id 正文与右栏约 8:4（实测 ${reportFacts.mainWidth}px : ${reportFacts.asideWidth}px，比值 ${ratio.toFixed(2)}）`,
  );
  check(
    reportFacts.titleSizes.length >= 4 && reportFacts.titleSizes.every((size) => size === '16px'),
    `/reports/:id 分节标题 16px（共 ${reportFacts.titleSizes.length} 个）`,
  );
  check(
    reportFacts.metaCount >= 4 && reportFacts.metaSizes.every((size) => size === '13px'),
    `/reports/:id 分节计数说明 13px（共 ${reportFacts.metaCount} 个）`,
  );
  check(
    ['页面巡检结果', '异常清单', 'AI 诊断', '附录 · 统计'].every((name) => reportFacts.titleTexts.includes(name)),
    `/reports/:id 分节为「${reportFacts.titleTexts.join(' / ')}」`,
  );
}
{
  let listFacts;
  const errors = await withPage(1440, 900, async (page) => {
    await goto(page, '/reports');
    listFacts = await page.evaluate(() => ({
      headers: [...document.querySelectorAll('.el-table__header th .cell')].map((el) => el.textContent.trim()),
      toolbar: Boolean(document.querySelector('.card .table-toolbar')),
    }));
  });
  check(
    ['项目', '状态', '页面通过率', '异常', '高危', '开始时间', '生成时间', '操作'].every((name) =>
      listFacts.headers.includes(name),
    ),
    `/reports 表格列含 ${listFacts.headers.join(' / ')}`,
  );
  check(listFacts.toolbar, '/reports 工具条位于表格卡片首行');
  check(errors.length === 0, `/reports 1440 档零 console error（实测 ${errors.length}）`);
}

console.log('\n[check-ui-rules] ⑧ 控件高度（按钮 / 选择器 / 弹窗内输入）');
for (const [width, height, minSolid, minInput] of [
  [1440, 900, 40, 40],
  [390, 844, 44, 44],
]) {
  let shell;
  let dialogShell = null;
  await withPage(width, height, async (page) => {
    await goto(page, '/inspections');
    shell = await readShell(page);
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

console.log('\n[check-ui-rules] ⑩ 增强配置与证据展示（req#1 T7）');
{
  let editDialog;
  const errors = await withPage(1440, 900, async (page) => {
    await goto(page, '/projects');
    const editButton = page.locator('.el-table__row .el-button--primary').first();
    if (await editButton.count()) {
      await editButton.click();
    } else {
      await page.locator('.page-header .el-button').first().click();
    }
    await page.waitForSelector('.el-dialog .form-section', { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(400);
    editDialog = await page.evaluate(() => {
      const text = document.querySelector('.el-dialog__body')?.textContent ?? '';
      const subtitles = [...document.querySelectorAll('.el-dialog .form-subtitle')].map((el) => el.textContent?.trim() ?? '');
      const sections = [...document.querySelectorAll('.el-dialog .form-section__title')].map((el) => el.textContent?.trim() ?? '');
      const baselineTable = Boolean(document.querySelector('.el-dialog .baseline-table'));
      const submitSwitch = [...document.querySelectorAll('.el-dialog .el-switch')].length;
      return { text, subtitles, sections, baselineTable, submitSwitch };
    });
  });
  check(errors.length === 0, `项目编辑弹窗 1440 档零 console error（实测 ${errors.length}）`);
  check(
    Boolean(editDialog?.sections.includes('巡检增强')),
    `弹窗含「巡检增强」段（实测：${editDialog?.sections.join(' / ') || '无'}）`,
  );
  check(
    ['交互巡检', '接口结构期望', '视觉比对'].every((name) => editDialog?.subtitles.includes(name)),
    `增强段三块标题齐备（实测：${editDialog?.subtitles.join(' / ') || '无'}）`,
  );
  check(editDialog?.submitSwitch >= 2, `存在提交开关与视觉开关（实测 ${editDialog?.submitSwitch} 个 switch）`);
  check(Boolean(editDialog?.baselineTable), `编辑态展示视觉基线表（实测 ${editDialog?.baselineTable ? '有' : '无'}）`);
  check(Boolean(editDialog?.text.includes('用所选巡检截图覆盖')), '基线区提供「用所选巡检截图覆盖」入口');
}
{
  let typeOptions = [];
  const errors = await withPage(1440, 900, async (page) => {
    await goto(page, '/issues');
    await page.waitForSelector('.filter-type', { timeout: 8000 }).catch(() => {});
    await page.locator('.filter-type').first().click().catch(() => {});
    await page.waitForTimeout(500);
    typeOptions = await page.evaluate(() =>
      [...document.querySelectorAll('.el-select-dropdown__item')]
        .map((el) => el.textContent?.trim() ?? '')
        .filter((text) => text.length > 0),
    );
  });
  check(errors.length === 0, `/issues 类型筛选交互零 console error（实测 ${errors.length}）`);
  check(typeOptions.length >= 12, `/issues 异常类型筛选覆盖 12 种类型（实测 ${typeOptions.length} 项）`);
  check(
    ['页面视觉布局变化', '点击无响应', '接口响应结构异常', '表单提交异常'].filter((label) => typeOptions.includes(label)).length === 4,
    `新增四类异常出现在筛选项（实测 ${['页面视觉布局变化', '点击无响应', '接口响应结构异常', '表单提交异常'].filter((label) => typeOptions.includes(label)).length}/4）`,
  );
}
{
  let expand;
  await withPage(1440, 900, async (page) => {
    await goto(page, `/inspections/${inspectionId}`);
    await page.waitForSelector('.el-table__row', { timeout: 8000 }).catch(() => {});
    const expander = page.locator('.el-table__expand-icon').first();
    if (await expander.count()) {
      await expander.click();
      await page.waitForTimeout(500);
    }
    expand = await page.evaluate(() => ({
      expandCount: document.querySelectorAll('.el-table__expand-icon').length,
      logPanel: Boolean(document.querySelector('.log-panel')),
      logText: document.querySelector('.log-panel')?.textContent?.trim().slice(0, 50) ?? '',
      interactionColumn: [...document.querySelectorAll('.el-table__header th .cell')]
        .map((el) => el.textContent?.trim())
        .includes('交互'),
    }));
  });
  check(expand.expandCount > 0, `/inspections/:id 页面结果表有展开列（实测 ${expand.expandCount} 个展开按钮）`);
  check(expand.interactionColumn, '/inspections/:id 存在「交互」列');
  check(expand.logPanel, `/inspections/:id 展开后显示交互日志面板（样本：${expand.logText || '空'}）`);
}

console.log('\n[check-ui-rules] ⑪ 侧栏导航项名与页面标题一致');
{
  let navFacts;
  await withPage(1440, 900, async (page) => {
    await goto(page, '/reports');
    navFacts = await page.evaluate(() => {
      const active = document.querySelector('.sidebar .nav-item.active');
      const h1 = document.querySelector('h1');
      const menuLabels = [...document.querySelectorAll('.sidebar .nav-item')].map((el) => el.textContent?.trim() ?? '');
      return {
        activeLabel: active ? active.textContent?.trim() ?? '' : '',
        h1: h1 ? h1.textContent?.trim() ?? '' : '',
        menuLabels,
      };
    });
  });
  check(
    navFacts.activeLabel === '报告列表',
    `/reports 侧栏项名为「报告列表」（实测「${navFacts.activeLabel}」）`,
  );
  check(
    navFacts.h1 === '报告列表',
    `/reports 页面标题为「报告列表」（实测「${navFacts.h1}」）`,
  );
  check(
    navFacts.activeLabel === navFacts.h1,
    `/reports 导航项与本页 h1 一致（导航「${navFacts.activeLabel}」/ h1「${navFacts.h1}」）`,
  );
  check(
    !navFacts.menuLabels.includes('巡检报告'),
    `侧栏不再出现「巡检报告」项（实测 ${navFacts.menuLabels.join(' / ')}）`,
  );
}

await browser.close();

if (failures.length > 0) {
  console.error(`\n[check-ui-rules] ${failures.length} 项不通过`);
  process.exit(1);
}
console.log('\n[check-ui-rules] 全部通过');
