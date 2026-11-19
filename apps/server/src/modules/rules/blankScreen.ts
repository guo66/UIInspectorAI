import { ISSUE_TYPE_LABELS, RULE_IDS } from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';
import { THRESHOLDS } from './types.js';

/**
 * R1 白屏 / 主体内容缺失。
 * 只有"正文几乎没有文字 + 可见块级元素极少"才判定，避免把加载骨架屏误判为白屏。
 */
export const blankScreenRule: Rule = {
  id: RULE_IDS.blankScreen,
  name: ISSUE_TYPE_LABELS.blank,
  detect(ctx: RuleContext) {
    const dom = ctx.domSummary;
    const isEmpty =
      dom.bodyTextLen < THRESHOLDS.blankBodyTextLen && dom.visibleBlockCount < THRESHOLDS.blankVisibleBlocks;

    if (!isEmpty) return [];

    return [
      {
        ruleId: RULE_IDS.blankScreen,
        type: 'blank',
        severity: 'high',
        title: '页面疑似白屏或主体内容缺失',
        description: `页面正文仅 ${dom.bodyTextLen} 个字符、可见块级元素 ${dom.visibleBlockCount} 个，主体内容未渲染。`,
        elementTag: 'body',
        selector: 'body',
        evidence: {
          bodyTextLen: dom.bodyTextLen,
          visibleBlockCount: dom.visibleBlockCount,
          nodeCount: dom.nodeCount,
          htmlLen: dom.htmlLen,
          bodyTextSample: dom.bodyTextSample,
          title: dom.title,
        },
      },
    ];
  },
};
