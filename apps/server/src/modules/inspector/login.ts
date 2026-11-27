import type { BrowserContext, Locator, Page } from 'playwright';
import type { LoginConfig } from '@uiai/shared';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';

export interface LoginInput {
  loginType: 'form' | 'cookie' | 'none';
  loginUrl: string | null;
  username: string | null;
  password: string | null;
  loginConfig: LoginConfig | null;
}

export interface LoginResult {
  ok: boolean;
  reason?: string;
  elapsedMs: number;
}

const DEFAULTS = {
  usernameSelector: '#username',
  passwordSelector: '#password',
  submitSelector: 'button[type="submit"]',
};

/** 配置缺失或失效时的字段候选：按通用程度排序，逐个尝试首个可见元素 */
const FALLBACKS = {
  username: [
    DEFAULTS.usernameSelector,
    'input[name="username"]',
    'input[name="account"]',
    'input[autocomplete="username"]',
    'input[placeholder*="账号"]',
    'input[placeholder*="用户名"]',
    'input[placeholder*="手机"]',
    'input[type="text"]',
  ],
  password: [DEFAULTS.passwordSelector, 'input[type="password"]'],
  submit: [
    DEFAULTS.submitSelector,
    'button:has-text("登录")',
    'button:has-text("登 录")',
    'button:has-text("立即登录")',
    '.ant-btn-primary',
  ],
};

/** 多步登录停留在机构选择页时的提示（真实系统常见“账号密码 → 选机构 → 确认”） */
const ORG_STEP_PATTERN = /选择登录机构|选择机构|切换机构|机构选择/;
const ORG_STEP_HINT =
  '登录后需要选择登录机构：请在项目「登录配置」中填写「机构名称」（页面显示的机构名，如 小果子tt机构）';

/** 机构选择后的确认按钮：按页面文字优先，兜底常见主按钮 */
const ORG_CONFIRM_SELECTORS = [
  'button:has-text("确 认")',
  'button:has-text("确认")',
  'button:has-text("确 定")',
  'button:has-text("确定")',
  'button:has-text("下一步")',
  '.ant-btn-primary',
];

const FIELD_WAIT_MS = 5000;
const ORG_STEP_WAIT_MS = 8000;

/** Cookie 注入：在打开页面之前调用 */
export async function applyCookies(context: BrowserContext, input: LoginInput): Promise<void> {
  const cookies = input.loginConfig?.cookies;
  if (input.loginType !== 'cookie' || !cookies?.length) return;
  await context.addCookies(
    cookies.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path || '/',
    })),
  );
}

/** 当前 URL 是否仍停留在登录页（按路径比较） */
export function isLoginPageUrl(current: string, loginUrl: string | null): boolean {
  if (!loginUrl) return false;
  try {
    const loginPath = new URL(loginUrl).pathname;
    const currentPath = new URL(current).pathname;
    return currentPath === loginPath;
  } catch {
    return false;
  }
}

/** 页面上是否有可见的登录字段 */
async function loginFormVisible(page: Page, selectors: readonly string[]): Promise<boolean> {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    if (await locator.isVisible().catch(() => false)) return true;
  }
  return false;
}

async function detectIntermediateStep(page: Page): Promise<string | null> {
  const text = await page
    .evaluate(() => (document.body ? document.body.innerText.slice(0, 3000) : ''))
    .catch(() => '');
  return ORG_STEP_PATTERN.test(text) ? ORG_STEP_HINT : null;
}

/** 同一选择器可能命中多个元素，取第一个可见的 */
async function firstVisible(page: Page, selector: string): Promise<Locator | null> {
  const locator = page.locator(selector);
  const total = Math.min(await locator.count().catch(() => 0), 10);
  for (let index = 0; index < total; index += 1) {
    const item = locator.nth(index);
    if (await item.isVisible().catch(() => false)) return item;
  }
  return null;
}

async function waitForField(
  page: Page,
  selectors: readonly string[],
  timeoutMs: number,
): Promise<{ locator: Locator; selector: string } | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    for (const selector of selectors) {
      const locator = await firstVisible(page, selector);
      if (locator) return { locator, selector };
    }
    if (Date.now() >= deadline) return null;
    await page.waitForTimeout(200);
  }
}

