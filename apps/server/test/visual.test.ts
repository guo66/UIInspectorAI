import { describe, expect, it } from 'vitest';
import type { ConsoleEntry, DomSummary, RawIssue, VisualConfig, VisualDiffSummary } from '@uiai/shared';
import { runRules, rules } from '../src/modules/rules/index.js';
import { applyVisualSuppression, isVisualChangeDetected } from '../src/modules/rules/visualChange.js';
import type { RuleContext } from '../src/modules/rules/types.js';
import { isSameRouteSource } from '../src/repositories/baselines.js';

/** 正常页面基线：除视觉规则外任何规则都不应在这里报警 */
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
    url: 'http://127.0.0.1:18003/layout',
    routeName: '布局巡检',
    viewport: { width: 1440, height: 900 },
    loadMs: 300,
    domSummary: baseDom(),
    consoleLog: [],
    networkLog: [],
    overlaps: [],
    ...overrides,
  };
}

/** 构造比对结果；默认刚好达到阈值边界（ratio=0.005） */
function visualDiff(overrides: Partial<VisualDiffSummary> = {}): VisualDiffSummary {
  return {
    status: 'compared',
    width: 1440,
    height: 900,
    diffPixels: 7200,
    ratio: 0.005,
    clusters: [{ bbox: { x: 24, y: 120, width: 640, height: 220 }, pixels: 7200, cropIndex: 0 }],
    threshold: 0.005,
    pixelTolerance: 16,
    baselineId: 'baseline-1',
    ...overrides,
  };
}

const visualIssues = (issues: RawIssue[]) => issues.filter((i) => i.type === 'visual-change');

describe('R9 视觉布局变化判定', () => {
  it('注册表包含 R9 且顺序在既有 8 条之后', () => {
    const ids = rules.map((r) => r.id);
    expect(ids).toContain('R9_visual_change');
    const r9Index = ids.indexOf('R9_visual_change');
    expect(r9Index).toBeGreaterThanOrEqual(8);
    // 后续新增规则（R10/R11）可排在 R9 之后，但 R9 仍须在既有 8 条之后
    expect(ids.slice(0, 8)).not.toContain('R9_visual_change');
  });

  it('差异占比恰好等于阈值即上报（边界含等号）', () => {
    const issues = visualIssues(
      runRules(
        ctx({
          visualDiff: visualDiff({
            ratio: 0.005,
            clusters: [{ bbox: { x: 0, y: 0, width: 80, height: 40 }, pixels: 100 }],
          }),
        }),
      ),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].ruleId).toBe('R9_visual_change');
  });

  it('占比与最大聚类均未达阈值时不上报', () => {
    const issues = runRules(
      ctx({
        visualDiff: visualDiff({
          ratio: 0.004,
          clusters: [{ bbox: { x: 0, y: 0, width: 80, height: 40 }, pixels: 299 }],
        }),
      }),
    );
    expect(visualIssues(issues)).toHaveLength(0);
  });

  it('最大聚类像素达阈值即上报（占比可低于阈值）', () => {
    const issues = visualIssues(
      runRules(
        ctx({
          visualDiff: visualDiff({
            ratio: 0.0002,
            diffPixels: 300,
            clusters: [{ bbox: { x: 10, y: 10, width: 20, height: 15 }, pixels: 300 }],
          }),
        }),
      ),
    );
    expect(issues).toHaveLength(1);
  });

  it('基线建立/跳过/零差异不产生视觉缺陷', () => {
    for (const diff of [
      visualDiff({ status: 'baseline_created', diffPixels: 0, ratio: 0, clusters: [] }),
      visualDiff({ status: 'skipped', reason: 'dimension_mismatch', diffPixels: 0, ratio: 0, clusters: [] }),
      visualDiff({ diffPixels: 0, ratio: 0, clusters: [] }),
      null,
      undefined,
    ]) {
      expect(visualIssues(runRules(ctx({ visualDiff: diff })))).toHaveLength(0);
    }
  });

  it('占比 >=5% 判高危，否则中危', () => {
    const high = visualIssues(runRules(ctx({ visualDiff: visualDiff({ ratio: 0.05 }) })));
    expect(high[0].severity).toBe('high');
    const medium = visualIssues(runRules(ctx({ visualDiff: visualDiff({ ratio: 0.049 }) })));
    expect(medium[0].severity).toBe('medium');
  });

  it('bbox 取最大聚类且保持原始像素坐标（不做网格对齐）', () => {
    // 研究结论：网格只用于连通性判定，bbox 必须用分量内差异像素收紧
    const clusters = [
      { bbox: { x: 7, y: 13, width: 33, height: 19 }, pixels: 400, cropIndex: 0 },
      { bbox: { x: 100, y: 200, width: 640, height: 220 }, pixels: 12000, cropIndex: 1 },
    ];
    const [issue] = visualIssues(runRules(ctx({ visualDiff: visualDiff({ ratio: 0.0123, clusters }) })));
    expect(issue.bbox).toEqual({ x: 100, y: 200, width: 640, height: 220 });
    const evidence = issue.evidence as Record<string, unknown>;
    const firstCluster = (evidence.clusters as { bbox: Record<string, number> }[])[0];
    expect(firstCluster.bbox).toEqual({ x: 100, y: 200, width: 640, height: 220 });
  });

  it('bbox 取最大聚类，证据字段完整且单条不超过 4KB', () => {
    const clusters = [
      { bbox: { x: 0, y: 0, width: 20, height: 10 }, pixels: 400, cropIndex: 0 },
      { bbox: { x: 100, y: 200, width: 640, height: 220 }, pixels: 12000, cropIndex: 1 },
      { bbox: { x: 300, y: 40, width: 60, height: 60 }, pixels: 800 },
      { bbox: { x: 700, y: 400, width: 120, height: 80 }, pixels: 500 },
      { bbox: { x: 900, y: 600, width: 40, height: 40 }, pixels: 300 },
    ];
    const [issue] = visualIssues(runRules(ctx({ visualDiff: visualDiff({ ratio: 0.0123, clusters }) })));
    expect(issue.bbox).toEqual({ x: 100, y: 200, width: 640, height: 220 });
    expect(issue.selector).toBe('');
    expect(issue.title).toBe('页面视觉布局变化');
    expect(issue.description).toContain('1.23%');

    const evidence = issue.evidence as Record<string, unknown>;
    expect(evidence.kind).toBe('visual-diff');
    expect(evidence.baselineId).toBe('baseline-1');
    expect(evidence.threshold).toBe(0.005);
    expect(evidence.pixelTolerance).toBe(16);
    expect(evidence.baselineWidth).toBe(1440);
    expect(evidence.baselineHeight).toBe(900);
    expect(Array.isArray(evidence.clusters)).toBe(true);
    expect((evidence.clusters as unknown[]).length).toBeLessThanOrEqual(5);
    expect(Buffer.byteLength(JSON.stringify(evidence), 'utf8')).toBeLessThanOrEqual(4096);
  });

  it('同页仅产生一条视觉缺陷（聚类合并到同一证据）', () => {
    const issues = visualIssues(
      runRules(
        ctx({
          visualDiff: visualDiff({
            // 同尺寸同像素的两处区域：去重键相同，只保留一条
            clusters: [
              { bbox: { x: 0, y: 0, width: 100, height: 100 }, pixels: 4000 },
              { bbox: { x: 0, y: 0, width: 100, height: 100 }, pixels: 4000 },
            ],
          }),
        }),
      ),
    );
    expect(issues).toHaveLength(1);
  });

  it('项目配置阈值参与判定', () => {
    const strict: VisualConfig = { enabled: true, threshold: 0.9, pixelTolerance: 16, minClusterPixels: 300 };
    expect(isVisualChangeDetected(visualDiff({ ratio: 0.2, clusters: [{ bbox: { x: 0, y: 0, width: 10, height: 10 }, pixels: 100 }] }), strict)).toBe(false);
    const loose: VisualConfig = { enabled: true, threshold: 0.005, pixelTolerance: 16, minClusterPixels: 300 };
    expect(isVisualChangeDetected(visualDiff({ ratio: 0.2 }), loose)).toBe(true);
  });
});

