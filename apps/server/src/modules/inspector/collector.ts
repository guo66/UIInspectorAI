import path from 'node:path';
import type { Page } from 'playwright';
import type { ConsoleEntry, DomSummary, NetworkEntry } from '@uiai/shared';
import { bucketDir, toRelativeStoragePath, writeStorageFile } from '../../lib/storage.js';

const MAX_ENTRIES = 200;

export interface PageCollectors {
  consoleLog: ConsoleEntry[];
  networkLog: NetworkEntry[];
  mainStatus: () => number | null;
  detach: () => void;
}

/** 附加 Console / Network 监听，返回采集数组与卸载函数 */
export function attachCollectors(page: Page): PageCollectors {
  const consoleLog: ConsoleEntry[] = [];
  const networkLog: NetworkEntry[] = [];
  const requestStart = new Map<string, number>();
  let mainStatus: number | null = null;

  const pushConsole = (entry: ConsoleEntry) => {
    if (consoleLog.length < MAX_ENTRIES) consoleLog.push(entry);
  };

  const onConsole = (msg: { type: () => string; text: () => string; location: () => { url?: string; lineNumber?: number } }) => {
    const type = msg.type();
    if (type !== 'error' && type !== 'warning') return;
    const loc = msg.location();
    pushConsole({
      type: type as ConsoleEntry['type'],
      text: msg.text().slice(0, 2000),
      url: loc.url,
      line: loc.lineNumber,
      ts: Date.now(),
    });
  };

  const onPageError = (err: Error) => {
    pushConsole({ type: 'pageerror', text: `${err.name}: ${err.message}`.slice(0, 2000), ts: Date.now() });
  };

  const onRequest = (req: { url: () => string; method: () => string; resourceType: () => string }) => {
    const url = req.url();
    if (networkLog.length < MAX_ENTRIES * 5) requestStart.set(url, Date.now());
  };

  const onResponse = (res: {
    url: () => string;
    status: () => number;
    request: () => { method: () => string; resourceType: () => string };
  }) => {
    const request = res.request();
    const url = res.url();
    const status = res.status();
    const resourceType = request.resourceType();
    const started = requestStart.get(url);
    // 主文档状态码单独记录，供页面结果使用
    if (resourceType === 'document' && mainStatus === null && status < 400) mainStatus = status;
    if (networkLog.length >= MAX_ENTRIES) return;
    networkLog.push({
      url,
      method: request.method(),
      status,
      resourceType,
      durationMs: started ? Date.now() - started : undefined,
    });
  };

  const onRequestFailed = (req: { url: () => string; failure: () => { errorText: string } | null; resourceType: () => string }) => {
    if (networkLog.length >= MAX_ENTRIES) return;
    networkLog.push({
      url: req.url(),
      resourceType: req.resourceType(),
      failure: req.failure()?.errorText ?? 'unknown',
    });
  };

  page.on('console', onConsole as never);
  page.on('pageerror', onPageError);
  page.on('request', onRequest as never);
  page.on('response', onResponse as never);
  page.on('requestfailed', onRequestFailed as never);

  return {
    consoleLog,
    networkLog,
    mainStatus: () => mainStatus,
    detach: () => {
      page.off('console', onConsole as never);
      page.off('pageerror', onPageError);
      page.off('request', onRequest as never);
      page.off('response', onResponse as never);
      page.off('requestfailed', onRequestFailed as never);
    },
  };
}

/**
 * 页面内执行的 DOM 摘要脚本。
 * 注意：必须用字符串而非函数传给 page.evaluate —— tsx/esbuild 的 keepNames 会向
 * 被序列化的函数体内注入 `__name()` 调用，浏览器端不存在该辅助函数，会抛
 * ReferenceError: __name is not defined。
 */
