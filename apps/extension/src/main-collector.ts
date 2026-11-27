import type { ConsoleEntry, NetworkEntry } from '@uiai/shared';

interface Bridge {
  pushConsole: (entry: ConsoleEntry) => void;
  pushNetwork: (entry: NetworkEntry) => void;
}

/**
 * 页面主世界采集：Console 与 fetch/XHR 只能在这里挂钩子，隔离世界看不到页面调用。
 * 全部逻辑包在 IIFE 内，避免向页面全局暴露函数名；结果经 window.postMessage 交给隔离世界。
 */
(() => {
  const flag = '__uiaiMainInstalled';
  const global = window as unknown as Record<string, unknown>;
  if (global[flag]) return;
  global[flag] = true;

  const consoleLog: ConsoleEntry[] = [];
  const networkLog: NetworkEntry[] = [];
  const MAX_ENTRIES = 200;

  const post = (payload: Record<string, unknown>) => {
    try {
      window.postMessage({ source: 'uiai-main', ...payload }, '*');
    } catch {
      /* 页面环境异常时不影响原逻辑 */
    }
  };

  const bridge: Bridge = {
    pushConsole(entry) {
      if (consoleLog.length >= MAX_ENTRIES) return;
      consoleLog.push(entry);
      post({ kind: 'console', entry });
    },
    pushNetwork(entry) {
      if (networkLog.length >= MAX_ENTRIES) return;
      networkLog.push(entry);
      post({ kind: 'network', entry });
    },
  };

  const installConsoleHooks = () => {
    const originalError = console.error.bind(console);
    const originalWarn = console.warn.bind(console);
    console.error = (...args: unknown[]) => {
      bridge.pushConsole({ type: 'error', text: args.map(String).join(' ').slice(0, 2000), ts: Date.now() });
      originalError(...args);
    };
    console.warn = (...args: unknown[]) => {
      bridge.pushConsole({ type: 'warning', text: args.map(String).join(' ').slice(0, 2000), ts: Date.now() });
      originalWarn(...args);
    };

    window.addEventListener('error', (event) => {
      bridge.pushConsole({
        type: 'pageerror',
        text: `${event.message} (${event.filename}:${event.lineno})`.slice(0, 2000),
        ts: Date.now(),
      });
    });
    window.addEventListener('unhandledrejection', (event) => {
      bridge.pushConsole({
        type: 'pageerror',
        text: `UnhandledRejection: ${String(event.reason)}`.slice(0, 2000),
        ts: Date.now(),
      });
    });
  };

  const installNetworkHooks = () => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const started = performance.now();
      const request = input instanceof Request ? input : null;
      const url = request ? request.url : new URL(String(input), location.href).href;
      const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
      try {
        const response = await originalFetch(input, init);
        bridge.pushNetwork({
          url,
          method,
          status: response.status,
          resourceType: 'fetch',
          durationMs: Math.round(performance.now() - started),
        });
        return response;
      } catch (err) {
        bridge.pushNetwork({ url, method, resourceType: 'fetch', failure: String(err).slice(0, 300) });
        throw err;
      }
    };

    const xhrProto = XMLHttpRequest.prototype as unknown as {
      open: (method: string, url: string, ...rest: unknown[]) => void;
      send: (...args: unknown[]) => void;
      __uiai?: { method: string; url: string };
    };
    const originalOpen = xhrProto.open;
    const originalSend = xhrProto.send;
    xhrProto.open = function (this: typeof xhrProto, method: string, url: string, ...rest: unknown[]) {
      this.__uiai = { method, url: new URL(url, location.href).href };
      return originalOpen.call(this, method, url, ...rest);
    };
    xhrProto.send = function (this: typeof xhrProto, ...args: unknown[]) {
      const meta = this.__uiai;
      if (meta) {
        const started = performance.now();
        const xhr = this as unknown as XMLHttpRequest;
        xhr.addEventListener('loadend', () => {
          bridge.pushNetwork({
            url: meta.url,
            method: meta.method.toUpperCase(),
            status: xhr.status,
            resourceType: 'xhr',
            durationMs: Math.round(performance.now() - started),
          });
        });
      }
      return originalSend.apply(this, args);
    };
  };

  installConsoleHooks();
  installNetworkHooks();

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data as { source?: string; type?: string } | null;
    if (data?.source !== 'uiai-isolated' || data.type !== 'hello') return;
    post({ kind: 'bulk', consoleLog: [...consoleLog], networkLog: [...networkLog] });
  });
})();
