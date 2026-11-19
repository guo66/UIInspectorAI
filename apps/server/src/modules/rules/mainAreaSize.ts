import { ISSUE_TYPE_LABELS, RULE_IDS } from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';
import { THRESHOLDS } from './types.js';

/**
 * R3 主内容区尺寸异常：高度过小或宽度占比过低。
 * 未识别到主内容区时不判定（交给 R1 白屏规则），避免重复。
 */
export const mainAreaSizeRule: Rule = {
  id: RULE_IDS.mainAreaSize,
  name: ISSUE_TYPE_LABELS['main-area'],
  detect(ctx: RuleContext) {
    const area = ctx.domSummary.mainArea;
    if (!area) return [];

    const tooShort = area.height < THRESHOLDS.mainAreaMinHeight;
    const tooNarrow = area.width < ctx.domSummary.clientWidth * THRESHOLDS.mainAreaMinWidthRatio;
    if (!tooShort && !tooNarrow) return [];

    const reasons: string[] = [];
    if (tooShort) reasons.push(`高度仅 ${area.height}px`);
    if (tooNarrow) reasons.push(`宽度仅 ${area.width}px（视口 ${ctx.domSummary.clientWidth}px）`);

    return [
      {
        ruleId: RULE_IDS.mainAreaSize,
        type: 'main-area',
        severity: 'medium',
        title: '主内容区域尺寸异常',
        description: `主内容区（${area.selector ?? '自动识别'}）${reasons.join('，')}，可能导致内容展示不完整或页面塌陷。`,
        selector: area.selector,
        elementTag: 'main',
        evidence: { mainArea: area, viewportWidth: ctx.domSummary.clientWidth },
      },
    ];
  },
};
