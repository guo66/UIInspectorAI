import type { PlanPage, ProjectDto, RouteConfig, StorageState } from '@uiai/shared';
import { canonicalizePath } from '@uiai/shared';
import { config } from '../../config.js';
import { badRequest } from '../../lib/errors.js';
import { assertUrlAllowed, resolveRouteUrl } from '../../lib/security.js';
import { getProjectCredential } from '../../repositories/projects.js';
import { buildPlanPages } from '../../repositories/plans.js';
import { createContext } from '../inspector/browser.js';
import { applyCookies, login, type LoginInput } from '../inspector/login.js';
import { DOM_PATH_FN } from './domPath.js';

export interface DiscoveryResult {
  pages: PlanPage[];
  scanned: number;
  /** 实际点击的菜单项数量 */
  menuClicks: number;
}

/** 链接/菜单文本出现这些词时跳过，避免把退出/删除/审批类入口带进方案 */
export const DANGEROUS_LINK =
  /(logout|sign-?out|退出|注销|删除|delete|remove|新增|创建|编辑|保存|提交|清空|作废|发布|下线|clear|reset|publish|archive|导出|导入|支付|付款|审批|通过|驳回|download|下载|\.pdf($|\?)|\.zip($|\?))/i;

const MAX_MENU_CLICKS = 15;

interface RawLink {
  href: string;
  text: string;
  label: string;
}

interface MenuCandidate {
  selector: string;
  text: string;
  key: string;
}

const ANCHOR_SCRIPT = `(() => {
  return Array.prototype.slice.call(document.querySelectorAll('a[href]')).map(function (el) {
    return {
      href: el.href || '',
      text: (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 60),
      label: el.getAttribute('aria-label') || el.getAttribute('title') || ''
    };
  });
})()`;

const MENU_SCRIPT = `(() => {
  ${DOM_PATH_FN}

  var nodes = document.querySelectorAll(
    '[role="menuitem"],[role="treeitem"],[class*="menu-item"],[class*="menu__item"],[class*="submenu-title"],[class*="sub-menu__title"],[class*="ant-menu-submenu-title"],[class*="el-sub-menu__title"]'
  );

  var out = [];
  for (var i = 0; i < nodes.length && out.length < 40; i += 1) {
    var el = nodes[i];
    if (el.tagName === 'A') continue;
    if (el.getAttribute('aria-disabled') === 'true') continue;
    var cls = ((el.className || '') + '').toLowerCase();
    if (/disabled|is-disabled/.test(cls)) continue;
    if (!el.closest('[role="menu"],[role="menubar"],[class*="el-menu"],[class*="ant-menu"],[class*="menu"]')) continue;
    var rect = el.getBoundingClientRect();
    var style = getComputedStyle(el);
    if (rect.width <= 0 || rect.height <= 0 || style.visibility === 'hidden' || style.display === 'none') continue;
    var text = ((el.innerText || '') + '').trim().replace(/\\s+/g, ' ').slice(0, 60);
    if (!text) continue;
    out.push({
      selector: pathOf(el),
      text: text,
      key: el.tagName.toLowerCase() + '|' + text + '|' + cls.slice(0, 40)
    });
  }
  return out;
})()`;

async function readAnchors(page: import('playwright').Page): Promise<RawLink[]> {
  return (await page.evaluate(ANCHOR_SCRIPT)) as RawLink[];
}

async function readMenuCandidates(page: import('playwright').Page): Promise<MenuCandidate[]> {
  return (await page.evaluate(MENU_SCRIPT)) as MenuCandidate[];
}

/** 页面上有可见密码框即视为登录页：用于识别「访问地址填成登录地址」时退回的入口 */
async function isLoginScreen(page: import('playwright').Page): Promise<boolean> {
  return page.locator('input[type="password"]').first().isVisible().catch(() => false);
}

/** 登录并返回可复用的页面；storageState 存在时跳过表单登录 */
export async function openProjectPage(
  project: ProjectDto,
  storageState?: StorageState,
): Promise<{ context: Awaited<ReturnType<typeof createContext>>; page: import('playwright').Page }> {
  const context = await createContext(storageState);
  const page = await context.newPage();
  page.setDefaultTimeout(config.browser.navTimeoutMs);

  if (storageState) return { context, page };

  const credential = getProjectCredential(project.id);
  const loginInput: LoginInput = {
    loginType: project.loginType,
    loginUrl: project.loginUrl,
    username: credential.username,
    password: credential.password,
    loginConfig: (credential.loginConfig as LoginInput['loginConfig']) ?? null,
  };
  await applyCookies(context, loginInput);
  const loginResult = await login(page, loginInput);
  if (!loginResult.ok) {
    await context.close().catch(() => undefined);
    throw badRequest(`页面发现登录失败：${loginResult.reason ?? '未知原因'}`);
  }
  return { context, page };
}