describe('R9 抑制与去重', () => {
  it('同页布局类静态规则命中时抑制视觉缺陷并记录来源', () => {
    const overflowDom = baseDom({
      scrollWidth: 1700,
      overflowElements: [{ tag: 'table', selector: '#orders-table', left: 0, right: 2600 }],
    });
    const target = visualDiff({ ratio: 0.3 });
    const raw = runRules(ctx({ domSummary: overflowDom, visualDiff: target }));
    expect(raw.some((i) => i.ruleId === 'R2_horizontal_overflow')).toBe(true);
    expect(visualIssues(raw)).toHaveLength(1);

    const result = applyVisualSuppression(raw, target);
    expect(visualIssues(result.issues)).toHaveLength(0);
    expect(result.issues.some((i) => i.ruleId === 'R2_horizontal_overflow')).toBe(true);
    expect(result.visualDiff?.suppressed).toBe(true);
    expect(result.visualDiff?.suppressedBy).toContain('R2_horizontal_overflow');
  });

  it('非布局类静态规则（Console 错误）不抑制视觉缺陷', () => {
    const consoleLog: ConsoleEntry[] = [{ type: 'error', text: 'TypeError: boom' }];
    const target = visualDiff({ ratio: 0.3 });
    const raw = runRules(ctx({ consoleLog, visualDiff: target }));
    const result = applyVisualSuppression(raw, target);
    expect(visualIssues(result.issues)).toHaveLength(1);
    expect(result.visualDiff?.suppressed).toBe(false);
    expect(result.suppressedBy).toHaveLength(0);
  });

  it('无静态异常时 suppressed 明确为 false（供验收核对零误报）', () => {
    const target = visualDiff({ status: 'baseline_created', diffPixels: 0, ratio: 0, clusters: [] });
    const result = applyVisualSuppression(runRules(ctx({ visualDiff: target })), target);
    expect(result.issues).toHaveLength(0);
    expect(result.visualDiff?.suppressed).toBe(false);
    expect(result.visualDiff?.suppressedBy).toBeUndefined();
  });

  it('无视觉比对结果时抑制逻辑不改变异常列表', () => {
    const raw = runRules(ctx({ domSummary: baseDom({ scrollWidth: 1700 }) }));
    const result = applyVisualSuppression(raw, null);
    expect(result.issues).toEqual(raw);
    expect(result.visualDiff).toBeNull();
  });
});

describe('人工覆盖基线的截图来源校验（T2 审查 P3）', () => {
  const baseUrl = 'http://127.0.0.1:18003';

  it('同页截图通过：同源同路径（含末尾斜杠差异）', () => {
    expect(isSameRouteSource(`${baseUrl}/layout`, baseUrl, '/layout')).toBe(true);
    expect(isSameRouteSource(`${baseUrl}/layout/`, baseUrl, '/layout')).toBe(true);
  });

  it('跨页截图拒绝：同源不同路径', () => {
    expect(isSameRouteSource(`${baseUrl}/settings`, baseUrl, '/layout')).toBe(false);
  });

  it('跨页截图拒绝：不同源（端口或主机不同）', () => {
    expect(isSameRouteSource('http://127.0.0.1:18004/layout', baseUrl, '/layout')).toBe(false);
  });
});
