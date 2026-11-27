import type { DomSummary, OverlapCandidate } from '@uiai/shared';

/**
 * 页面内 DOM 摘要。函数必须自包含：服务端用 `toString()` 注入页面执行，
 * 插件直接调用同一份实现，保证两边采集口径一致。
 */
export function collectDomSummary(): DomSummary {
  const doc = document.documentElement;
  const all = Array.from(document.querySelectorAll('body *'));

  function isVisible(el: Element): boolean {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  }

  function selectorOf(el: Element): string {
    if (el.id) return `#${el.id}`;
    const parts: string[] = [];
    let node: Element | null = el;
    for (let depth = 0; node && depth < 4; depth += 1) {
      const tag = node.tagName.toLowerCase();
      const cls = (node.className || '').toString().trim().split(/\s+/).filter(Boolean)[0];
      const index = node.parentElement ? Array.prototype.indexOf.call(node.parentElement.children, node) + 1 : 1;
      parts.unshift(cls ? `${tag}.${cls}` : `${tag}:nth-child(${index})`);
      if (node.id) {
        parts[0] = `#${node.id}`;
        break;
      }
      node = node.parentElement;
    }
    return parts.join(' > ');
  }

  const viewportWidth = window.innerWidth;

  /** 自身即承载内容的标签：图片/媒体/表单控件没有文字，也要参与超出视口判定 */
  const CONTENT_TAGS = new Set([
    'IMG', 'SVG', 'VIDEO', 'CANVAS', 'IFRAME', 'INPUT', 'SELECT',
    'TEXTAREA', 'BUTTON', 'A', 'PICTURE', 'OBJECT', 'EMBED',
  ]);

  /** 元素是否承载可见内容；纯装饰/结构容器（col、colgroup、背景层）不算 */
  function hasContent(el: Element): boolean {
    if (CONTENT_TAGS.has(el.tagName)) return true;
    return (el.textContent ?? '').trim().length > 0;
  }

  /** 横向可滚动容器：overflow-x 允许滚动且内容确实更宽 */
  function isHScrollable(el: Element): boolean {
    const overflowX = getComputedStyle(el).overflowX;
    if (overflowX !== 'auto' && overflowX !== 'scroll' && overflowX !== 'overlay') return false;
    return el.scrollWidth > el.clientWidth + 2;
  }

  /** 表格列数：优先取 colgroup，其次取首行单元格 */
  function columnCount(table: HTMLTableElement): number {
    const cols = table.querySelectorAll('col').length;
    if (cols > 0) return cols;
    const firstRow = table.querySelector('tr');
    return firstRow ? firstRow.children.length : 0;
  }

  /** 两个 table 的列数是否一致：表头/表体是同一张逻辑表的两个容器 */
  function sameColumns(a: HTMLTableElement, b: HTMLTableElement): boolean {
    const count = columnCount(a);
    return count > 0 && count === columnCount(b);
  }

  /**
   * 超出部分能否通过横向滚动条查看。
   * 1) 自身祖先为横向滚动容器：滚动即可看到，不算异常；
   * 2) 表格控件的表头表体是两套容器（antd/Element Plus：表头 overflow:hidden、表体
   *    overflow:auto 且滚动同步），表头元素走不到滚动容器，需按表格包裹层判断。
   */
  function reachableByScroll(el: Element): boolean {
    let node: Element | null = el.parentElement;
    for (let depth = 0; node && depth < 8; depth += 1) {
      if (isHScrollable(node)) return true;
      node = node.parentElement;
    }

    const table = el.closest('table');
    if (!table) return false;
    let cursor: Element | null = table;
    for (let level = 0; cursor && level < 4; level += 1) {
      const parent: Element | null = cursor.parentElement;
      if (!parent) break;
      for (const sibling of Array.from(parent.children)) {
        if (sibling === cursor || !isHScrollable(sibling)) continue;
        // 只认列结构一致的兄弟表格，避免把无关滚动区当成表格自带的滚动条
        const siblingTable = sibling.querySelector('table');
        if (siblingTable && sameColumns(table, siblingTable)) return true;
      }
      cursor = parent;
    }
    return false;
  }

  const overflowing = all
    .filter(isVisible)
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    .filter((item) => item.rect.right > viewportWidth + 1 || item.rect.left < -1)
    .map((item) => ({
      el: item.el,
      left: Math.round(item.rect.left),
      right: Math.round(item.rect.right),
      hasContent: hasContent(item.el),
    }));

  // 只保留最外层承载内容的元素：整张表格越界时不逐列/逐格重复上报；
  // 无内容的装饰祖先不遮蔽有内容的子元素，避免背景层把真实裁切藏起来
  const outermost: typeof overflowing = [];
  for (const candidate of overflowing) {
    const nested = outermost.some(
      (kept) => kept.hasContent && kept.el !== candidate.el && kept.el.contains(candidate.el),
    );
    if (!nested) outermost.push(candidate);
  }

  const overflowElements = outermost.slice(0, 20).map((item) => ({
    tag: item.el.tagName.toLowerCase(),
    id: item.el.id || undefined,
    cls: (item.el.className || '').toString().trim().slice(0, 120) || undefined,
    selector: selectorOf(item.el),
    left: item.left,
    right: item.right,
    hasContent: item.hasContent,
    reachableByScroll: reachableByScroll(item.el),
  }));

  /**
   * 图片加载失败是否无需上报：
   * - 未指定 src/srcset：占位槽位（等待数据填充），本来就没有图片要加载；
   * - 空白/无意义地址（about:blank、javascript:）同样没有真实加载；
   * - 祖先 display:none / visibility:hidden：隐藏模板或未展开弹窗里的图片，用户看不到。
   * 已设置默认图/占位图的图片由浏览器完成替换后 naturalWidth > 0，天然不会被列入。
   */
  function isHandledImage(img: HTMLImageElement): boolean {
    const src = (img.getAttribute('src') || '').trim();
    const srcset = (img.getAttribute('srcset') || '').trim();
    if (!src && !srcset) return true;
    if (/^(about:blank|javascript:)/i.test(src)) return true;

    let node: Element | null = img;
    for (let depth = 0; node && depth < 8; depth += 1) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return true;
      node = node.parentElement;
    }
    return false;
  }

  const brokenImages = Array.from(document.images)
    .filter((img) => img.complete && img.naturalWidth === 0 && !isHandledImage(img))
    .map((img) => img.currentSrc || img.src)
    .slice(0, 10);

  const mainSelectors = ['main', '[role="main"]', '#main', '#app', '.main', '.content', '.container'];
  let mainArea: DomSummary['mainArea'] = null;
  for (const selector of mainSelectors) {
    const el = document.querySelector(selector);
    if (!el || !isVisible(el)) continue;
    const rect = el.getBoundingClientRect();
    mainArea = { selector, width: Math.round(rect.width), height: Math.round(rect.height) };
    break;
  }

  const blockTags = new Set(['DIV', 'SECTION', 'MAIN', 'ARTICLE', 'ASIDE', 'HEADER', 'FOOTER', 'FORM', 'TABLE', 'UL', 'OL']);
  const visibleBlockCount = all.filter(
    (el) => blockTags.has(el.tagName) && isVisible(el) && (el.textContent || '').trim().length > 0,
  ).length;

  const bodyText = ((document.body && document.body.innerText) || '').trim();

  return {
    title: document.title,
    htmlLen: document.documentElement.outerHTML.length,
    nodeCount: all.length,
    visibleBlockCount,
    bodyTextLen: bodyText.length,
    bodyTextSample: bodyText.slice(0, 200),
    scrollWidth: doc.scrollWidth,
    clientWidth: doc.clientWidth,
    scrollHeight: doc.scrollHeight,
    clientHeight: doc.clientHeight,
    brokenImages,
    overflowElements,
    mainArea,
  };
}

