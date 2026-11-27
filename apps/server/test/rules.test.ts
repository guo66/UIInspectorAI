import { describe, expect, it } from 'vitest';
import type { ConsoleEntry, DomSummary, NetworkEntry } from '@uiai/shared';
import { runRules, rules } from '../src/modules/rules/index.js';
import type { OverlapCandidate, RuleContext } from '../src/modules/rules/types.js';

/** 正常页面基线：任何规则都不应在这里报警 */
function baseDom(overrides: Partial<DomSummary> = {}): DomSummary {
  return {
    title: '正常页面',
    htmlLen: 6000,
    nodeCount: 80,
    visibleBlockCount: 10,
    bodyTextLen: 400,
    bodyTextSample: '正常页面内容',
    scrollWidth: 1440,
    clientWidth: 1440,
    scrollHeight: 1200,
    clientHeight: 900,
    brokenImages: [],
    overflowElements: [],
    mainArea: { selector: 'main', width: 1200, height: 700 },
    ...overrides,
  };
}

function ctx(overrides: Partial<RuleContext> = {}): RuleContext {
  return {
    url: 'http://127.0.0.1:4000/page',
    routeName: '页面',
    viewport: { width: 1440, height: 900 },
    loadMs: 300,
    domSummary: baseDom(),
    consoleLog: [],
    networkLog: [],
    overlaps: [],
    ...overrides,
  };
}

const typesOf = (issues: { type: string }[]) => issues.map((i) => i.type);

