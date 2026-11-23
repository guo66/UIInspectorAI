import { describe, expect, it } from 'vitest';
import type { ConsoleEntry, DomSummary, InteractionStepLog, RawIssue } from '@uiai/shared';
import { classifySubmit } from '../src/modules/interaction/submit.js';
import { runRules, rules } from '../src/modules/rules/index.js';
import type { RuleContext } from '../src/modules/rules/types.js';

/** 正常页面基线：除提交规则外任何规则都不应在这里报警 */
function baseDom(overrides: Partial<DomSummary> = {}): DomSummary {
  return {
    title: '提交页',
    htmlLen: 6000,
    nodeCount: 80,
    visibleBlockCount: 10,
    bodyTextLen: 400,
    bodyTextSample: '正常页面内容',
    scrollWidth: 1440,
    clientWidth: 1440,
    scrollHeight: 1200,
    clientHeight: 900,
    brokenImages: [],
    overflowElements: [],
    mainArea: { selector: 'main', width: 1200, height: 700 },
    ...overrides,
  };
}

function ctx(overrides: Partial<RuleContext> = {}): RuleContext {
  return {
    url: 'http://127.0.0.1:18003/submit-broken',
    routeName: '提交异常',
    viewport: { width: 1440, height: 900 },
    loadMs: 300,
    domSummary: baseDom(),
    consoleLog: [] as ConsoleEntry[],
    networkLog: [],
    overlaps: [],
    ...overrides,
  };
}

/** 构造提交步骤日志 */
function submitLog(overrides: Partial<InteractionStepLog> = {}): InteractionStepLog {
  return {
    stepIndex: 0,
    type: 'submit',
    selector: '#submit-dead',
    routePath: '/submit-broken',
    outcome: 'no-request',
    submitEnabled: true,
    submitWindowMs: 5000,
    durationMs: 5010,
    ...overrides,
  };
}

const submitIssues = (issues: RawIssue[]) => issues.filter((i) => i.type === 'form-submit');

describe('S1~S7 分类矩阵', () => {
  const feedbackNone = { kind: 'none' as const };

  it('S1 无新请求 → no-request', () => {
    expect(classifySubmit({ requestSent: false, visibleFeedback: false, feedback: feedbackNone })).toMatchObject({
      outcome: 'no-request',
      rule: 'S1',
    });
  });

  it('S2 请求已发出未响应 → no-response', () => {
    expect(
      classifySubmit({
        requestSent: true,
        request: { url: '/api/submit-hang', method: 'POST' },
        visibleFeedback: false,
        feedback: feedbackNone,
      }),
    ).toMatchObject({ outcome: 'no-response', rule: 'S2' });
  });

  it('S3 响应 2xx 但无反馈 → no-feedback', () => {
    expect(
      classifySubmit({
        requestSent: true,
        request: { url: '/api/submit-ok', method: 'POST', status: 200 },
        visibleFeedback: false,
        feedback: feedbackNone,
      }),
    ).toMatchObject({ outcome: 'no-feedback', rule: 'S3' });
  });

  it('S4 响应非 2xx 且有明确错误提示 → error-shown（不报缺陷）', () => {
    expect(
      classifySubmit({
        requestSent: true,
        request: { url: '/api/submit-invalid', method: 'POST', status: 400 },
        visibleFeedback: true,
        feedback: { kind: 'error', explicitError: true, text: '提交失败：金额不能为空' },
      }),
    ).toMatchObject({ outcome: 'error-shown', rule: 'S4' });
  });

  it('S4 非 2xx 仅有可见反馈但无错误关键词 → 仍按 error-shown（保守不误报）', () => {
    expect(
      classifySubmit({
        requestSent: true,
        request: { url: '/api/submit-invalid', method: 'POST', status: 400 },
        visibleFeedback: true,
        feedback: { kind: 'success', text: '已处理' },
      }),
    ).toMatchObject({ outcome: 'error-shown', rule: 'S4' });
  });

  it('S5 响应非 2xx 且无任何反馈 → error-no-feedback', () => {
    expect(
      classifySubmit({
        requestSent: true,
        request: { url: '/api/submit-invalid', method: 'POST', status: 500 },
        visibleFeedback: false,
        feedback: feedbackNone,
      }),
    ).toMatchObject({ outcome: 'error-no-feedback', rule: 'S5' });
  });

  it('S6 响应 2xx 且有可见反馈 → ok', () => {
    expect(
      classifySubmit({
        requestSent: true,
        request: { url: '/api/submit-ok', method: 'POST', status: 200 },
        visibleFeedback: true,
        feedback: { kind: 'success', text: '保存成功' },
      }),
    ).toMatchObject({ outcome: 'ok', rule: 'S6' });
  });

  it('S7 请求失败 → request-failed', () => {
    expect(
      classifySubmit({
        requestSent: true,
        request: { url: '/api/submit-ok', method: 'POST', failure: 'net::ERR_CONNECTION_RESET' },
        visibleFeedback: false,
        feedback: feedbackNone,
      }),
    ).toMatchObject({ outcome: 'request-failed', rule: 'S7' });
  });
});

