// UI 截图采集：按页面/宽度/状态采集管理平台界面证据
// 用法示例见 scripts/TEST_INDEX.md；所有地址与输出目录必须显式注入，缺参即报错退出。
//
//   node scripts/capture-ui.mjs \
//     --base-url http://127.0.0.1:18000 \
//     --out reports/tests/req-2-ui-redesign/baseline \
//     --pages overview,projects,inspections,issues,report-list \
//     --widths 1440,768,390 \
//     --phase before \
//     --inspection-id <巡检ID>
//
// 退出码：0 全部截图完成且无 console error；1 参数缺失、页面异常或出现 console error。
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';

const PAGE_ROUTES = {
  overview: () => '/',
  projects: () => '/projects',
  inspections: () => '/inspections',
  'inspection-detail': (id) => `/inspections/${id}`,
  issues: () => '/issues',
  report: (id) => `/reports/${id}`,
  'report-list': () => '/reports',
};

const NEEDS_INSPECTION_ID = new Set(['inspection-detail', 'report']);
const SCENARIOS = new Set(['default', 'empty', 'loading', 'error', 'drawer', 'filtered-empty', 'records-empty', 'issue-drawer']);

const VIEWPORT_HEIGHT = { 390: 844, 768: 1024, 1440: 900 };

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) throw new Error(`无法识别的参数：${token}`);
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      out[key] = 'true';
    } else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

