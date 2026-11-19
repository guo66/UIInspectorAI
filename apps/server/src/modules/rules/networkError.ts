import { ISSUE_TYPE_LABELS, RULE_IDS } from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';

/** 页面跳转导致的中断不是缺陷，必须排除（实测踩过：登录后跳转使 fetch 报 ERR_ABORTED） */
const IGNORED_FAILURES = /ERR_ABORTED/i;
const API_RESOURCE_TYPES = new Set(['fetch', 'xhr']);

/**
 * R8 接口请求失败 / HTTP 5xx。
 * 同类问题聚合成一条，避免一个页面几十个请求失败刷屏。
 */
export const networkErrorRule: Rule = {
  id: RULE_IDS.networkError,
  name: ISSUE_TYPE_LABELS['network-error'],
  detect(ctx: RuleContext) {
    const serverErrors = ctx.networkLog.filter((entry) => (entry.status ?? 0) >= 500);
    const apiErrors = ctx.networkLog.filter(
      (entry) =>
        API_RESOURCE_TYPES.has(entry.resourceType ?? '') && (entry.status ?? 0) >= 400 && (entry.status ?? 0) < 500,
    );
    const failed = ctx.networkLog.filter((entry) => entry.failure && !IGNORED_FAILURES.test(entry.failure));

    const issues = [];

    if (serverErrors.length > 0) {
      issues.push({
        ruleId: RULE_IDS.networkError,
        type: 'network-error' as const,
        severity: 'high' as const,
        title: `接口返回 ${serverErrors.length} 个 5xx 错误`,
        description: `首个异常接口：${serverErrors[0].method ?? 'GET'} ${serverErrors[0].url} → ${serverErrors[0].status}`,
        evidence: {
          kind: '5xx',
          count: serverErrors.length,
          entries: serverErrors.slice(0, 10),
        },
      });
    }

    if (apiErrors.length > 0) {
      issues.push({
        ruleId: RULE_IDS.networkError,
        type: 'network-error' as const,
        severity: 'medium' as const,
        title: `接口返回 ${apiErrors.length} 个 4xx 错误`,
        description: `首个异常接口：${apiErrors[0].method ?? 'GET'} ${apiErrors[0].url} → ${apiErrors[0].status}`,
        evidence: {
          kind: '4xx',
          count: apiErrors.length,
          entries: apiErrors.slice(0, 10),
        },
      });
    }

    if (failed.length > 0) {
      issues.push({
        ruleId: RULE_IDS.networkError,
        type: 'network-error' as const,
        severity: 'medium' as const,
        title: `请求失败 ${failed.length} 个（连接层错误）`,
        description: `首个失败请求：${failed[0].url}（${failed[0].failure}）`,
        evidence: {
          kind: 'request-failed',
          count: failed.length,
          entries: failed.slice(0, 10),
        },
      });
    }

    return issues;
  },
};
