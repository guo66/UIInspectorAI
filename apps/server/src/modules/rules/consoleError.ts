import { ISSUE_TYPE_LABELS, RULE_IDS } from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';

const RESOURCE_ERROR_PATTERN = /^Failed to load resource/i;

/**
 * R7 Console 运行时错误。
 * 资源加载失败会被 Console 重复记一次（"Failed to load resource"），这类归 R8 统一上报，
 * 本规则只保留真正的 JS 运行时异常，避免同一问题被计两次。
 */
export const consoleErrorRule: Rule = {
  id: RULE_IDS.consoleError,
  name: ISSUE_TYPE_LABELS['console-error'],
  detect(ctx: RuleContext) {
    const errors = ctx.consoleLog.filter(
      (entry) => (entry.type === 'error' || entry.type === 'pageerror') && !RESOURCE_ERROR_PATTERN.test(entry.text),
    );
    if (errors.length === 0) return [];

    const hasPageError = errors.some((entry) => entry.type === 'pageerror');
    const first = errors[0];

    return [
      {
        ruleId: RULE_IDS.consoleError,
        type: 'console-error',
        severity: hasPageError ? 'high' : 'medium',
        title: `页面出现 ${errors.length} 处 Console 错误`,
        description: `首个错误：${first.text.slice(0, 200)}`,
        evidence: {
          count: errors.length,
          hasPageError,
          errors: errors.slice(0, 10).map((e) => ({
            type: e.type,
            text: e.text.slice(0, 500),
            url: e.url,
            line: e.line,
          })),
        },
      },
    ];
  },
};