function fail(message) {
  console.error(`[capture-ui] ${message}`);
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2));
const baseUrl = args['base-url'] ?? process.env.UI_BASE;
if (!baseUrl) fail('缺少前端地址：请传 --base-url 或设置 UI_BASE 环境变量');
if (!/^https?:\/\//.test(baseUrl)) fail(`前端地址必须以 http(s):// 开头，当前为 ${baseUrl}`);

const outDir = args.out;
if (!outDir) fail('缺少输出目录：请传 --out');

const pages = (args.pages ?? '').split(',').map((s) => s.trim()).filter(Boolean);
if (pages.length === 0) fail('缺少页面列表：请传 --pages（overview,projects,inspections,inspection-detail,issues,report,report-list）');
const unknownPages = pages.filter((p) => !PAGE_ROUTES[p]);
if (unknownPages.length > 0) fail(`页面名不合法：${unknownPages.join(', ')}；可选值：${Object.keys(PAGE_ROUTES).join(', ')}`);

const widths = (args.widths ?? '').split(',').map((s) => Number(s.trim())).filter(Boolean);
if (widths.length === 0) fail('缺少宽度列表：请传 --widths（例如 1440,768,390）');
const badWidths = widths.filter((w) => !Number.isInteger(w) || w < 320 || w > 3840);
if (badWidths.length > 0) fail(`宽度不合法：${badWidths.join(', ')}`);

const phase = args.phase ?? 'after';
if (!['before', 'after'].includes(phase)) fail(`--phase 只接受 before 或 after，当前为 ${phase}`);

const scenario = args.scenario ?? 'default';
if (!SCENARIOS.has(scenario)) fail(`--scenario 只接受 ${[...SCENARIOS].join(', ')}，当前为 ${scenario}`);

const inspectionId = args['inspection-id'] ?? process.env.UI_INSPECTION_ID;
if (pages.some((p) => NEEDS_INSPECTION_ID.has(p)) && !inspectionId) {
  fail('页面列表包含详情页/报告页时必须提供 --inspection-id 或设置 UI_INSPECTION_ID');
}

const browserChannel = args.browser ?? process.env.BROWSER_CHANNEL ?? 'msedge';
const settleMs = Number(args['settle-ms'] ?? 500);
const timeoutMs = Number(args.timeout ?? 30000);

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

const okBody = (data) => JSON.stringify({ ok: true, data });
const EMPTY_LIST = [];
const SAMPLE_PROJECT = {
  id: 'p-capture-1',
  name: '演示项目',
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

// 接口路径锚定正则：不可用通配前缀匹配（形如 双星斜杠 api 斜杠 名称 加星号），
// 否则 Vite 的 /src/api/x.ts 模块请求会被一并拦成 JSON，页面直接白屏（设计 §15）
const API = {
  stats: /\/api\/stats\/overview(\?|$)/,
  projects: /\/api\/projects(\?|$)/,
  inspections: /\/api\/inspections(\?|$)/,
  // 详情与报告是 /api/inspections/<id> 与 /api/inspections/<id>/report 两条独立端点，
  // 均须锚定 id 后缀（`(\?|$)`），不能写成 /api/inspections* 宽匹配，否则会误伤 /src/api/*.ts（设计 §15）
  inspectionDetail: /\/api\/inspections\/[0-9a-f][0-9a-f-]{7,}(\?|$)/,
  inspectionReport: /\/api\/inspections\/[0-9a-f][0-9a-f-]{7,}\/report(\?|$)/,
  issues: /\/api\/issues(\?|$)/,
  health: /\/api\/health(\?|$)/,
};

/** 详情页三态用样例：巡检成功但页面结果为空（空态）/ 正常（加载回填） */
const SAMPLE_INSPECTION = {
  id: '11111111-1111-4111-8111-111111111111',
  projectId: 'p-capture-1',
  projectName: '演示项目',
  status: 'success',
  startedAt: '2026-01-01T00:00:00.000Z',
  finishedAt: '2026-01-01T00:00:12.000Z',
  totalPages: 1,
  passedPages: 1,
  failedPages: 0,
  issueCount: 0,
  highCount: 0,
  error: null,
  aiEnabled: false,
};
const SAMPLE_PAGE = {
  id: '22222222-2222-4222-8222-222222222222',
  inspectionId: SAMPLE_INSPECTION.id,
  url: 'http://127.0.0.1:1/',
  routeName: '首页',
  status: 'success',
  httpStatus: 200,
  loadMs: 120,
  screenshotUrl: null,
  hasSnapshot: false,
  issueCount: 0,
  error: null,
  visualDiff: null,
  interactionLog: [],
};
const detailEmptyBody = okBody({ inspection: SAMPLE_INSPECTION, pages: [] });
const detailFullBody = okBody({ inspection: SAMPLE_INSPECTION, pages: [SAMPLE_PAGE] });
const reportEmptyBody = okBody({
  inspection: SAMPLE_INSPECTION,
  pages: [SAMPLE_PAGE],
  issues: [],
  summary: {
    totalIssues: 0,
    bySeverity: [],
    byType: [],
    byPage: [],
    diagnosedCount: 0,
    aiFailedCount: 0,
  },
  generatedAt: '2026-01-01T00:00:12.000Z',
});
/** 列表页数据端点：三态场景统一接管，保证三页空态/骨架/错误态可复现 */
const LIST_ENDPOINTS = [API.projects, API.inspections, API.issues];
/** 记录被拦截的 URL，运行后可核对“只拦 API、不拦 /src/api 模块” */
const intercepted = [];
const recordIntercept = (pattern, route) => {
  intercepted.push(`${String(pattern)} -> ${route.request().url()}`);
};
const errBody = (code, message) => JSON.stringify({ ok: false, error: { code, message } });

async function applyScenario(context, current) {
  if (current === 'default' || current === 'drawer') return;
  // records-empty：项目存在但没有巡检记录，用于区分「尚未选择项目」与「还没有巡检记录」
  if (current === 'records-empty') {
    await context.route(API.projects, (route) => {
      recordIntercept(API.projects, route);
      return route.fulfill({ status: 200, contentType: 'application/json', body: okBody([SAMPLE_PROJECT]) });
    });
    await context.route(API.inspections, (route) => {
      recordIntercept(API.inspections, route);
      return route.fulfill({ status: 200, contentType: 'application/json', body: okBody(EMPTY_LIST) });
    });
    return;
  }
  if (current === 'empty' || current === 'filtered-empty') {
    await context.route(API.inspectionReport, (route) => {
      recordIntercept(API.inspectionReport, route);
      return route.fulfill({ status: 200, contentType: 'application/json', body: reportEmptyBody });
    });
    await context.route(API.inspectionDetail, (route) => {
      recordIntercept(API.inspectionDetail, route);
      return route.fulfill({ status: 200, contentType: 'application/json', body: detailEmptyBody });
    });
    await context.route(API.stats, (route) => {
      recordIntercept(API.stats, route);
      return route.fulfill({ status: 200, contentType: 'application/json', body: okBody(EMPTY_OVERVIEW) });
    });
    for (const endpoint of LIST_ENDPOINTS) {
      await context.route(endpoint, (route) => {
        recordIntercept(endpoint, route);
        return route.fulfill({ status: 200, contentType: 'application/json', body: okBody(EMPTY_LIST) });
      });
    }
    return;
  }
  if (current === 'loading') {
    // 延迟统计、列表与详情/报告接口，保留页头与骨架屏，避免网络空闲提前结束
    await context.route(API.inspectionReport, async (route) => {
      recordIntercept(API.inspectionReport, route);
      await new Promise((resolve) => setTimeout(resolve, 12000));
      await route.fulfill({ status: 200, contentType: 'application/json', body: reportEmptyBody });
    });
    await context.route(API.inspectionDetail, async (route) => {
      recordIntercept(API.inspectionDetail, route);
      await new Promise((resolve) => setTimeout(resolve, 12000));
      await route.fulfill({ status: 200, contentType: 'application/json', body: detailFullBody });
    });
    await context.route(API.stats, async (route) => {
      recordIntercept(API.stats, route);
      await new Promise((resolve) => setTimeout(resolve, 12000));
      await route.fulfill({ status: 200, contentType: 'application/json', body: okBody(EMPTY_OVERVIEW) });
    });
    for (const endpoint of LIST_ENDPOINTS) {
      await context.route(endpoint, async (route) => {
        recordIntercept(endpoint, route);
        await new Promise((resolve) => setTimeout(resolve, 12000));
        await route.fulfill({ status: 200, contentType: 'application/json', body: okBody(EMPTY_LIST) });
      });
    }
    return;
  }
  if (current === 'error') {
    await context.route(API.inspectionReport, (route) => {
      recordIntercept(API.inspectionReport, route);
      return route.fulfill({ status: 500, contentType: 'application/json', body: errBody('INTERNAL_ERROR', '报告接口暂时不可用') });
    });
    await context.route(API.inspectionDetail, (route) => {
      recordIntercept(API.inspectionDetail, route);
      return route.fulfill({ status: 500, contentType: 'application/json', body: errBody('INTERNAL_ERROR', '巡检详情接口暂时不可用') });
    });
    await context.route(API.stats, (route) => {
      recordIntercept(API.stats, route);
      return route.fulfill({ status: 500, contentType: 'application/json', body: errBody('INTERNAL_ERROR', '统计接口暂时不可用') });
    });
    for (const endpoint of LIST_ENDPOINTS) {
      await context.route(endpoint, (route) => {
        recordIntercept(endpoint, route);
        return route.fulfill({ status: 500, contentType: 'application/json', body: errBody('INTERNAL_ERROR', '列表接口暂时不可用') });
      });
    }
    await context.route(API.health, (route) => {
      recordIntercept(API.health, route);
      return route.fulfill({ status: 500, contentType: 'application/json', body: errBody('INTERNAL_ERROR', '健康检查失败') });
    });
  }
}

async function measure(page, width) {
  return page.evaluate((viewportWidth) => {
    const de = document.documentElement;
    const h1s = [...document.querySelectorAll('h1')];
    const titleEl = h1s[0] ?? document.querySelector('.page-title');
    const style = h1s[0] ? getComputedStyle(h1s[0]) : null;
    const breadcrumb = document.querySelector('.breadcrumb, [aria-label="面包屑"]');
    const visible = (el) => el.getClientRects().length > 0;
    const sidebar = document.querySelector('[data-testid="sidebar"], .sidebar');
    const topbar = document.querySelector('[data-testid="topbar"], .topbar');
    const menuButton = document.querySelector('[data-testid="menu-button"]');
    const drawer = document.querySelector('[data-testid="drawer"]');
    const body = document.body;
    return {
      viewportWidth,
      pageTitleText: titleEl?.textContent?.trim() ?? '',
      breadcrumbText: breadcrumb ? breadcrumb.textContent.replace(/\s+/g, ' ').trim() : '',
      // 迷你趋势柱与卡内装饰图标：验收要求数量为 0
      kpiDecoCount: document.querySelectorAll('.kpi-spark, .spark-bar, .kpi-icon').length,
      buttonHeights: [...document.querySelectorAll('.el-button')]
        .filter((el) => visible(el) && !el.classList.contains('is-link') && !el.classList.contains('is-text'))
        .map((el) => Math.round(el.getBoundingClientRect().height)),
      inputHeights: [...document.querySelectorAll('.el-input__wrapper, .el-select__wrapper')]
        .filter((el) => visible(el))
        .map((el) => Math.round(el.getBoundingClientRect().height)),
      docScrollWidth: de.scrollWidth,
      docClientWidth: de.clientWidth,
      pageHorizontalOverflow: de.scrollWidth > de.clientWidth + 1,
      bodyScrollWidth: body.scrollWidth,
      h1Count: h1s.length,
      h1Text: h1s[0]?.textContent?.trim() ?? '',
      h1FontSize: style?.fontSize ?? '',
      h1FontWeight: style?.fontWeight ?? '',
      sidebarWidth: sidebar ? Math.round(sidebar.getBoundingClientRect().width) : null,
      sidebarVisible: sidebar ? sidebar.getBoundingClientRect().right > 0 : false,
      topbarHeight: topbar ? Math.round(topbar.getBoundingClientRect().height) : null,
      menuButtonSize: menuButton
        ? [Math.round(menuButton.getBoundingClientRect().width), Math.round(menuButton.getBoundingClientRect().height)]
        : null,
      drawerOpen: drawer ? drawer.getBoundingClientRect().width > 0 : null,
      emptyStateText: document.querySelector('[data-testid="empty-state"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      rowCount: document.querySelectorAll('.el-table__body .el-table__row').length,
      toolbarCount: document.querySelectorAll('.card .table-toolbar').length,
      severityDotCount: document.querySelectorAll('.el-table__body .severity__dot').length,
      headerCellCount: document.querySelectorAll('.el-table__header th').length,
      drawerWidth: (() => {
        const el = document.querySelector('.el-drawer');
        return el && el.getBoundingClientRect().width > 0 ? Math.round(el.getBoundingClientRect().width) : null;
      })(),
      drawerSectionTitles: [...document.querySelectorAll('.el-drawer .drawer-section__title')].map((el) =>
        el.textContent.trim(),
      ),
    };
  }, width);
}

async function waitForStable(page, current) {
  if (current === 'loading') {
    // 骨架屏出现即视为加载态就绪
    await page
      .waitForSelector('[data-testid="skeleton"], .skeleton, .el-skeleton', { timeout: 8000 })
      .catch(() => {});
    return;
  }
  await page.waitForLoadState('networkidle').catch(() => {});
  if (current === 'empty' || current === 'filtered-empty') {
    await page.waitForSelector('[data-testid="empty-state"], .el-empty', { timeout: 8000 }).catch(() => {});
  }
  if (current === 'issue-drawer') {
    await page.waitForSelector('.el-drawer', { timeout: 8000 }).catch(() => {});
  }
  if (current === 'error') {
    await page.waitForSelector('[data-testid="error-state"], .el-alert', { timeout: 8000 }).catch(() => {});
  }
  // 图表渲染：canvas 出现后再留出绘制时间
  await page
    .waitForFunction(() => {
      const canvas = document.querySelector('.chart canvas, canvas[data-zr-dom-id]');
      return !canvas || canvas.width > 0;
    }, { timeout: 8000 })
    .catch(() => {});
}

async function applyFilteredEmpty(page) {
  const select = page.locator('.filter-severity').first();
  await select.waitFor({ state: 'visible', timeout: 6000 });
  await select.click();
  const option = page.locator('.el-select-dropdown__item', { hasText: '高危' }).first();
  await option.waitFor({ state: 'visible', timeout: 4000 });
  await option.click();
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 6000 });
  return true;
}

async function openIssueDrawer(page) {
  const trigger = page.locator('.issues-table .el-table__row .el-button').first();
  await trigger.waitFor({ state: 'visible', timeout: 6000 });
  await trigger.click();
  await page.waitForSelector('.el-drawer', { timeout: 6000 });
  await page.waitForTimeout(400);
  return true;
}

async function openDrawer(page) {
  const button = page.locator('[data-testid="menu-button"]');
  await button.waitFor({ state: 'visible', timeout: 5000 });
  await button.focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="drawer"]', { timeout: 4000 });
  await page.waitForTimeout(300);
  return true;
}

