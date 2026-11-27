import path from 'node:path';
import type { Page } from 'playwright';
import type { ApiResponseSample, ConsoleEntry, DomSummary, NetworkEntry, OverlapCandidate } from '@uiai/shared';
import { redactText } from '../../lib/redact.js';
import { bucketDir, toRelativeStoragePath, writeStorageFile } from '../../lib/storage.js';

const MAX_ENTRIES = 200;
/** 单条响应体读取上限：超出后只保留前 256KB，且不参与 JSON 解析与字段断言 */
const MAX_BODY_BYTES = 256 * 1024;
/** 响应体结算默认超时（设计 §2：页面采集阶段统一结算 2s） */
const API_BODY_TIMEOUT_MS = 2000;
/** 落库预览长度上限（脱敏后） */
const BODY_PREVIEW_CHARS = 512;
/** 需要读体的资源类型：只有 XHR/fetch 是接口调用 */
const API_RESOURCE_TYPES = new Set(['xhr', 'fetch']);

export interface PageCollectors {
  consoleLog: ConsoleEntry[];
  networkLog: NetworkEntry[];
  /** XHR/fetch 响应样本（按响应完成时间排序），供接口结构规则消费 */
  apiResponses: ApiResponseSample[];
  /** 页面内累计的接口请求数（xhr/fetch/document），供交互四信号的“网络请求”判定 */
  apiRequestCount: () => number;
  /** 等待进行中的响应体读取结束；超时或读取失败只标记 unreadable，不抛错 */
  settleApiBodies: (opts?: { timeoutMs?: number }) => Promise<void>;
  mainStatus: () => number | null;
  detach: () => void;
}