describe('规则引擎', () => {
  it('正常页面零误报', () => {
    const issues = runRules(ctx());
    expect(issues).toHaveLength(0);
  });

  it('注册表包含 12 条规则且 id 唯一', () => {
    expect(rules).toHaveLength(12);
    expect(new Set(rules.map((r) => r.id)).size).toBe(12);
  });

  describe('R1 白屏', () => {
    it('正文极少且可见块极少时判为白屏（高危）', () => {
      const issues = runRules(
        ctx({ domSummary: baseDom({ bodyTextLen: 0, visibleBlockCount: 0, nodeCount: 2, mainArea: null }) }),
      );
      expect(typesOf(issues)).toContain('blank');
      expect(issues.find((i) => i.type === 'blank')?.severity).toBe('high');
    });

    it('有正文但内容较少的页面不误报', () => {
      const issues = runRules(
        ctx({ domSummary: baseDom({ bodyTextLen: 120, visibleBlockCount: 4 }) }),
      );
      expect(typesOf(issues)).not.toContain('blank');
    });

    it('加载骨架屏（有块无文字但仍有内容）不误报', () => {
      const issues = runRules(
        ctx({ domSummary: baseDom({ bodyTextLen: 20, visibleBlockCount: 6 }) }),
      );
      expect(typesOf(issues)).not.toContain('blank');
    });
  });

  describe('R2 水平溢出', () => {
    it('超出 260px 判为高危并附带越界元素证据', () => {
      const issues = runRules(
        ctx({
          domSummary: baseDom({
            scrollWidth: 2624,
            overflowElements: [
              { tag: 'table', id: 'orders-table', selector: '#orders-table', left: 24, right: 2624 },
            ],
          }),
        }),
      );
      const overflow = issues.find((i) => i.type === 'overflow');
      expect(overflow).toBeDefined();
      expect(overflow?.severity).toBe('high');
      expect(overflow?.selector).toBe('#orders-table');
      expect((overflow?.evidence as { overflowPx: number }).overflowPx).toBe(1184);
    });

    it('溢出小于阈值容差时不报', () => {
      const issues = runRules(ctx({ domSummary: baseDom({ scrollWidth: 1441 }) }));
      expect(typesOf(issues)).not.toContain('overflow');
    });
  });

  describe('R3 主内容区尺寸', () => {
    it('主内容区高度过小判为中危', () => {
      const issues = runRules(
        ctx({ domSummary: baseDom({ mainArea: { selector: 'main', width: 1200, height: 80 } }) }),
      );
      const issue = issues.find((i) => i.type === 'main-area');
      expect(issue?.severity).toBe('medium');
      expect(issue?.description).toContain('高度');
    });

    it('未识别到主内容区时不报（交给白屏规则）', () => {
      const issues = runRules(ctx({ domSummary: baseDom({ mainArea: null }) }));
      expect(typesOf(issues)).not.toContain('main-area');
    });
  });

  describe('R4 元素超出视口', () => {
    it('页面不滚动但元素被裁切时报出', () => {
      const issues = runRules(
        ctx({
          domSummary: baseDom({
            scrollWidth: 1440,
            overflowElements: [
              { tag: 'div', id: 'wide-banner', selector: '#wide-banner', left: 8, right: 2208 },
            ],
          }),
        }),
      );
      expect(typesOf(issues)).toContain('out-of-viewport');
      expect(typesOf(issues)).not.toContain('overflow');
    });

    it('页面已横向滚动时归 R2，不重复报 R4', () => {
      const issues = runRules(
        ctx({
          domSummary: baseDom({
            scrollWidth: 2624,
            overflowElements: [{ tag: 'table', selector: '#t', left: 0, right: 2624 }],
          }),
        }),
      );
      expect(typesOf(issues)).toContain('overflow');
      expect(typesOf(issues)).not.toContain('out-of-viewport');
    });

    it('表格内可横向滚动查看的内容不报（表头/表体联动滚动）', () => {
      const issues = runRules(
        ctx({
          domSummary: baseDom({
            overflowElements: [
              { tag: 'table', selector: 'div.ant-table-header > table', left: 214, right: 2534, hasContent: true, reachableByScroll: true },
              { tag: 'col', selector: 'colgroup > col', left: 1314, right: 1464, hasContent: false },
              { tag: 'th', selector: '.ant-table-thead > tr > th', left: 1314, right: 1464, hasContent: true, reachableByScroll: true },
            ],
          }),
        }),
      );
      expect(typesOf(issues)).not.toContain('out-of-viewport');
    });

    it('滚动容器祖先内的溢出内容不报', () => {
      const issues = runRules(
        ctx({
          domSummary: baseDom({
            overflowElements: [
              { tag: 'span', selector: '.scroller > span', left: 1200, right: 1800, hasContent: true, reachableByScroll: true },
            ],
          }),
        }),
      );
      expect(typesOf(issues)).not.toContain('out-of-viewport');
    });

    it('纯装饰容器被裁切不报（无文字/图片/控件）', () => {
      const issues = runRules(
        ctx({
          domSummary: baseDom({
            overflowElements: [
              { tag: 'div', cls: 'bgContainer', selector: '.bgContainer', left: 679, right: 1504, hasContent: false },
            ],
          }),
        }),
      );
      expect(typesOf(issues)).not.toContain('out-of-viewport');
    });

    it('同一页面里只报真正被裁切的内容元素', () => {
      const issues = runRules(
        ctx({
          domSummary: baseDom({
            overflowElements: [
              { tag: 'div', cls: 'decor', selector: '.decor', left: 0, right: 1600, hasContent: false },
              { tag: 'th', selector: '.ant-table-thead > tr > th', left: 1314, right: 1464, hasContent: true, reachableByScroll: true },
              { tag: 'div', id: 'wide-banner', selector: '#wide-banner', left: 8, right: 2208, hasContent: true, reachableByScroll: false },
            ],
          }),
        }),
      );
      const clipped = issues.filter((i) => i.type === 'out-of-viewport');
      expect(clipped).toHaveLength(1);
      expect(clipped[0].selector).toBe('#wide-banner');
    });
  });

  describe('R5 元素遮挡', () => {
    const overlap: OverlapCandidate = {
      selector: '#under',
      tag: 'div',
      text: '限时活动：满 1000 减 100',
      coveredBy: { selector: '#overlay', tag: 'div', text: '广告浮层', position: 'absolute', zIndex: '50' },
      bbox: { x: 200, y: 210, width: 260, height: 90 },
    };

    it('被定位浮层压住文字时判为中危', () => {
      const issues = runRules(ctx({ overlaps: [overlap] }));
      const issue = issues.find((i) => i.type === 'overlap');
      expect(issue?.severity).toBe('medium');
      expect(issue?.elementText).toContain('限时活动');
      expect(issue?.bbox).toEqual(overlap.bbox);
    });

    it('模态弹窗/遮罩覆盖内容时不报（业务流程预期的阻断提示）', () => {
      const modalOverlap: OverlapCandidate = {
        ...overlap,
        selector: 'h1',
        text: '工作台',
        coveredBy: {
          selector: '.ant-modal-wrap',
          tag: 'div',
          text: '当前机构信息异常，请刷新后重试',
          position: 'fixed',
          zIndex: '1000',
        },
        coveringKind: 'modal',
      };
      const issues = runRules(ctx({ overlaps: [modalOverlap] }));
      expect(typesOf(issues)).not.toContain('overlap');
    });

    it.each(['modal', 'drawer', 'notification', 'toast', 'popover', 'tooltip', 'dropdown', 'sidebar'])(
      '%s 类浮层覆盖内容一律不报',
      (kind) => {
        const candidate: OverlapCandidate = {
          ...overlap,
          selector: '.content-title',
          coveredBy: { ...overlap.coveredBy, selector: `.${kind}` },
          coveringKind: kind,
        };
        expect(typesOf(runRules(ctx({ overlaps: [candidate] })))).not.toContain('overlap');
      },
    );

    it('混入通知类遮挡时只报非通知类的那条', () => {
      const modalOverlap: OverlapCandidate = { ...overlap, coveringKind: 'modal', selector: '.ant-modal-root h1' };
      const toastOverlap: OverlapCandidate = { ...overlap, coveringKind: 'toast', selector: '.ant-message' };
      const issues = runRules(ctx({ overlaps: [modalOverlap, toastOverlap, overlap] }));
      const overlaps = issues.filter((i) => i.type === 'overlap');
      expect(overlaps).toHaveLength(1);
      expect(overlaps[0].selector).toBe('#under');
    });

    it('表格内滚动/固定列造成的重叠不报', () => {
      const tableOverlap: OverlapCandidate = {
        ...overlap,
        selector: 'table > thead > tr > th',
        text: '项目阶段',
        coveredBy: { selector: 'table > thead > tr > th', tag: 'th', text: '操作', position: 'sticky', zIndex: '2' },
        tableLayout: true,
      };
      expect(typesOf(runRules(ctx({ overlaps: [tableOverlap] })))).not.toContain('overlap');
    });

    it('表格重叠与真实浮层遮挡混入时只报真实遮挡', () => {
      const tableOverlap: OverlapCandidate = {
        ...overlap,
        selector: 'tbody .stage',
        text: '第1阶段',
        tableLayout: true,
      };
      const issues = runRules(ctx({ overlaps: [tableOverlap, overlap] }));
      const overlaps = issues.filter((i) => i.type === 'overlap');
      expect(overlaps).toHaveLength(1);
      expect(overlaps[0].selector).toBe('#under');
    });
  });

  describe('R6 图片加载失败', () => {
    it('破图被检出', () => {
      const issues = runRules(
        ctx({ domSummary: baseDom({ brokenImages: ['http://127.0.0.1:4000/img/sales-trend.png'] }) }),
      );
      const issue = issues.find((i) => i.type === 'image-broken');
      expect(issue).toBeDefined();
      expect(issue?.description).toContain('sales-trend.png');
    });
  });

  describe('R7 Console 错误', () => {
    it('真实运行时错误判为中危', () => {
      const consoleLog: ConsoleEntry[] = [
        { type: 'error', text: 'TypeError: Cannot read properties of null (reading "value")' },
      ];
      const issues = runRules(ctx({ consoleLog }));
      expect(issues.find((i) => i.type === 'console-error')?.severity).toBe('medium');
    });

    it('pageerror 判为高危', () => {
      const consoleLog: ConsoleEntry[] = [{ type: 'pageerror', text: 'Error: boom' }];
      expect(runRules(ctx({ consoleLog })).find((i) => i.type === 'console-error')?.severity).toBe('high');
    });

    it('资源加载失败不进入 Console 规则（避免与网络规则重复计数）', () => {
      const consoleLog: ConsoleEntry[] = [
        { type: 'error', text: 'Failed to load resource: the server responded with a status of 500' },
      ];
      expect(typesOf(runRules(ctx({ consoleLog })))).not.toContain('console-error');
    });
  });

  describe('R8 请求失败 / 5xx', () => {
    it('5xx 判为高危', () => {
      const networkLog: NetworkEntry[] = [
        { url: 'http://127.0.0.1:4000/api/500', method: 'GET', status: 500, resourceType: 'fetch' },
      ];
      const issue = runRules(ctx({ networkLog })).find((i) => i.type === 'network-error');
      expect(issue?.severity).toBe('high');
      expect(issue?.title).toContain('5xx');
    });

    it('ERR_ABORTED 被忽略（页面跳转中断不是缺陷）', () => {
      const networkLog: NetworkEntry[] = [
        { url: 'http://127.0.0.1:4000/api/login', resourceType: 'fetch', failure: 'net::ERR_ABORTED' },
      ];
      expect(typesOf(runRules(ctx({ networkLog })))).not.toContain('network-error');
    });

    it('连接层失败判为中危', () => {
      const networkLog: NetworkEntry[] = [
        { url: 'http://127.0.0.1:4000/api/x', resourceType: 'fetch', failure: 'net::ERR_CONNECTION_REFUSED' },
      ];
      expect(runRules(ctx({ networkLog })).find((i) => i.type === 'network-error')?.severity).toBe('medium');
    });
  });

  describe('执行器健壮性', () => {
    it('单条规则抛错不影响其他规则', () => {
      const brokenDom = { ...baseDom(), bodyTextLen: 0, visibleBlockCount: 0 } as DomSummary;
      // 构造一个会让某条规则取到 undefined 的上下文
      const weird = ctx({ domSummary: brokenDom, consoleLog: [], overlaps: [] });
      Object.defineProperty(weird.domSummary, 'overflowElements', { get: () => { throw new Error('boom'); } });
      const issues = runRules(weird);
      // 白屏规则仍然产出了结果
      expect(typesOf(issues)).toContain('blank');
    });

    it('同一异常重复出现时去重', () => {
      const dom = baseDom({ brokenImages: ['http://x/a.png', 'http://x/a.png'] });
      const issues = runRules(ctx({ domSummary: dom }));
      expect(issues.filter((i) => i.type === 'image-broken')).toHaveLength(1);
    });
  });
});