function candidates(configured: string | undefined | null, fallbacks: readonly string[]): string[] {
  return [...new Set([configured?.trim(), ...fallbacks].filter((item): item is string => Boolean(item)))];
}

async function waitForOrgStep(
  page: Page,
  loginSelectors: readonly string[],
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await detectIntermediateStep(page)) return true;
    // 已离开登录表单（进入工作台）时不再等待机构页
    if (!(await loginFormVisible(page, loginSelectors))) return false;
    if (Date.now() >= deadline) return false;
    await page.waitForTimeout(300);
  }
}

/** 按页面可见文字选择机构并点击确认；返回 null 表示完成，否则为失败原因 */
async function completeOrgStep(page: Page, orgName: string, timeoutMs: number): Promise<string | null> {
  const orgLocator = page.getByText(orgName, { exact: false }).first();
  try {
    await orgLocator.waitFor({ state: 'visible', timeout: timeoutMs });
    await orgLocator.click();
    await page.waitForTimeout(600);
  } catch {
    return `未找到机构「${orgName}」：请核对「登录配置 → 机构名称」是否与页面显示一致`;
  }

  const confirm = await waitForField(page, ORG_CONFIRM_SELECTORS, Math.min(timeoutMs, FIELD_WAIT_MS));
  if (confirm) {
    await confirm.locator.click();
    await page.waitForTimeout(800);
  }
  logger.debug({ orgName, confirmed: Boolean(confirm) }, '登录机构步骤完成');
  return null;
}

/**
 * 自动登录。失败时返回原因，由调用方决定任务失败（不抛异常）。
 */