const DOM_SUMMARY_SCRIPT = `(() => {
  var doc = document.documentElement;
  var all = Array.prototype.slice.call(document.querySelectorAll('body *'));

  function isVisible(el) {
    var rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    var style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  }

  function selectorOf(el) {
    if (el.id) return '#' + el.id;
    var parts = [];
    var node = el;
    for (var depth = 0; node && depth < 4; depth += 1) {
      var tag = node.tagName.toLowerCase();
      var cls = (node.className || '').toString().trim().split(/\\s+/).filter(Boolean)[0];
      var idx = node.parentElement ? Array.prototype.indexOf.call(node.parentElement.children, node) + 1 : 1;
      parts.unshift(cls ? tag + '.' + cls : tag + ':nth-child(' + idx + ')');
      if (node.id) { parts[0] = '#' + node.id; break; }
      node = node.parentElement;
    }
    return parts.join(' > ');
  }

  var viewportWidth = window.innerWidth;

  var overflowElements = all
    .filter(isVisible)
    .map(function (el) { return { el: el, rect: el.getBoundingClientRect() }; })
    .filter(function (x) { return x.rect.right > viewportWidth + 1 || x.rect.left < -1; })
    .slice(0, 10)
    .map(function (x) {
      return {
        tag: x.el.tagName.toLowerCase(),
        id: x.el.id || undefined,
        cls: (x.el.className || '').toString().trim().slice(0, 120) || undefined,
        selector: selectorOf(x.el),
        left: Math.round(x.rect.left),
        right: Math.round(x.rect.right)
      };
    });

  var brokenImages = Array.prototype.slice.call(document.images)
    .filter(function (img) { return img.complete && img.naturalWidth === 0; })
    .map(function (img) { return img.currentSrc || img.src; })
    .slice(0, 10);

  var mainSelectors = ['main', '[role="main"]', '#main', '#app', '.main', '.content', '.container'];
  var mainArea = null;
  for (var i = 0; i < mainSelectors.length; i += 1) {
    var el = document.querySelector(mainSelectors[i]);
    if (el && isVisible(el)) {
      var r = el.getBoundingClientRect();
      mainArea = { selector: mainSelectors[i], width: Math.round(r.width), height: Math.round(r.height) };
      break;
    }
  }

  var blockTags = { DIV: 1, SECTION: 1, MAIN: 1, ARTICLE: 1, ASIDE: 1, HEADER: 1, FOOTER: 1, FORM: 1, TABLE: 1, UL: 1, OL: 1 };
  var visibleBlockCount = all.filter(function (el) {
    return blockTags[el.tagName] === 1 && isVisible(el) && (el.textContent || '').trim().length > 0;
  }).length;

  var bodyText = ((document.body && document.body.innerText) || '').trim();

  return {
    title: document.title,
    htmlLen: document.documentElement.outerHTML.length,
    nodeCount: all.length,
    visibleBlockCount: visibleBlockCount,
    bodyTextLen: bodyText.length,
    bodyTextSample: bodyText.slice(0, 200),
    scrollWidth: doc.scrollWidth,
    clientWidth: doc.clientWidth,
    scrollHeight: doc.scrollHeight,
    clientHeight: doc.clientHeight,
    brokenImages: brokenImages,
    overflowElements: overflowElements,
    mainArea: mainArea
  };
})()`;

export async function collectDomSummary(page: Page): Promise<DomSummary> {
  return (await page.evaluate(DOM_SUMMARY_SCRIPT)) as DomSummary;
}

/** 元素遮挡候选：利用 elementsFromPoint 的堆叠序，找出“被其他元素压住的文字块” */
export interface OverlapCandidate {
  selector: string;
  tag: string;
  text: string;
  coveredBy: { selector: string; tag: string; text: string; position: string; zIndex: string };
  bbox: { x: number; y: number; width: number; height: number };
  /**
   * 覆盖者的浮层类型。非 null 表示属于"系统通知/弹出类"浮层（弹窗、抽屉、通知、toast、
   * 气泡、下拉、侧栏等），它们覆盖页面是预期行为，不应报成元素遮挡。
   */
  coveringKind?: string | null;
}

