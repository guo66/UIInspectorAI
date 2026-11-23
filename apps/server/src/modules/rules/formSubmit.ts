import type { InteractionStepLog, RawIssue } from '@uiai/shared';
import { RULE_IDS } from '@uiai/shared';
import type { Rule, RuleContext } from './types.js';

/**
 * R12 表单提交异常（设计 §5）。
 * 只消费提交步骤的事实记录：S1~S7 已由 interaction/submit.ts 归类，本规则做严重度映射与证据组装。
 * 不校验业务数据，不读响应体；单页最多 2 条。
 */

/** 单页最多上报条数（避免多个表单重复刷屏） */
const MAX_PER_PAGE = 2;

/** 上报与严重度映射：不在表内的 outcome（ok/error-shown/skipped/refused/unobservable）不产出缺陷 */
const OUTCOME_RULES: Partial<Record<string, { severity: 'high' | 'medium'; title: string; detail: string }>> = {
  'no-request': {
    severity: 'high',
    title: '提交未发出请求',
    detail: '提交窗口内未观察到新的 XHR/fetch 请求，提交表单可能未绑定到接口或事件被阻断。',
  },
  'no-response': {
    severity: 'high',
    title: '提交请求无响应',
    detail: '提交请求已发出但在窗口内未收到响应，接口可能挂起或超时未返回。',
  },
  'no-feedback': {
    severity: 'high',
    title: '提交后无成功反馈',
    detail: '提交请求返回 2xx，但页面没有出现任何可见反馈，用户无法判断是否提交成功。',
  },
  'error-no-feedback': {
    severity: 'high',
    title: '提交失败且无提示',
    detail: '提交请求返回非 2xx，且页面没有任何可见提示，用户无法感知失败原因。',
  },
  'request-failed': {
    severity: 'medium',
    title: '提交请求失败',
    detail: '提交请求在传输层失败（连接错误或被中断），请结合网络异常规则排查接口可用性。',
  },
};

/** 双保险：事实与结论矛盾时不报缺陷（避免脏日志放大误报） */
function factContradicts(entry: InteractionStepLog): boolean {
  const outcome = entry.outcome;
  if (outcome === 'no-request') {
    // 弱候选（仅同源 GET、无写方法请求）由采集层显式标注，此时“有网络活动但未发写请求”正是判定依据
    if (entry.reason === 'no-write-request') return false;
    // 已记录到请求或反馈说明“未发出请求”的结论不可信
    return Boolean(entry.request?.url) || Boolean(entry.signals?.networkSent);
  }
  if (outcome === 'no-response') {
    return entry.request?.status !== undefined;
  }
  if (outcome === 'no-feedback' || outcome === 'error-no-feedback') {
    return entry.feedback?.kind === 'success' || entry.feedback?.kind === 'error';
  }
  if (outcome === 'request-failed') {
    return !entry.request?.failure;
  }
  return false;
}

export const formSubmitRule: Rule = {
  id: RULE_IDS.formSubmit,
  name: '表单提交异常',
  detect(ctx: RuleContext): RawIssue[] {
    const log = ctx.interactions ?? [];
    const hits = log.filter(
      (entry) =>
        entry.type === 'submit' &&
        entry.outcome !== 'unobservable' &&
        OUTCOME_RULES[entry.outcome] !== undefined &&
        !factContradicts(entry),
    );

    return hits.slice(0, MAX_PER_PAGE).map((entry) => {
      const meta = OUTCOME_RULES[entry.outcome]!;
      const label = entry.label || entry.selector;
      const statusText = entry.request?.status !== undefined ? `，响应状态 ${entry.request.status}` : '';
      return {
        ruleId: RULE_IDS.formSubmit,
        type: 'form-submit',
        severity: meta.severity,
        title: `${meta.title}：${label}`,
        description:
          `在页面「${ctx.routeName ?? ctx.url}」提交「${label}」后判定为 ${entry.outcome}（${meta.title}）`
          + `${statusText}，耗时 ${entry.durationMs ?? 0}ms。${meta.detail}`,
        selector: entry.selector,
        elementText: entry.elementText,
        bbox: entry.bbox,
        evidence: {
          kind: 'form-submit',
          stepIndex: entry.stepIndex,
          stepType: entry.type,
          label: entry.label,
          routePath: entry.routePath,
          outcome: entry.outcome,
          pageUrl: ctx.url,
          submitEnabled: entry.submitEnabled ?? true,
          submitWindowMs: entry.submitWindowMs,
          durationMs: entry.durationMs,
          // 只保留请求元数据与反馈样本，不保存响应体（证据 ≤4KB）
          request: entry.request
            ? {
                url: entry.request.url,
                method: entry.request.method,
                status: entry.request.status,
                durationMs: entry.request.durationMs,
                failure: entry.request.failure,
              }
            : undefined,
          feedback: entry.feedback
            ? { kind: entry.feedback.kind, explicitError: entry.feedback.explicitError, text: entry.feedback.text?.slice(0, 200) }
            : undefined,
          signals: entry.signals,
          elementText: entry.elementText?.slice(0, 120),
        },
      };
    });
  },
};