describe('R12 表单提交规则', () => {
  it('注册表包含 R12', () => {
    expect(rules.map((r) => r.id)).toContain('R12_form_submit');
  });

  it('S1/S2/S3/S5 各产出一条 form-submit 且严重度为 high', () => {
    const cases: [InteractionStepLog, string][] = [
      [submitLog({ outcome: 'no-request' }), 'no-request'],
      [submitLog({ outcome: 'no-response', request: { url: '/api/submit-hang', method: 'POST' } }), 'no-response'],
      [submitLog({ outcome: 'no-feedback', request: { url: '/api/submit-ok', method: 'POST', status: 200 } }), 'no-feedback'],
      [submitLog({ outcome: 'error-no-feedback', request: { url: '/api/submit-invalid', method: 'POST', status: 500 } }), 'error-no-feedback'],
    ];
    for (const [entry, outcome] of cases) {
      const issues = submitIssues(runRules(ctx({ interactions: [entry] })));
      expect(issues).toHaveLength(1);
      expect(issues[0].severity).toBe('high');
      expect((issues[0].evidence as Record<string, unknown>).outcome).toBe(outcome);
    }
  });

  it('S7 request-failed 为 medium', () => {
    const issues = submitIssues(
      runRules(
        ctx({
          interactions: [
            submitLog({ outcome: 'request-failed', request: { url: '/api/submit-ok', failure: 'net::ERR_RESET' } }),
          ],
        }),
      ),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('medium');
    expect(issues[0].title).toContain('提交请求失败');
  });

  it('ok / error-shown / skipped 不产出缺陷', () => {
    const interactions: InteractionStepLog[] = [
      submitLog({ outcome: 'ok', request: { url: '/api/submit-ok', method: 'POST', status: 200 }, feedback: { kind: 'success', text: '保存成功' } }),
      submitLog({ outcome: 'error-shown', request: { url: '/api/submit-invalid', status: 400 }, feedback: { kind: 'error', text: '提交失败' } }),
      submitLog({ stepIndex: 2, outcome: 'skipped', reason: 'submit_disabled' }),
    ];
    expect(submitIssues(runRules(ctx({ interactions })))).toHaveLength(0);
  });

  it('点击步骤结论不进入 R12（仅 type=submit）', () => {
    const clickNoResponse: InteractionStepLog = {
      stepIndex: 0,
      type: 'click',
      selector: '#btn-dead',
      routePath: '/no-response',
      outcome: 'no-response',
      signals: { domChanged: false, networkSent: false, routeChanged: false, visibleFeedback: false },
    };
    const issues = submitIssues(runRules(ctx({ interactions: [clickNoResponse] })));
    expect(issues).toHaveLength(0);
  });

  it('事实与结论矛盾时不报缺陷（双保险）', () => {
    // no-request 但记录到请求
    expect(
      submitIssues(runRules(ctx({ interactions: [submitLog({ outcome: 'no-request', request: { url: '/api/submit-ok' } })] }))),
    ).toHaveLength(0);
    // no-feedback 但有 success 反馈
    expect(
      submitIssues(
        runRules(
          ctx({
            interactions: [
              submitLog({ outcome: 'no-feedback', request: { url: '/api/submit-ok', status: 200 }, feedback: { kind: 'success', text: '保存成功' } }),
            ],
          }),
        ),
      ),
    ).toHaveLength(0);
    // no-response 但已有响应状态
    expect(
      submitIssues(
        runRules(ctx({ interactions: [submitLog({ outcome: 'no-response', request: { url: '/api/submit-ok', status: 200 } })] })),
      ),
    ).toHaveLength(0);
  });

  it('单页最多 2 条', () => {
    const interactions = [
      submitLog({ stepIndex: 0, selector: '#a', outcome: 'no-request' }),
      submitLog({ stepIndex: 1, selector: '#b', outcome: 'no-request' }),
      submitLog({ stepIndex: 2, selector: '#c', outcome: 'no-request' }),
    ];
    expect(submitIssues(runRules(ctx({ interactions })))).toHaveLength(2);
  });

  it('证据字段完整且不含响应体，单条不超过 4KB', () => {
    const issues = submitIssues(
      runRules(
        ctx({
          interactions: [
            submitLog({
              outcome: 'error-no-feedback',
              label: '提交订单',
              selector: '#submit-error',
              elementText: '提交订单',
              bbox: { x: 24, y: 200, width: 96, height: 32 },
              request: { url: '/api/submit-invalid', method: 'POST', status: 500, durationMs: 120 },
              feedback: { kind: 'none' },
            }),
          ],
        }),
      ),
    );
    const evidence = issues[0].evidence as Record<string, unknown>;
    expect(evidence.kind).toBe('form-submit');
    expect(evidence.outcome).toBe('error-no-feedback');
    expect(evidence.submitEnabled).toBe(true);
    expect(evidence.submitWindowMs).toBe(5000);
    expect(evidence.request).toMatchObject({ url: '/api/submit-invalid', method: 'POST', status: 500 });
    expect(evidence.pageUrl).toBe('http://127.0.0.1:18003/submit-broken');
    expect(JSON.stringify(evidence)).not.toContain('bodyText');
    expect(Buffer.byteLength(JSON.stringify(evidence), 'utf8')).toBeLessThanOrEqual(4096);
    expect(issues[0].bbox).toEqual({ x: 24, y: 200, width: 96, height: 32 });
    expect(issues[0].selector).toBe('#submit-error');
  });
});