/**
 * 页面发现：登录后打开首页，收集同源链接；再在菜单容器内做有界点击（≤20 次，
 * 跳过危险文案），展开 SPA 子菜单后继续收集链接。只读，不提交表单。
 */
export async function discoverProjectPages(input: {
  project: ProjectDto;
  storageState?: StorageState;
}): Promise<DiscoveryResult> {
  const { project, storageState } = input;
  assertUrlAllowed(project.baseUrl, '项目访问地址');
  // 登录后首页可能仍是登录页（真实系统工作台在 /login#/... 下），优先用首个已配置页面作为发现入口
  const seedUrl =
    project.routes.length > 0 ? resolveRouteUrl(project.baseUrl, project.routes[0].path) : project.baseUrl;
  assertUrlAllowed(seedUrl, '发现入口');

  const { context, page } = await openProjectPage(project, storageState);
  const sessionUrl = page.url();
  try {
    const gotoSeed = async (url: string): Promise<void> => {
      await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: config.browser.navTimeoutMs,
      });
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(config.browser.settleMs);
    };
    await gotoSeed(seedUrl);
    // 访问地址被填成登录地址时首页会退回登录页，改用登录后的落地页作为发现入口
    const seedIsLogin = await isLoginScreen(page);
    const entryUrl = seedIsLogin ? sessionUrl : seedUrl;
    if (seedIsLogin) await gotoSeed(entryUrl);

    const origin = new URL(project.baseUrl).origin;
    // 首个配置页其实是登录页时不纳入巡检页面
    const candidates: RouteConfig[] = seedIsLogin ? project.routes.slice(1) : [...project.routes];
    const seen = new Set(candidates.map((route) => canonicalizePath(route.path)));
    let scanned = 0;
    let menuClicks = 0;

    const addRoute = (route: RouteConfig): void => {
      const canonical = canonicalizePath(route.path);
      if (seen.has(canonical)) return;
      seen.add(canonical);
      candidates.push(route);
    };

    const addUrl = (raw: string, name: string): void => {
      let url: URL;
      try {
        url = new URL(raw, project.baseUrl);
      } catch {
        return;
      }
      if (url.origin !== origin || !url.pathname.startsWith('/')) return;
      if (DANGEROUS_LINK.test(`${url.pathname}${url.hash} ${name}`)) return;
      addRoute({
        name: (name || url.pathname).slice(0, 60),
        path: `${url.pathname}${url.search}${url.hash}`.slice(0, 500),
      });
    };

    const addLinks = (links: RawLink[]): void => {
      scanned += links.length;
      for (const link of links) {
        if (candidates.length >= 100) return;
        if (!link.href || link.href.startsWith('javascript:') || link.href.startsWith('mailto:') || link.href.startsWith('tel:')) {
          continue;
        }
        addUrl(link.href, link.text || link.label);
      }
    };

    addLinks(await readAnchors(page));

    const clicked = new Set<string>();
    for (let round = 0; round < MAX_MENU_CLICKS; round += 1) {
      const menus = await readMenuCandidates(page);
      const next = menus.find(
        (menu) => !clicked.has(menu.key) && !DANGEROUS_LINK.test(menu.text),
      );
      if (!next) break;
      clicked.add(next.key);

      const before = page.url();
      try {
        await page.click(next.selector, { timeout: 800 });
      } catch {
        continue;
      }
      await page.waitForTimeout(300);
      await page.waitForLoadState('networkidle', { timeout: 1500 }).catch(() => undefined);
      addLinks(await readAnchors(page));
      menuClicks += 1;

      if (page.url() !== before) {
        addUrl(page.url(), next.text);
        await gotoSeed(entryUrl);
      }
    }

    const current = new URL(page.url());
    addRoute({
      name: (await page.title()).trim().slice(0, 60) || current.pathname,
      path: `${current.pathname}${current.search}${current.hash}`.slice(0, 500),
    });

    return { pages: buildPlanPages(candidates), scanned, menuClicks };
  } finally {
    await context.close().catch(() => undefined);
  }
}
