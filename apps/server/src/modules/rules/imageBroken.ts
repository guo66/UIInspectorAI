import { ISSUE_TYPE_LABELS, RULE_IDS } from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';
import { THRESHOLDS } from './types.js';

/** R6 图片加载失败：img 已完成加载但 naturalWidth 为 0 */
export const imageBrokenRule: Rule = {
  id: RULE_IDS.imageBroken,
  name: ISSUE_TYPE_LABELS['image-broken'],
  detect(ctx: RuleContext) {
    const broken = ctx.domSummary.brokenImages;
    if (broken.length === 0) return [];

    return broken.slice(0, THRESHOLDS.maxPerRule).map((src) => ({
      ruleId: RULE_IDS.imageBroken,
      type: 'image-broken' as const,
      severity: 'medium' as const,
      title: '图片加载失败',
      description: `图片 ${src} 已结束加载但未能渲染（naturalWidth=0），页面将出现空白占位。`,
      elementTag: 'img',
      selector: `img[src="${src}"]`,
      evidence: { src, brokenCount: broken.length, allBroken: broken.slice(0, 10) },
    }));
  },
};
