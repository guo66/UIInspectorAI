import { collectDomSummary, probeOverlaps } from '@uiai/browser-collector';
import type { AdhocCapture, ConsoleEntry, NetworkEntry } from '@uiai/shared';

type CapturePayload = Omit<AdhocCapture, 'screenshotDataUrl'>;

const INSTALLED_FLAG = '__uiaiContentInstalled';

/** 只安装一次：同一页面重复点击图标时不重复挂监听 */
if (!(globalThis as Record<string, unknown>)[INSTALLED_FLAG]) {
  (globalThis as Record<string, unknown>)[INSTALLED_FLAG] = true;
  install();
}

function install(): void {
  const consoleLog: ConsoleEntry[] = [];
  const networkLog: NetworkEntry[] = [];

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data as
      | { source?: string; kind?: string; entry?: ConsoleEntry | NetworkEntry; consoleLog?: ConsoleEntry[]; networkLog?: NetworkEntry[] }
      | null;
    if (data?.source !== 'uiai-main') return;

    if (data.kind === 'bulk') {
      consoleLog.length = 0;
      networkLog.length = 0;
      consoleLog.push(...(data.consoleLog ?? []));
      networkLog.push(...(data.networkLog ?? []));
      return;
    }
    if (data.kind === 'console' && data.entry) consoleLog.push(data.entry as ConsoleEntry);
    if (data.kind === 'network' && data.entry) networkLog.push(data.entry as NetworkEntry);
  });

  // 主世界脚本可能晚于隔离世界注入，重复打招呼确保拿到已缓冲的日志
  const sayHello = () => window.postMessage({ source: 'uiai-isolated', type: 'hello' }, '*');
  sayHello();
  setTimeout(sayHello, 50);
  setTimeout(sayHello, 300);

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    const type = (message as { type?: string } | undefined)?.type;
    if (type === 'uiai:ping') {
      sendResponse({ ok: true });
      return;
    }
    if (type === 'uiai:storage') {
      try {
        const items = Object.keys(localStorage)
          .slice(0, 500)
          .map((name) => ({ name, value: localStorage.getItem(name) ?? '' }));
        sendResponse({ origin: location.origin, localStorage: items });
      } catch {
        sendResponse({ origin: location.origin, localStorage: [] });
      }
      return;
    }
    if (type !== 'uiai:capture') return;
    try {
      sendResponse(capturePage(consoleLog, networkLog));
    } catch (err) {
      sendResponse({ error: (err as Error).message });
    }
  });

  void chrome.runtime.sendMessage({ type: 'uiai:ready' }).catch(() => undefined);
}

function capturePage(consoleLog: ConsoleEntry[], networkLog: NetworkEntry[]): CapturePayload {
  return {
    url: location.href,
    title: document.title,
    capturedAt: new Date().toISOString(),
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1,
    },
    domSummary: collectDomSummary(),
    overlaps: probeOverlaps(),
    consoleLog: [...consoleLog],
    networkLog: [...networkLog],
    htmlSnapshot: document.documentElement.outerHTML.slice(0, 2_000_000),
  };
}
