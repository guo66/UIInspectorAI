import { ISSUE_TYPE_LABELS, RULE_IDS } from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';
import { THRESHOLDS } from './types.js';

/**
 * R5 元素遮挡 / 重叠。
 * 采集阶段用 elementsFromPoint 取堆叠序，只把"文字内容被定位浮层压住"的情况报出；
 * 一律 medium 且置信度偏低（由 AI 二次复核），避免误报成高危。
 *
 * 重要排除项：
 * - **所有通知/弹出类浮层**（模态框、抽屉、通知栏、toast、气泡、下拉、侧栏）覆盖页面内容
 *   都属于系统预期交互，不算缺陷 —— 真实系统上曾因此把"请刷新后重试"弹窗误报为遮挡；
 * - **表格布局内的重叠**（表体滚动、固定列/表头压住单元格，表格自带滚动条可查）属正常表现。
 */
export const elementOverlapRule: Rule = {
  id: RULE_IDS.elementOverlap,
  name: ISSUE_TYPE_LABELS.overlap,
  detect(ctx: RuleContext) {
    const genuine = ctx.overlaps.filter((item) => !item.coveringKind && !item.tableLayout);
    if (genuine.length === 0) return [];

    return genuine.slice(0, THRESHOLDS.maxPerRule).map((item) => ({
      ruleId: RULE_IDS.elementOverlap,
      type: 'overlap' as const,
      severity: 'medium' as const,
      title: '元素被浮层遮挡，内容不可读',
      description: `元素「${item.text.slice(0, 40)}」被 ${item.coveredBy.tag}${item.coveredBy.selector ? `（${item.coveredBy.selector}）` : ''} 遮挡，用户无法阅读该区域文字。`,
      selector: item.selector,
      elementTag: item.tag,
      elementText: item.text,
      bbox: item.bbox,
      evidence: {
        coveredElement: { selector: item.selector, tag: item.tag, text: item.text },
        coveringElement: item.coveredBy,
        detection: 'elementsFromPoint 堆叠序',
        confidence: 0.6,
      },
    }));
  },
};
