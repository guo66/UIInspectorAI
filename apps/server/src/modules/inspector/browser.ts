import { chromium, type Browser, type BrowserContext } from 'playwright';
import type { StorageState } from '@uiai/shared';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';

let browser: Browser | null = null;
let launching: Promise<Browser> | null = null;

/**
 * 浏览器单例：整个进程复用一个 Browser，任务内用独立 Context 隔离登录态。
 * 优先使用系统 Edge（免下载 Chromium），失败时回退到 Playwright 自带 Chromium。
 */
export async function getBrowser(): Promise<Browser> {
  if (browser?.isConnected()) return browser;
  if (launching) return launching;

  launching = (async () => {
    const base = {
      headless: config.browser.headless,
      args: ['--disable-dev-shm-usage', '--no-first-run', '--disable-background-networking'],
    };
    try {
      const b = await chromium.launch({ ...base, channel: config.browser.channel });
      logger.info({ channel: config.browser.channel, version: b.version() }, '浏览器已启动（指定通道）');
      return b;
    } catch (err) {
      logger.warn({ err, channel: config.browser.channel }, '指定通道启动失败，回退到内置 Chromium');
      const b = await chromium.launch(base);
      logger.info({ version: b.version() }, '浏览器已启动（内置 Chromium）');
      return b;
    }
  })();

  try {
    browser = await launching;
    return browser;
  } finally {
    launching = null;
  }
}

export async function createContext(storageState?: StorageState): Promise<BrowserContext> {
  const b = await getBrowser();
  // Playwright 要求 Cookie 字段齐全；插件侧未提供的按无过期/非安全默认补齐
  const state = storageState
    ? {
        cookies: storageState.cookies.map((cookie) => ({
          ...cookie,
          expires: cookie.expires ?? -1,
          httpOnly: cookie.httpOnly ?? false,
          secure: cookie.secure ?? false,
          sameSite: cookie.sameSite ?? ('Lax' as const),
        })),
        origins: storageState.origins,
      }
    : undefined;

  return b.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    ignoreHTTPSErrors: true,
    ...(state ? { storageState: state } : {}),
    // 用固定 UA 之外的默认值，避免站点按 UA 分支
  });
}

export async function closeBrowser(): Promise<void> {
  if (browser) {
    await browser.close().catch(() => undefined);
    browser = null;
  }
}
