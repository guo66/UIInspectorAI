import type { BrowserContext, Page } from 'playwright';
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

  const sel = {
    usernameSelector: input.loginConfig?.usernameSelector || DEFAULTS.usernameSelector,
    passwordSelector: input.loginConfig?.passwordSelector || DEFAULTS.passwordSelector,
    submitSelector: input.loginConfig?.submitSelector || DEFAULTS.submitSelector,
  };

  try {
    await page.goto(input.loginUrl, {
      waitUntil: 'domcontentloaded',
      timeout: config.browser.navTimeoutMs,
    });

    await page.waitForSelector(sel.usernameSelector, { timeout: config.browser.navTimeoutMs });
    await page.fill(sel.usernameSelector, input.username);
    await page.fill(sel.passwordSelector, input.password);

    const successSelector = input.loginConfig?.successSelector;
    const successPattern = input.loginConfig?.successUrlPattern;
    const postClicks = input.loginConfig?.postLoginClicks ?? [];

    await Promise.all([
      page.waitForLoadState('networkidle', { timeout: config.browser.navTimeoutMs }).catch(() => undefined),
      page.click(sel.submitSelector),
    ]);

    // 多步登录：选择机构 / 同意协议 / 二次确认等
    for (const [index, selector] of postClicks.entries()) {
      try {
        await page.waitForSelector(selector, { timeout: config.browser.navTimeoutMs, state: 'visible' });
        await page.click(selector);
        await page.waitForTimeout(600);
        logger.debug({ step: index + 1, selector }, '登录后置步骤完成');
      } catch (err) {
        return {
          ok: false,
          reason: `登录后置步骤 ${index + 1} 失败（${selector}）：${(err as Error).message.split('\n')[0]}`,
          elapsedMs: elapsed(),
        };
      }
    }

    if (postClicks.length > 0) {
      await page.waitForLoadState('networkidle', { timeout: config.browser.navTimeoutMs }).catch(() => undefined);
      await page.waitForTimeout(800);
    }

    // 成功判定优先级：显式 selector > 显式 URL 规则 > 离开登录页
    if (successSelector) {
      await page.waitForSelector(successSelector, { timeout: config.browser.navTimeoutMs });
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
    return { ok: false, reason: `登录后仍停留在登录页：${page.url()}`, elapsedMs: elapsed() };
  } catch (err) {
    return { ok: false, reason: `登录过程异常：${(err as Error).message}`, elapsedMs: elapsed() };
  }
}