/** 附加 Console / Network 监听，返回采集数组与卸载函数 */
export function attachCollectors(page: Page): PageCollectors {
  const consoleLog: ConsoleEntry[] = [];
  const networkLog: NetworkEntry[] = [];
  const apiResponses: ApiResponseSample[] = [];
  const requestStart = new Map<string, number>();
  const pendingBodies: Promise<void>[] = [];
  let mainStatus: number | null = null;
  /** 请求级计数（与 networkLog 的响应记录区分：点击后发出但未返回的请求也应算“已发出”） */
  let apiRequestCount = 0;
  let settled = false;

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
    const type = req.resourceType();
    if (type === 'xhr' || type === 'fetch' || type === 'document') apiRequestCount += 1;
    if (networkLog.length < MAX_ENTRIES * 5) requestStart.set(url, Date.now());
  };

  /** 落库预览：折叠空白 + 脱敏后截断，避免把凭据或整段 body 写入数据库 */
  const previewOf = (text: string): string | undefined => {
    // 先截断再脱敏：脱敏正则在大字符串上开销明显，预览只需前若干字符
    const compact = text.replace(/\s+/g, ' ').trim().slice(0, BODY_PREVIEW_CHARS * 4);
    if (!compact) return undefined;
    return redactText(compact).slice(0, BODY_PREVIEW_CHARS);
  };

  /**
   * 读取单条响应体并写入 NetworkEntry 元数据。
   * 失败路径（跨域不可读、读取超时、页面跳转中断）只标记 unreadable，绝不让异常冒泡影响采集。
   */
  const readApiBody = async (
    res: { body: () => Promise<Buffer | null> },
    entry: NetworkEntry,
    meta: { url: string; method: string; status: number; contentType: string; ts: number },
  ): Promise<void> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const body = await Promise.race([
        res.body(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('body_read_timeout')), API_BODY_TIMEOUT_MS);
        }),
      ]);
      const buffer = body ?? Buffer.alloc(0);
      const truncated = buffer.length > MAX_BODY_BYTES;
      const bodyText = buffer.subarray(0, MAX_BODY_BYTES).toString('utf8');
      entry.bodyLen = buffer.length;
      entry.bodyTruncated = truncated;
      entry.bodyPreview = previewOf(bodyText);
      if (settled) return;
      apiResponses.push({ ...meta, bodyText, bodyBytes: buffer.length, truncated, unreadable: false });
    } catch {
      if (settled) return;
      apiResponses.push({ ...meta, bodyText: '', bodyBytes: 0, truncated: false, unreadable: true });
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const onResponse = (res: {
    url: () => string;
    status: () => number;
    headers: () => Record<string, string>;
    body: () => Promise<Buffer | null>;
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

    const method = request.method();
    const entry: NetworkEntry = {
      url,
      method,
      status,
      resourceType,
      durationMs: started ? Date.now() - started : undefined,
    };
    networkLog.push(entry);

    // 只对 XHR/fetch 读体：其它资源无接口语义；204/304 无响应体；非 http(s) 不处理
    if (!API_RESOURCE_TYPES.has(resourceType)) return;
    if (!/^https?:/i.test(url)) return;
    if (status === 204 || status === 304) return;

    const contentType = (res.headers()['content-type'] ?? '').slice(0, 120);
    entry.contentType = contentType || undefined;
    pendingBodies.push(
      readApiBody(res, entry, { url, method, status, contentType, ts: Date.now() }),
    );
  };

  /**
   * 统一结算响应体读取。单条读取自带 2s 上限，这里再加一道整体超时，
   * 保证页面采集不会因个别挂起请求被拖住。
   */
  const settleApiBodies = async (opts?: { timeoutMs?: number }): Promise<void> => {
    const timeoutMs = Math.max(100, Math.min(opts?.timeoutMs ?? API_BODY_TIMEOUT_MS, 10_000));
    if (pendingBodies.length > 0) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.allSettled(pendingBodies).then(() => undefined),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        }),
      ]);
      if (timer) clearTimeout(timer);
    }
    settled = true;
    pendingBodies.length = 0;
    apiResponses.sort((a, b) => a.ts - b.ts);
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
    apiResponses,
    apiRequestCount: () => apiRequestCount,
    settleApiBodies,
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

  /** 自身即承载内容的标签：图片/媒体/表单控件没有文字，也要参与超出视口判定 */
  var CONTENT_TAGS = {
    IMG: 1, SVG: 1, VIDEO: 1, CANVAS: 1, IFRAME: 1, INPUT: 1, SELECT: 1,
    TEXTAREA: 1, BUTTON: 1, A: 1, PICTURE: 1, OBJECT: 1, EMBED: 1
  };

  /** 元素是否承载可见内容；纯装饰/结构容器（col、colgroup、背景层）不算 */
  function hasContent(el) {
    if (CONTENT_TAGS[el.tagName] === 1) return true;
    return (el.textContent || '').trim().length > 0;
  }

  /** 横向可滚动容器：overflow-x 允许滚动且内容确实更宽 */
  function isHScrollable(el) {
    if (!el || !el.tagName) return false;
    var overflowX = getComputedStyle(el).overflowX;
    if (overflowX !== 'auto' && overflowX !== 'scroll' && overflowX !== 'overlay') return false;
    return el.scrollWidth > el.clientWidth + 2;
  }

  /** 表格列数：优先取 colgroup，其次取首行单元格 */
  function columnCount(table) {
    var cols = table.querySelectorAll('col').length;
    if (cols > 0) return cols;
    var firstRow = table.querySelector('tr');
    return firstRow ? firstRow.children.length : 0;
  }

  /** 两个 table 的列数是否一致：表头/表体是同一张逻辑表的两个容器 */
  function sameColumns(a, b) {
    var count = columnCount(a);
    return count > 0 && count === columnCount(b);
  }

  /**
   * 超出部分能否通过横向滚动条查看。
   * 1) 自身祖先为横向滚动容器：滚动即可看到，不算异常；
   * 2) 表格控件的表头表体是两套容器（antd/Element Plus：表头 overflow:hidden、表体
   *    overflow:auto 且滚动同步），表头元素走不到滚动容器，需按表格包裹层判断。
   */
  function reachableByScroll(el) {
    var node = el.parentElement;
    for (var depth = 0; node && depth < 8; depth += 1) {
      if (isHScrollable(node)) return true;
      node = node.parentElement;
    }

    var table = el.closest ? el.closest('table') : null;
    if (!table) return false;
    var cursor = table;
    for (var level = 0; cursor && level < 4; level += 1) {
      var parent = cursor.parentElement;
      if (!parent) break;
      for (var i = 0; i < parent.children.length; i += 1) {
        var sibling = parent.children[i];
        if (sibling === cursor || !isHScrollable(sibling)) continue;
        // 只认列结构一致的兄弟表格，避免把无关滚动区当成表格自带的滚动条
        var siblingTable = sibling.querySelector('table');
        if (siblingTable && sameColumns(table, siblingTable)) return true;
      }
      cursor = parent;
    }
    return false;
  }

  var overflowing = all
    .filter(isVisible)
    .map(function (el) { return { el: el, rect: el.getBoundingClientRect() }; })
    .filter(function (x) { return x.rect.right > viewportWidth + 1 || x.rect.left < -1; })
    .map(function (x) {
      return {
        el: x.el,
        left: Math.round(x.rect.left),
        right: Math.round(x.rect.right),
        hasContent: hasContent(x.el)
      };
    });

  // 只保留最外层承载内容的元素：整张表格越界时不逐列/逐格重复上报；
  // 无内容的装饰祖先不遮蔽有内容的子元素，避免背景层把真实裁切藏起来
  var outermost = [];
  for (var i = 0; i < overflowing.length; i += 1) {
    var candidate = overflowing[i];
    var nested = false;
    for (var j = 0; j < outermost.length; j += 1) {
      if (outermost[j].hasContent && outermost[j].el !== candidate.el && outermost[j].el.contains(candidate.el)) {
        nested = true;
        break;
      }
    }
    if (!nested) outermost.push(candidate);
  }

  var overflowElements = outermost.slice(0, 20).map(function (x) {
    return {
      tag: x.el.tagName.toLowerCase(),
      id: x.el.id || undefined,
      cls: (x.el.className || '').toString().trim().slice(0, 120) || undefined,
      selector: selectorOf(x.el),
      left: x.left,
      right: x.right,
      hasContent: x.hasContent,
      reachableByScroll: reachableByScroll(x.el)
    };
  });

  /**
   * 图片加载失败是否无需上报：
   * - 未指定 src/srcset：占位槽位（等待数据填充），本来就没有图片要加载；
   * - 空白/无意义地址（about:blank、javascript:）同样没有真实加载；
   * - 祖先 display:none / visibility:hidden：隐藏模板或未展开弹窗里的图片，用户看不到。
   * 已设置默认图/占位图的图片由浏览器完成替换后 naturalWidth > 0，天然不会被列入。
   */
  function isHandledImage(img) {
    var src = (img.getAttribute('src') || '').trim();
    var srcset = (img.getAttribute('srcset') || '').trim();
    if (!src && !srcset) return true;
    if (/^(about:blank|javascript:)/i.test(src)) return true;

    var node = img;
    for (var depth = 0; node && node.nodeType === 1 && depth < 8; depth += 1) {
      var style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return true;
      node = node.parentElement;
    }
    return false;
  }

  var brokenImages = Array.prototype.slice.call(document.images)
    .filter(function (img) { return img.complete && img.naturalWidth === 0 && !isHandledImage(img); })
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

    // 表格内滚动/固定列（sticky）压住单元格属正常布局：表体滚动、表头与表体同步滚动
    var coveredTable = el.closest ? el.closest('table') : null;
    var coveringTable = top.closest ? top.closest('table') : null;
    var tableLayout = !!(coveredTable && (coveredTable === coveringTable || topStyle.position === 'sticky'));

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
      coveringKind: overlayKind(top),
      tableLayout: tableLayout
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