/**
 * 元素遮挡候选：利用 elementsFromPoint 的堆叠序，找出被其他元素压住的文字块。
 * 与 collectDomSummary 一样必须自包含，供服务端注入与插件直调共用。
 */
export function probeOverlaps(): OverlapCandidate[] {
  function selectorOf(el: Element | null): string {
    if (!el || !el.tagName) return '';
    if (el.id) return `#${el.id}`;
    const parts: string[] = [];
    let node: Element | null = el;
    for (let depth = 0; node && node.tagName && depth < 4; depth += 1) {
      const tag = node.tagName.toLowerCase();
      const cls = (node.className || '').toString().trim().split(/\s+/).filter(Boolean)[0];
      const index = node.parentElement ? Array.prototype.indexOf.call(node.parentElement.children, node) + 1 : 1;
      parts.unshift(cls ? `${tag}.${cls}` : `${tag}:nth-child(${index})`);
      if (node.id) {
        parts[0] = `#${node.id}`;
        break;
      }
      node = node.parentElement;
    }
    return parts.join(' > ');
  }

  function visible(el: Element): boolean {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  }

  const overlayRules: { kind: string; re: RegExp }[] = [
    { kind: 'modal', re: /(ant-modal|el-dialog|modal-root|modal-wrap|modal-mask|modal-content|\bmodal\b|\bdialog\b)/ },
    { kind: 'drawer', re: /(ant-drawer|el-drawer|\bdrawer\b|side-panel|sidepanel|aside-panel)/ },
    { kind: 'notification', re: /(ant-notification|el-notification|\bnotification\b|notice-bar|notify|alert-banner|message-bar)/ },
    { kind: 'toast', re: /(ant-message|el-message|\bmessage\b|\btoast\b|snackbar|toastify)/ },
    { kind: 'popover', re: /(ant-popover|el-popover|el-popper|\bpopover\b)/ },
    { kind: 'tooltip', re: /(ant-tooltip|el-tooltip|\btooltip\b)/ },
    { kind: 'dropdown', re: /(ant-dropdown|el-dropdown|dropdown-menu|\bdropdown\b)/ },
    { kind: 'sidebar', re: /(\bsidebar\b|drawer-panel)/ },
  ];

  function overlayKind(el: Element): string | null {
    let node: Element | null = el;
    for (let depth = 0; node && node.tagName && depth < 6; depth += 1) {
      const role = (node.getAttribute('role') || '').toLowerCase();
      if (role === 'dialog' || role === 'alertdialog') return 'modal';
      if (role === 'tooltip') return 'tooltip';
      if (role === 'alert' || role === 'status') return 'notification';
      if (role === 'menu' || role === 'listbox') return 'dropdown';
      if (node.getAttribute('aria-modal') === 'true') return 'modal';
      if (node.getAttribute('aria-live')) return 'notification';
      const cls = ((node.className || '') + '').toLowerCase();
      for (const rule of overlayRules) {
        if (rule.re.test(cls)) return rule.kind;
      }
      node = node.parentElement;
    }
    return null;
  }

  const all = Array.from(document.querySelectorAll('body *')).filter((el) => {
    if (!visible(el)) return false;
    let ownText = '';
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 3) ownText += child.nodeValue ?? '';
    }
    return ownText.trim().length >= 2;
  });

  const out: OverlapCandidate[] = [];
  for (const el of all) {
    if (out.length >= 10) break;
    const rect = el.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 10) continue;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) continue;

    const stack = document.elementsFromPoint(cx, cy);
    if (!stack.length) continue;
    const top = stack[0];
    if (top === el || el.contains(top) || top.contains(el)) continue;

    const topStyle = getComputedStyle(top);
    const isOverlay =
      topStyle.position === 'absolute' ||
      topStyle.position === 'fixed' ||
      (topStyle.zIndex !== 'auto' && Number.parseInt(topStyle.zIndex, 10) > 0);
    if (!isOverlay) continue;

    const text = (el as HTMLElement).innerText.trim();
    if (text.length < 2) continue;

    // 表格内滚动/固定列（sticky）压住单元格属正常布局：表体滚动、表头与表体同步滚动
    const coveredTable = el.closest('table');
    const coveringTable = top.closest('table');
    const tableLayout = Boolean(coveredTable && (coveredTable === coveringTable || topStyle.position === 'sticky'));

    out.push({
      selector: selectorOf(el),
      tag: el.tagName.toLowerCase(),
      text: text.slice(0, 120),
      coveredBy: {
        selector: selectorOf(top),
        tag: top.tagName.toLowerCase(),
        text: ((top as HTMLElement).innerText || '').trim().slice(0, 120),
        position: topStyle.position,
        zIndex: topStyle.zIndex,
      },
      bbox: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      coveringKind: overlayKind(top),
      tableLayout,
    });
  }
  return out;
}
