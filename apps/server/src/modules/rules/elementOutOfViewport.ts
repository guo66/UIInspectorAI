import { ISSUE_TYPE_LABELS, RULE_IDS } from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';
import { THRESHOLDS } from './types.js';

/**
 * R4 元素超出视口（被裁切）。
 * 与 R2 的分工：R2 负责"页面整体出现横向滚动"，R4 负责"父容器 overflow 裁掉了元素"
 * —— 此时文档 scrollWidth 未变，但元素 rect 已超出视口。
 */
export const elementOutOfViewportRule: Rule = {
  id: RULE_IDS.elementOutOfViewport,
  name: ISSUE_TYPE_LABELS['out-of-viewport'],
  detect(ctx: RuleContext) {
    const dom = ctx.domSummary;

    // 页面本身已横向滚动时，问题归 R2，这里不再重复上报
    if (dom.scrollWidth - dom.clientWidth > THRESHOLDS.overflowTolerance) return [];

    const clipped = dom.overflowElements.filter(
      (el) => el.right > dom.clientWidth + THRESHOLDS.outOfViewportTolerance || el.left < -THRESHOLDS.outOfViewportTolerance,
    );
    if (clipped.length === 0) return [];

    return clipped.slice(0, THRESHOLDS.maxPerRule).map((el) => ({
      ruleId: RULE_IDS.elementOutOfViewport,
      type: 'out-of-viewport' as const,
      severity: 'medium' as const,
      title: `元素超出视口范围被裁切（${el.tag}${el.id ? '#' + el.id : ''}）`,
      description: `元素水平范围 ${el.left}~${el.right}px 超出视口宽度 ${dom.clientWidth}px，超出部分被父容器裁切，用户无法看到完整内容。`,
      selector: el.selector,
      elementTag: el.tag,
      bbox: {
        x: el.left,
        y: 0,
        width: Math.max(el.right - el.left, 0),
        height: 0,
      },
      evidence: { element: el, clientWidth: dom.clientWidth, scrollWidth: dom.scrollWidth },
    }));
  },
};