const OVERLAP_SCRIPT = `(() => {
  function selectorOf(el) {
    if (!el || !el.tagName) return '';
    if (el.id) return '#' + el.id;
    var parts = [];
    var node = el;
    for (var depth = 0; node && node.tagName && depth < 4; depth += 1) {
      var tag = node.tagName.toLowerCase();
      var cls = (node.className || '').toString().trim().split(/\\s+/).filter(Boolean)[0];
      var idx = node.parentElement ? Array.prototype.indexOf.call(node.parentElement.children, node) + 1 : 1;
      parts.unshift(cls ? tag + '.' + cls : tag + ':nth-child(' + idx + ')');
      if (node.id) { parts[0] = '#' + node.id; break; }
      node = node.parentElement;
    }
    return parts.join(' > ');
  }

  function visible(el) {
    var rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    var style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  }

  /**
   * 判断覆盖元素是否属于"通知/弹出类"浮层。
   * 这类浮层（模态框、抽屉、通知栏、toast、气泡、下拉、侧栏）覆盖页面内容是系统预期交互，
   * 不能当作"元素遮挡"缺陷上报，否则每个带弹窗/提示的业务流程都会误报。
   * 返回浮层类型（modal/drawer/notification/toast/popover/tooltip/dropdown/sidebar），
   * 非浮层返回 null。
   */
  var OVERLAY_RULES = [
    { kind: 'modal',        re: /(ant-modal|el-dialog|modal-root|modal-wrap|modal-mask|modal-content|\\bmodal\\b|\\bdialog\\b)/ },
    { kind: 'drawer',       re: /(ant-drawer|el-drawer|\\bdrawer\\b|side-panel|sidepanel|aside-panel)/ },
    { kind: 'notification', re: /(ant-notification|el-notification|\\bnotification\\b|notice-bar|notify|alert-banner|message-bar)/ },
    { kind: 'toast',        re: /(ant-message|el-message|\\bmessage\\b|\\btoast\\b|snackbar|toastify)/ },
    { kind: 'popover',      re: /(ant-popover|el-popover|el-popper|\\bpopover\\b)/ },
    { kind: 'tooltip',      re: /(ant-tooltip|el-tooltip|\\btooltip\\b)/ },
    { kind: 'dropdown',     re: /(ant-dropdown|el-dropdown|dropdown-menu|\\bdropdown\\b)/ },
    { kind: 'sidebar',      re: /(\\bsidebar\\b|drawer-panel)/ }
  ];

  function overlayKind(el) {
    var node = el;
    for (var d = 0; node && node.tagName && d < 6; d += 1) {
      if (node.getAttribute) {
        var role = (node.getAttribute('role') || '').toLowerCase();
        if (role === 'dialog' || role === 'alertdialog') return 'modal';
        if (role === 'tooltip') return 'tooltip';
        if (role === 'alert' || role === 'status') return 'notification';
        if (role === 'menu' || role === 'listbox') return 'dropdown';
        if (node.getAttribute('aria-modal') === 'true') return 'modal';
        // 带 aria-live 的通常是 toast / 通知
        if (node.getAttribute('aria-live')) return 'notification';
      }
      var cls = ((node.className || '') + '').toLowerCase();
      for (var i = 0; i < OVERLAY_RULES.length; i += 1) {
        if (OVERLAY_RULES[i].re.test(cls)) return OVERLAY_RULES[i].kind;
      }
      node = node.parentElement;
    }
    return null;
  }

  // 只检查“直接含文字”的元素，避免父容器重复命中
  var all = Array.prototype.slice.call(document.querySelectorAll('body *')).filter(function (el) {
    if (!visible(el)) return false;
    var ownText = '';
    for (var i = 0; i < el.childNodes.length; i += 1) {
      var n = el.childNodes[i];
      if (n.nodeType === 3) ownText += n.nodeValue;
    }
    return ownText.trim().length >= 2;
  });

  var out = [];
  for (var i = 0; i < all.length && out.length < 10; i += 1) {
    var el = all[i];
    var rect = el.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 10) continue;
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) continue;

    var stack = document.elementsFromPoint(cx, cy);
    if (!stack.length) continue;
    var top = stack[0];
    if (top === el || el.contains(top) || top.contains(el)) continue;

    // 顶层元素必须是“浮层类”（定位元素或 z-index），否则视为普通布局
    var topStyle = getComputedStyle(top);
    var isOverlay = topStyle.position === 'absolute' || topStyle.position === 'fixed' ||
                    (topStyle.zIndex !== 'auto' && parseInt(topStyle.zIndex, 10) > 0);
    if (!isOverlay) continue;

    var text = (el.innerText || '').trim();
    if (text.length < 2) continue;

    out.push({
      selector: selectorOf(el),
      tag: el.tagName.toLowerCase(),
      text: text.slice(0, 120),
      coveredBy: {
        selector: selectorOf(top),
        tag: top.tagName.toLowerCase(),
        text: ((top.innerText || '').trim() || '').slice(0, 120),
        position: topStyle.position,
        zIndex: topStyle.zIndex
      },
      bbox: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      },
      coveringKind: overlayKind(top)
    });
  }
  return out;
})()`;

export async function probeOverlaps(page: Page): Promise<OverlapCandidate[]> {
  return (await page.evaluate(OVERLAP_SCRIPT)) as OverlapCandidate[];
}

/** 保存截图与 DOM 快照，返回相对 storage 的路径 */
export async function captureArtifacts(
  page: Page,
  inspectionId: string,
  pageResultId: string,
): Promise<{ screenshot: string; snapshot: string }> {
  const shotRel = toRelativeStoragePath('screenshots', inspectionId, `${pageResultId}.png`);
  const snapRel = toRelativeStoragePath('snapshots', inspectionId, `${pageResultId}.html`);

  const shotAbs = path.join(bucketDir('screenshots', inspectionId), `${pageResultId}.png`);
  await page.screenshot({ path: shotAbs, fullPage: false, animations: 'disabled' });

  const html = await page.content();
  writeStorageFile(snapRel, html.slice(0, 3_000_000));

  return { screenshot: shotRel, snapshot: snapRel };
}
