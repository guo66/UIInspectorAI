import type { RawIssue } from '@uiai/shared';
import { logger } from '../../lib/logger.js';
import { blankScreenRule } from './blankScreen.js';
import { consoleErrorRule } from './consoleError.js';
import { elementOutOfViewportRule } from './elementOutOfViewport.js';
import { elementOverlapRule } from './elementOverlap.js';
import { horizontalOverflowRule } from './horizontalOverflow.js';
import { imageBrokenRule } from './imageBroken.js';
import { mainAreaSizeRule } from './mainAreaSize.js';
import { networkErrorRule } from './networkError.js';
import { apiStructureRule } from './apiStructure.js';
import { visualChangeRule } from './visualChange.js';
import { clickNoResponseRule } from './clickNoResponse.js';
import { formSubmitRule } from './formSubmit.js';
import type { Rule, RuleContext } from './types.js';

/** 规则注册表：新增规则只需在此追加，执行器与 API 无需改动 */
export const rules: readonly Rule[] = [
  blankScreenRule,
  horizontalOverflowRule,
  mainAreaSizeRule,
  elementOutOfViewportRule,
  elementOverlapRule,
  imageBrokenRule,
  consoleErrorRule,
  networkErrorRule,
  apiStructureRule,
  visualChangeRule,
  clickNoResponseRule,
  formSubmitRule,
];

export type { Rule, RuleContext } from './types.js';
export { THRESHOLDS } from './types.js';
export { applyVisualSuppression, LAYOUT_RULE_IDS, isVisualChangeDetected } from './visualChange.js';

/** 去重键：同一规则 + 同一元素/标题只保留一条 */
function issueKey(issue: RawIssue): string {
  return [issue.ruleId, issue.selector ?? '', issue.title, issue.evidence?.kind ?? ''].join('|');
}

/**
 * 执行全部规则。
 * - 单条规则抛错会被隔离，不影响其他规则与巡检主流程
 * - 结果按规则顺序返回并去重
 */
export function runRules(ctx: RuleContext): RawIssue[] {
  const issues: RawIssue[] = [];

  for (const rule of rules) {
    try {
      issues.push(...rule.detect(ctx));
    } catch (err) {
      logger.error({ err, ruleId: rule.id, url: ctx.url }, '规则执行异常，已跳过该规则');
    }
  }

  const seen = new Set<string>();
  return issues.filter((issue) => {
    const key = issueKey(issue);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
