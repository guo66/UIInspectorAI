import type { AdhocCapture } from '@uiai/shared';

/** 后台负责采集与开窗，判定与存储全部在本地服务 */
chrome.action.onClicked.addListener((tab) => {
  void captureAndOpen(tab);
});

interface CaptureError {
  error: string;
}

/** 内容脚本就绪通知：首次为某站点巡检时用于等待重载后的注入完成 */
const readyWaiters = new Map<number, () => void>();

chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  const type = (message as { type?: string } | undefined)?.type;
  if (type !== 'uiai:ready') return;
  const tabId = sender.tab?.id;
  if (tabId === undefined) return;
  readyWaiters.get(tabId)?.();
});

async function captureAndOpen(tab: chrome.tabs.Tab): Promise<void> {
  const tabId = tab.id;
  if (tabId === undefined) {
    await openWindow({ error: '拿不到当前标签页' });
    return;
  }

  try {
    if (!tab.url || !/^https?:\/\//i.test(tab.url)) throw new Error('只支持 http/https 页面');

    // 截图必须在重载前完成：首次巡检会 reload 页面，activeTab 授权随导航失效
    const screenshotDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    const fullCapture = await prepareContentScript(tab, tabId);
    const capture = (await chrome.tabs.sendMessage(tabId, { type: 'uiai:capture' })) as
      | AdhocCapture
      | CaptureError;
    if ('error' in capture) throw new Error(capture.error);

    await chrome.storage.session.set({
      lastCapture: { ...capture, screenshotDataUrl, consoleComplete: fullCapture, tabId },
    });
  } catch (err) {
    await openWindow({ error: (err as Error).message || '采集失败' });
    return;
  }

  await openWindow();
}

/**
 * 首次在某站点巡检：申请该站点权限并注册 document_start 内容脚本，重载页面后采集，
 * 这样 Console 与首屏请求能被完整捕获。已注册且页面已加载时直接使用当前状态。
 * 权限被拒绝时退回一次性注入，Console 只能从注入时刻开始。
 */
async function prepareContentScript(tab: chrome.tabs.Tab, tabId: number): Promise<boolean> {
  const origin = new URL(tab.url ?? '').origin;
  let granted = false;
  try {
    granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
  } catch {
    // 非用户手势等场景直接退回一次性注入，不阻断本次巡检
    granted = false;
  }

  if (!granted) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['collector-main.js'], world: 'MAIN' });
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    return false;
  }

  const scriptId = `uiai-${hashOrigin(origin)}`;
  const mainScriptId = `${scriptId}-main`;
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [scriptId, mainScriptId] });
  if (existing.length < 2) {
    if (existing.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: existing.map((script) => script.id) });
    }
    const matches = [`${origin}/*`];
    await chrome.scripting.registerContentScripts([
      {
        id: mainScriptId,
        matches,
        js: ['collector-main.js'],
        runAt: 'document_start',
        world: 'MAIN',
        persistAcrossSessions: true,
      },
      {
        id: scriptId,
        matches,
        js: ['content.js'],
        runAt: 'document_start',
        persistAcrossSessions: true,
      },
    ]);
  }

  const alive = await sendWithTimeout(tabId, { type: 'uiai:ping' }, 800);
  if (alive) return true;

  const ready = waitForReady(tabId, 15000);
  const complete = waitForComplete(tabId, 20000);
  // 任一先失败时，另一个仍会等到超时；挂空 catch 避免未处理拒绝
  ready.catch(() => undefined);
  complete.catch(() => undefined);
  await chrome.tabs.reload(tabId);
  await ready;
  await complete;
  await delay(400);
  return true;
}

function hashOrigin(origin: string): string {
  let hash = 0;
  for (const char of origin) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(hash).toString(36);
}

async function sendWithTimeout(tabId: number, message: unknown, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      chrome.tabs.sendMessage(tabId, message),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function waitForReady(tabId: number, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      readyWaiters.delete(tabId);
      reject(new Error('页面重载后内容脚本未就绪'));
    }, timeoutMs);
    readyWaiters.set(tabId, () => {
      clearTimeout(timer);
      readyWaiters.delete(tabId);
      resolve();
    });
  });
}

function waitForComplete(tabId: number, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const listener = (updatedId: number, info: chrome.tabs.TabChangeInfo) => {
      if (updatedId !== tabId || info.status !== 'complete') return;
      chrome.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('页面重载超时'));
    }, timeoutMs);
    chrome.tabs.onUpdated.addListener(listener);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function openWindow(payload?: CaptureError): Promise<void> {
  if (payload) await chrome.storage.session.set({ lastCapture: payload });
  await chrome.windows.create({
    url: chrome.runtime.getURL('window.html'),
    type: 'popup',
    width: 580,
    height: 800,
  });
}
