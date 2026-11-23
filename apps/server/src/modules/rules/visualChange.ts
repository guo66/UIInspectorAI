import {
  DEFAULT_VISUAL_CONFIG,
  ISSUE_TYPE_LABELS,
  RULE_IDS,
  type RawIssue,
  type VisualConfig,
  type VisualDiffSummary,
} from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';

/** 占比达到该值时判为高危 */
const HIGH_SEVERITY_RATIO = 0.05;
/** 单条证据上限（字节），超出时裁剪聚类明细 */
const MAX_EVIDENCE_BYTES = 4096;
/** 证据中保留的聚类数量上限 */
const MAX_EVIDENCE_CLUSTERS = 5;

/**
 * 布局类静态规则：同页命中时视觉结论让位于确定性规则，避免同一根因重复上报。
 * 白屏、水平溢出、主内容区、超出视口、元素遮挡覆盖了“页面渲染结果”层面的布局缺陷。
 */
export const LAYOUT_RULE_IDS = [
  RULE_IDS.blankScreen,
  RULE_IDS.horizontalOverflow,
  RULE_IDS.mainAreaSize,
  RULE_IDS.elementOutOfViewport,
  RULE_IDS.elementOverlap,
] as const;

const LAYOUT_RULE_ID_SET = new Set<string>(LAYOUT_RULE_IDS);

/** 差异是否达到上报条件：占比达阈值，或最大聚类差异像素达阈值 */
export function isVisualChangeDetected(
  diff: VisualDiffSummary | null | undefined,
  config: VisualConfig = DEFAULT_VISUAL_CONFIG,
): boolean {
  if (!diff || diff.status !== 'compared' || diff.diffPixels <= 0) return false;
  let maxClusterPixels = 0;
  for (const cluster of diff.clusters) {
    if (cluster.pixels > maxClusterPixels) maxClusterPixels = cluster.pixels;
  }
  return diff.ratio >= config.threshold || maxClusterPixels >= config.minClusterPixels;
}

function buildEvidence(
  diff: VisualDiffSummary,
  clusters: VisualDiffSummary['clusters'],
): Record<string, unknown> {
  const evidence: Record<string, unknown> = {
    kind: 'visual-diff',
    ...(diff.baselineId ? { baselineId: diff.baselineId } : {}),
    ratio: Number(diff.ratio.toFixed(6)),
    diffPixels: diff.diffPixels,
    clusters: clusters.map((cluster) => ({
      bbox: cluster.bbox,
      pixels: cluster.pixels,
      ...(cluster.cropIndex !== undefined ? { cropIndex: cluster.cropIndex } : {}),
    })),
    threshold: diff.threshold,
    pixelTolerance: diff.pixelTolerance,
    baselineWidth: diff.width,
    baselineHeight: diff.height,
  };
  // 证据必须控制在 4KB 内（issues.evidence 单条上限由本规则自行保证）
  while (clusters.length > 1 && Buffer.byteLength(JSON.stringify(evidence), 'utf8') > MAX_EVIDENCE_BYTES) {
    clusters = clusters.slice(0, clusters.length - 1);
    evidence.clusters = clusters.map((cluster) => ({
      bbox: cluster.bbox,
      pixels: cluster.pixels,
      ...(cluster.cropIndex !== undefined ? { cropIndex: cluster.cropIndex } : {}),
    }));
  }
  return evidence;
}

/**
 * R9 页面视觉布局变化：与基线截图存在超出阈值的像素差异。
 * 输入为采集阶段产出的测量结果，本规则只做阈值判定与证据组装，不访问浏览器与数据库。
 */
export const visualChangeRule: Rule = {
  id: RULE_IDS.visualChange,
  name: ISSUE_TYPE_LABELS['visual-change'],
  detect(ctx: RuleContext) {
    const diff = ctx.visualDiff;
    const config = ctx.visualConfig ?? DEFAULT_VISUAL_CONFIG;
    if (!isVisualChangeDetected(diff, config) || !diff) return [];

    const sorted = [...diff.clusters].sort((a, b) => b.pixels - a.pixels);
    const largest = sorted[0];
    const severity = diff.ratio >= HIGH_SEVERITY_RATIO ? 'high' : 'medium';
    const evidence = buildEvidence(diff, sorted.slice(0, MAX_EVIDENCE_CLUSTERS));

    return [
      {
        ruleId: RULE_IDS.visualChange,
        type: 'visual-change',
        severity,
        title: '页面视觉布局变化',
        description:
          `页面与基线截图存在视觉差异：差异像素占比 ${(diff.ratio * 100).toFixed(2)}%，`
          + `共 ${sorted.length} 处差异区域，最大区域 ${largest.bbox.width}×${largest.bbox.height}`
          + `（x=${largest.bbox.x}, y=${largest.bbox.y}）。`,
        selector: '',
        bbox: largest.bbox,
        evidence,
      },
    ];
  },
};

export interface VisualSuppressionResult {
  issues: RawIssue[];
  /** 已在 visualDiff 上写入 suppressed 标记 */
  visualDiff: VisualDiffSummary | null;
  suppressedBy: string[];
}

/**
 * 视觉结论抑制：同页已由布局类静态规则报出缺陷时，R9 不产出缺陷，
 * 并在 visual_diff 记录 suppressed/suppressedBy，使报告与验证可核对去重口径。
 * 即使本次像素差异未达阈值也记录抑制来源，表示该页视觉结论并不独立成立。
 */
export function applyVisualSuppression(
  issues: RawIssue[],
  diff: VisualDiffSummary | null,
): VisualSuppressionResult {
  if (!diff) return { issues, visualDiff: null, suppressedBy: [] };

  const hit = new Set(issues.map((issue) => issue.ruleId).filter((ruleId) => LAYOUT_RULE_ID_SET.has(ruleId)));
  if (hit.size === 0) {
    return { issues, visualDiff: { ...diff, suppressed: false }, suppressedBy: [] };
  }

  const suppressedBy = LAYOUT_RULE_IDS.filter((ruleId) => hit.has(ruleId));
  return {
    issues: issues.filter((issue) => issue.ruleId !== RULE_IDS.visualChange),
    visualDiff: { ...diff, suppressed: true, suppressedBy },
    suppressedBy,
  };
}