export async function login(page: Page, input: LoginInput): Promise<LoginResult> {
  const startedAt = Date.now();
  const elapsed = () => Date.now() - startedAt;

  if (input.loginType === 'none') return { ok: true, elapsedMs: elapsed() };
  if (input.loginType === 'cookie') {
    // Cookie 已通过 context 注入，只需确认目标页可访问
    return { ok: true, elapsedMs: elapsed() };
  }

  if (!input.loginUrl) return { ok: false, reason: '未配置登录地址', elapsedMs: elapsed() };
  if (!input.username || !input.password) {
    return { ok: false, reason: '未配置测试账号或密码', elapsedMs: elapsed() };
  }

  const selectors = {
    username: candidates(input.loginConfig?.usernameSelector, FALLBACKS.username),
    password: candidates(input.loginConfig?.passwordSelector, FALLBACKS.password),
    submit: candidates(input.loginConfig?.submitSelector, FALLBACKS.submit),
  };

  try {
    await page.goto(input.loginUrl, {
      waitUntil: 'domcontentloaded',
      timeout: config.browser.navTimeoutMs,
    });

    const usernameField = await waitForField(page, selectors.username, config.browser.navTimeoutMs);
    if (!usernameField) {
      return {
        ok: false,
        reason: `未找到用户名输入框（已尝试：${selectors.username.join('、')}），请检查登录地址，或在「更多登录设置（工程师）」中填写选择器`,
        elapsedMs: elapsed(),
      };
    }
    const passwordField = await waitForField(page, selectors.password, FIELD_WAIT_MS);
    if (!passwordField) {
      return {
        ok: false,
        reason: `未找到密码输入框（已尝试：${selectors.password.join('、')}），请检查登录地址，或在「更多登录设置（工程师）」中填写选择器`,
        elapsedMs: elapsed(),
      };
    }
    const submitField = await waitForField(page, selectors.submit, FIELD_WAIT_MS);
    if (!submitField) {
      return {
        ok: false,
        reason: `未找到登录按钮（已尝试：${selectors.submit.join('、')}），请检查登录地址，或在「更多登录设置（工程师）」中填写选择器`,
        elapsedMs: elapsed(),
      };
    }

    await usernameField.locator.fill(input.username);
    await passwordField.locator.fill(input.password);
    logger.debug(
      { username: usernameField.selector, password: passwordField.selector, submit: submitField.selector },
      '登录字段已定位',
    );

    const successSelector = input.loginConfig?.successSelector;
    const successPattern = input.loginConfig?.successUrlPattern;
    const postClicks = input.loginConfig?.postLoginClicks ?? [];

    await Promise.all([
      page.waitForLoadState('networkidle', { timeout: config.browser.navTimeoutMs }).catch(() => undefined),
      submitField.locator.click(),
    ]);

    // 登录后需要选择机构：按页面可见机构名点选，再自动点确认
    const orgName = input.loginConfig?.orgName?.trim();
    if (orgName) {
      const hasOrgStep = await waitForOrgStep(page, selectors.username, ORG_STEP_WAIT_MS);
      if (hasOrgStep) {
        const orgError = await completeOrgStep(page, orgName, config.browser.navTimeoutMs);
        if (orgError) return { ok: false, reason: orgError, elapsedMs: elapsed() };
        await page.waitForLoadState('networkidle', { timeout: config.browser.navTimeoutMs }).catch(() => undefined);
        await page.waitForTimeout(500);
      }
    }

    // 多步登录：选择机构 / 同意协议 / 二次确认等
    for (const [index, selector] of postClicks.entries()) {
      try {
        await page.waitForSelector(selector, { timeout: config.browser.navTimeoutMs, state: 'visible' });
        await page.click(selector);
        await page.waitForTimeout(600);
        logger.debug({ step: index + 1, selector }, '登录后置步骤完成');
      } catch (err) {
        const hint = await detectIntermediateStep(page);
        return {
          ok: false,
          reason: `登录后置步骤 ${index + 1} 失败（${selector}）：${(err as Error).message.split('\n')[0]}${hint ? `；${hint}` : ''}`,
          elapsedMs: elapsed(),
        };
      }
    }

    if (postClicks.length > 0) {
      await page.waitForLoadState('networkidle', { timeout: config.browser.navTimeoutMs }).catch(() => undefined);
      await page.waitForTimeout(800);
    }

    // 成功判定优先级：显式 selector > 页面文字 > 显式 URL 规则 > 离开登录页
    if (successSelector) {
      try {
        await page.waitForSelector(successSelector, { timeout: config.browser.navTimeoutMs });
      } catch {
        const hint = await detectIntermediateStep(page);
        return {
          ok: false,
          reason: hint ?? `登录成功判定选择器未命中：${successSelector}（当前 ${page.url()}）`,
          elapsedMs: elapsed(),
        };
      }
      return { ok: true, elapsedMs: elapsed() };
    }
    const successText = input.loginConfig?.successText?.trim();
    if (successText) {
      try {
        await page
          .getByText(successText, { exact: false })
          .first()
          .waitFor({ state: 'visible', timeout: config.browser.navTimeoutMs });
      } catch {
        const hint = await detectIntermediateStep(page);
        return {
          ok: false,
          reason: hint ?? `登录后未出现「${successText}」（当前 ${page.url()}），请核对「登录配置 → 登录成功文字」`,
          elapsedMs: elapsed(),
        };
      }
      return { ok: true, elapsedMs: elapsed() };
    }
    if (successPattern) {
      const deadline = Date.now() + config.browser.navTimeoutMs;
      while (Date.now() < deadline) {
        if (page.url().includes(successPattern)) return { ok: true, elapsedMs: elapsed() };
        await page.waitForTimeout(200);
      }
      return { ok: false, reason: `登录后 URL 未匹配 ${successPattern}（当前 ${page.url()}）`, elapsedMs: elapsed() };
    }

    if (!isLoginPageUrl(page.url(), input.loginUrl)) return { ok: true, elapsedMs: elapsed() };

    const hint = await detectIntermediateStep(page);
    if (hint) return { ok: false, reason: hint, elapsedMs: elapsed() };
    // hash 路由系统的路径恒为 /login：登录表单消失即视为已进入系统
    if (!(await loginFormVisible(page, selectors.username))) return { ok: true, elapsedMs: elapsed() };
    return { ok: false, reason: `登录后仍停留在登录页：${page.url()}`, elapsedMs: elapsed() };
  } catch (err) {
    return { ok: false, reason: `登录过程异常：${(err as Error).message}`, elapsedMs: elapsed() };
  }
}
