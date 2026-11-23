import type { RawIssue } from '@uiai/shared';
import { RULE_IDS } from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';
import { THRESHOLDS } from './types.js';

/** 单页最多上报的点击无响应条数（避免同一页面多个步骤重复刷屏） */
const MAX_PER_PAGE = 3;

/**
 * R10 点击无响应。
 * 输入为交互执行器产出的步骤记录：只有 click 步骤且四类信号全无（outcome=no-response）才产出缺陷。
 * 步骤被安全门跳过/拒绝（skipped/refused）一律不报缺陷，原因见 interaction_log。
 */
export const clickNoResponseRule: Rule = {
  id: RULE_IDS.clickNoResponse,
  name: '点击无响应',
  detect(ctx: RuleContext): RawIssue[] {
    const log = ctx.interactions ?? [];
    // 双保险：即使 outcome 被写成 no-response，只要任一信号为真也不报缺陷
    const hasSignal = (entry: { signals?: { domChanged: boolean; networkSent: boolean; routeChanged: boolean; visibleFeedback: boolean } }) =>
      Boolean(
        entry.signals &&
          (entry.signals.domChanged ||
            entry.signals.networkSent ||
            entry.signals.routeChanged ||
            entry.signals.visibleFeedback),
      );
    const hits = log.filter(
      (entry) => entry.type === 'click' && entry.outcome === 'no-response' && !hasSignal(entry),
    );
    return hits.slice(0, Math.min(MAX_PER_PAGE, THRESHOLDS.maxPerRule)).map((entry) => {
      const label = entry.label || entry.selector;
      const timeoutMs = entry.timeoutMs ?? 0;
      return {
        ruleId: RULE_IDS.clickNoResponse,
        type: 'click-no-response',
        severity: 'high',
        title: `点击无响应：${label}`,
        description:
          `在页面「${ctx.routeName ?? ctx.url}」点击「${label}」后 ${timeoutMs}ms 内未检测到 DOM 变化、` +
          '网络请求、路由变化或可见反馈，事件可能未绑定或被其他逻辑阻断。',
        selector: entry.selector,
        elementText: entry.elementText,
        bbox: entry.bbox,
        evidence: {
          kind: 'interaction',
          stepIndex: entry.stepIndex,
          stepType: entry.type,
          label: entry.label,
          routePath: entry.routePath,
          outcome: entry.outcome,
          signals: entry.signals ?? {
            domChanged: false,
            networkSent: false,
            routeChanged: false,
            visibleFeedback: false,
          },
          durationMs: entry.durationMs,
          timeoutMs,
          expect: entry.expect,
          elementText: entry.elementText?.slice(0, 120),
          url: ctx.url,
        },
      };
    });
  },
};
