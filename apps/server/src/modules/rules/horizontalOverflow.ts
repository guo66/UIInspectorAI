import { ISSUE_TYPE_LABELS, RULE_IDS } from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';
import { THRESHOLDS } from './types.js';

/**
 * R2 页面水平溢出：文档滚动宽度超过视口宽度。
 * 只报页面级结论，具体越界元素作为证据；元素级裁切场景由 R4 负责，避免重复上报。
 */
export const horizontalOverflowRule: Rule = {
  id: RULE_IDS.horizontalOverflow,
  name: ISSUE_TYPE_LABELS.overflow,
  detect(ctx: RuleContext) {
    const dom = ctx.domSummary;
    const overflow = dom.scrollWidth - dom.clientWidth;
    if (overflow <= THRESHOLDS.overflowTolerance) return [];

    const widest = [...dom.overflowElements].sort((a, b) => b.right - a.right)[0];
    const severity = overflow > THRESHOLDS.overflowHighPx ? 'high' : 'medium';

    return [
      {
        ruleId: RULE_IDS.horizontalOverflow,
        type: 'overflow',
        severity,
        title: `页面出现水平溢出（超出 ${Math.round(overflow)}px）`,
        description: `页面内容宽度 ${dom.scrollWidth}px 超过视口宽度 ${dom.clientWidth}px，用户需要横向滚动才能看到完整内容。`,
        selector: widest?.selector,
        elementTag: widest?.tag,
        evidence: {
          scrollWidth: dom.scrollWidth,
          clientWidth: dom.clientWidth,
          overflowPx: Math.round(overflow),
          overflowElements: dom.overflowElements.slice(0, 5),
        },
      },
    ];
  },
};