async function closeDrawerWithEsc(page) {
  await page.keyboard.press('Escape');
  // 抽屉离场动画与 destroy-on-close 延迟，轮询最多 2s 判断是否已关闭
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const open = await page.evaluate(() => {
      const drawer = document.querySelector('[data-testid="drawer"]');
      if (!drawer) return false;
      const style = getComputedStyle(drawer);
      return drawer.getBoundingClientRect().width > 0 && style.visibility !== 'hidden';
    });
    if (!open) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

async function main() {
  await fs.mkdir(outDir, { recursive: true });
  const browser = await chromium.launch({ channel: browserChannel });
  const results = [];
  let consoleErrors = 0;

  for (const current of [scenario]) {
    for (const width of widths) {
      const context = await browser.newContext({
        viewport: { width, height: VIEWPORT_HEIGHT[width] ?? 900 },
        deviceScaleFactor: 1,
      });
      await applyScenario(context, current);

      for (const pageKey of pages) {
        const page = await context.newPage();
        const errors = [];
        page.on('console', (msg) => {
          if (msg.type() === 'error') errors.push(msg.text());
        });
        page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

        const url = `${baseUrl.replace(/\/$/, '')}${PAGE_ROUTES[pageKey](inspectionId)}`;
        let failure = '';
        try {
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
          await waitForStable(page, current);

          let drawerOpened = null;
          let drawerEscClosed = null;
          let filteredEmptyApplied = null;
          let issueDrawerOpened = null;
          if (current === 'drawer') {
            drawerOpened = await openDrawer(page).catch(() => false);
          }
          if (current === 'filtered-empty') {
            filteredEmptyApplied = await applyFilteredEmpty(page).catch(() => false);
          }
          if (current === 'issue-drawer') {
            issueDrawerOpened = await openIssueDrawer(page).catch(() => false);
          }
          await page.waitForTimeout(settleMs);

          const file = path.join(outDir, `${pageKey}-${current}-${width}-${phase}.png`);
          await page.screenshot({ path: file, fullPage: true });
          const metrics = await measure(page, width);

          if (current === 'drawer') {
            drawerEscClosed = await closeDrawerWithEsc(page);
            const after = path.join(outDir, `${pageKey}-drawer-closed-${width}-${phase}.png`);
            await page.screenshot({ path: after, fullPage: false });
          }

          consoleErrors += errors.length;
          results.push({
            page: pageKey,
            state: current,
            width,
            file,
            metrics,
            drawerOpened,
            drawerEscClosed,
            filteredEmptyApplied,
            issueDrawerOpened,
            consoleErrors: errors,
          });
        } catch (err) {
          failure = err instanceof Error ? err.message : String(err);
          results.push({ page: pageKey, state: current, width, url, failure, consoleErrors: errors });
        } finally {
          await page.close();
        }
      }
      await context.close();
    }
  }

  await browser.close();

  const failed = results.filter((r) => r.failure);
  console.log(JSON.stringify({ outDir: path.resolve(outDir), baseUrl, phase, scenario, results }, null, 2));
  if (failed.length > 0) {
    fail(`${failed.length} 个页面截图失败：${failed.map((r) => `${r.page}@${r.width}`).join(', ')}`);
  }
  // error 场景按设计注入 500 响应，浏览器记录的请求失败属于预期，不据此判失败
  if (consoleErrors > 0 && scenario !== 'error') {
    fail(`采集期间出现 ${consoleErrors} 条 console error，详见上方输出`);
  }
  if (consoleErrors > 0 && scenario === 'error') {
    console.log(`[capture-ui] error 场景记录到 ${consoleErrors} 条请求失败日志，属预期注入`);
  }
  if (intercepted.length > 0) {
    const unique = [...new Set(intercepted)];
    console.log(`[capture-ui] 拦截记录（${unique.length} 条，应全部为 /api/ 接口，不含 /src/api/ 模块）：`);
    for (const item of unique.slice(0, 20)) console.log(`  - ${item}`);
  }
  console.log(`[capture-ui] 完成：${results.length} 张截图写入 ${path.resolve(outDir)}`);
}

await main();
