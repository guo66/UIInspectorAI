import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ConsoleEntry, DomSummary, InteractionStepLog, NetworkEntry, RawIssue } from '@uiai/shared';
import {
  classifySubmit,
  diffLiveText,
  isNavigationFacts,
  pickSubmitRequest,
  pickSubmitRequestDetailed,
  shouldSuppressForNavigation,
} from '../src/modules/interaction/submit.js';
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

  it('unobservable（整页提交/导航）不产出缺陷', () => {
    const issues = submitIssues(
      runRules(
        ctx({
          interactions: [
            submitLog({ outcome: 'unobservable', reason: 'navigation_after_submit', request: { navigation: true } }),
          ],
        }),
      ),
    );
    expect(issues).toHaveLength(0);
  });
});

describe('提交请求选择（审查 B1 / 设计 §9-8 ①）', () => {
  const origin = 'http://127.0.0.1:18072';
  const entry = (over: Partial<NetworkEntry>): NetworkEntry =>
    ({ url: `${origin}/api/submit-ok`, resourceType: 'fetch', ...over }) as NetworkEntry;

  it('POST 200 + 无关跨域失败 → 选中成功请求（不误判 request-failed）', () => {
    const picked = pickSubmitRequest(
      [
        entry({ method: 'POST', status: 200 }),
        { url: 'http://127.0.0.1:1/__probe', resourceType: 'fetch', failure: 'net::ERR_UNSAFE_PORT' } as NetworkEntry,
      ],
      origin,
    );
    expect(picked).toMatchObject({ url: `${origin}/api/submit-ok`, method: 'POST', status: 200 });
    expect(picked?.failure).toBeUndefined();
  });

  it('只有同源写方法请求失败 → 选中失败请求（S7 依据）', () => {
    const picked = pickSubmitRequest(
      [entry({ method: 'POST', failure: 'net::ERR_CONNECTION_RESET' })],
      origin,
    );
    expect(picked?.failure).toBe('net::ERR_CONNECTION_RESET');
  });

  it('首个写方法请求待响应 + 后续成功响应 → 仍取首个（S2 不被后续响应掩盖）', () => {
    const picked = pickSubmitRequest(
      [
        entry({ method: 'POST', url: `${origin}/api/submit-slow` }),
        entry({ method: 'POST', url: `${origin}/api/submit-ok`, status: 200 }),
      ],
      origin,
    );
    expect(picked).toMatchObject({ url: `${origin}/api/submit-slow`, method: 'POST' });
    expect(picked?.status).toBeUndefined();
  });

  it('跨域失败请求单独出现时不作为提交请求', () => {
    const picked = pickSubmitRequest(
      [{ url: 'http://127.0.0.1:1/__probe', resourceType: 'fetch', failure: 'net::ERR_UNSAFE_PORT' } as NetworkEntry],
      origin,
    );
    expect(picked).toBeUndefined();
  });

  it('写方法优先于 GET，GET 仅在无写请求时兜底', () => {
    const picked = pickSubmitRequest(
      [
        entry({ method: 'GET', status: 200, url: `${origin}/api/list` }),
        entry({ method: 'POST', status: 201, url: `${origin}/api/submit-ok` }),
      ],
      origin,
    );
    expect(picked).toMatchObject({ url: `${origin}/api/submit-ok`, method: 'POST', status: 201 });
  });
});

describe('live 文本差分（审查 B2 / 设计 §9-8 ②）', () => {
  it('静态文案未变化 → 不计反馈（no-feedback 前提）', () => {
    expect(diffLiveText('上次保存成功（旧提示）', '上次保存成功（旧提示）')).toMatchObject({
      kind: 'none',
      changed: false,
    });
  });

  it('空 → 成功文案 → success 且 changed', () => {
    expect(diffLiveText('', '保存成功')).toMatchObject({ kind: 'success', changed: true, text: '保存成功' });
  });

  it('文案变化为错误提示 → error 且 explicitError', () => {
    expect(diffLiveText('', '提交失败：金额不能为空')).toMatchObject({
      kind: 'error',
      changed: true,
      explicitError: true,
    });
  });

  it('文案被清空不算反馈', () => {
    expect(diffLiveText('旧提示', '')).toMatchObject({ kind: 'none', changed: false });
  });
});

describe('整页提交判定（设计 §9-7）', () => {
  it('document 请求 → 视为整页导航', () => {
    expect(isNavigationFacts({ documentRequest: true, urlChanged: false, requestSent: false })).toBe(true);
  });

  it('URL 变化且无 xhr 提交 → 视为整页导航', () => {
    expect(isNavigationFacts({ documentRequest: false, urlChanged: true, requestSent: false })).toBe(true);
  });

  it('URL 变化但有 xhr 提交（SPA）→ 不按整页导航处理', () => {
    expect(isNavigationFacts({ documentRequest: false, urlChanged: true, requestSent: true })).toBe(false);
  });

  it('无 document 请求且 URL 未变 → 正常判定', () => {
    expect(isNavigationFacts({ documentRequest: false, urlChanged: false, requestSent: true })).toBe(false);
  });
});

describe('T6 复审 M1：GET 弱候选不继承失败（设计 §9-8-11）', () => {
  const origin = 'http://127.0.0.1:18072';
  const feedbackNone = { kind: 'none' as const, changed: false };

  it('仅同源 GET 断连 → 弱候选不带 failure，判定 S1 no-request', () => {
    const pick = pickSubmitRequestDetailed(
      [{ url: `${origin}/api/abort`, resourceType: 'fetch', method: 'GET', failure: 'net::ERR_EMPTY_RESPONSE' } as NetworkEntry],
      origin,
    );
    expect(pick.write).toBe(false);
    expect(pick.request?.failure).toBeUndefined();
    const classified = classifySubmit({
      requestSent: true,
      request: pick.request,
      writeRequest: false,
      visibleFeedback: false,
      feedback: feedbackNone,
    });
    expect(classified).toMatchObject({ outcome: 'no-request', rule: 'S1' });
    // 缺陷侧严重度为 high（formSubmit 规则映射），非 request-failed 的 medium
    const issues = runRules(ctx({
      url: 'http://127.0.0.1:18072/submit-get-abort',
      interactions: [submitLog({ routePath: '/submit-get-abort', outcome: 'no-request', reason: 'no-write-request', request: pick.request })],
    }));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ ruleId: 'R12_form_submit', severity: 'high', type: 'form-submit' });
  });

  it('按 form.action + method 匹配：无关写请求在前仍选中表单目标', () => {
    const pick = pickSubmitRequestDetailed(
      [
        { url: `${origin}/api/other`, resourceType: 'fetch', method: 'POST', status: 204 } as NetworkEntry,
        { url: `${origin}/api/submit-ok`, resourceType: 'fetch', method: 'POST', status: 200 } as NetworkEntry,
      ],
      origin,
      { actionPath: '/api/submit-ok', method: 'POST' },
    );
    expect(pick.write).toBe(true);
    expect(pick.request).toMatchObject({ url: `${origin}/api/submit-ok`, status: 200 });
  });

  it('写方法存在时不退弱候选，即使 GET 有更早响应', () => {
    const pick = pickSubmitRequestDetailed(
      [
        { url: `${origin}/api/list`, resourceType: 'fetch', method: 'GET', status: 200 } as NetworkEntry,
        { url: `${origin}/api/submit-ok`, resourceType: 'fetch', method: 'POST', failure: 'net::ERR_CONNECTION_RESET' } as NetworkEntry,
      ],
      origin,
    );
    expect(pick.write).toBe(true);
    expect(pick.request?.failure).toBe('net::ERR_CONNECTION_RESET');
  });
});

describe('T6 复审 M2：导航不遮蔽已观测的写方法响应（设计 §9-8-12）', () => {
  const feedbackNone = { kind: 'none' as const, changed: false };

  it('写方法 500 + 导航 → 不抑制，按响应判 error-no-feedback', () => {
    const request = { url: 'http://127.0.0.1:18072/api/submit-invalid', method: 'POST', status: 500 };
    expect(shouldSuppressForNavigation(true, true, request)).toBe(false);
    expect(
      classifySubmit({ requestSent: true, request, writeRequest: true, visibleFeedback: false, feedback: feedbackNone }),
    ).toMatchObject({ outcome: 'error-no-feedback', rule: 'S5' });
  });

  it('无写响应 + 导航 → 抑制，记 unobservable 且零缺陷（对照）', () => {
    const request = { url: 'http://127.0.0.1:18072/api/submit-hang', method: 'POST' };
    expect(shouldSuppressForNavigation(true, true, request)).toBe(true);
    const issues = runRules(ctx({
      url: 'http://127.0.0.1:18072/submit-nav',
      interactions: [submitLog({ routePath: '/submit-nav', outcome: 'unobservable', reason: 'navigation_after_submit', request: { navigation: true } })],
    }));
    expect(issues).toHaveLength(0);
  });

  it('写方法 2xx + 导航 → 不抑制，按响应判 ok/no-feedback', () => {
    const request = { url: 'http://127.0.0.1:18072/api/submit-ok', method: 'POST', status: 200 };
    expect(shouldSuppressForNavigation(true, true, request)).toBe(false);
    expect(
      classifySubmit({ requestSent: true, request, writeRequest: true, visibleFeedback: true, feedback: { kind: 'success', text: '保存成功' } }),
    ).toMatchObject({ outcome: 'ok', rule: 'S6' });
  });
});

/**
 * M3（/p5）采集契约：设计 §9-8-10 要求 `aria-live="off"` 无条件不计入可见反馈与显式错误。
 * 采集逻辑运行在页面上下文（LIVE_TEXT_SCRIPT），行为由 smoke-submit 的 /p5 用例验证；
 * 这里锁定源码契约，防止 role=alert/status 例外被改回、或为消例外而收窄反馈区选择器。
 */
describe('M3 /p5 采集契约（aria-live="off" 无条件排除）', () => {
  const source = readFileSync(new URL('../src/modules/interaction/submit.ts', import.meta.url), 'utf8');

  it('aria-live="off" 无条件跳过，不再保留 role=alert/status 例外', () => {
    expect(source).toMatch(/if \(live && live\.toLowerCase\(\) === 'off'\) continue;/);
    expect(source).not.toMatch(/=== 'off' && role/);
  });

  it('反馈区选择器仍为 role=status/alert/aria-live 三条（不为消例外而收窄）', () => {
    expect(source).toContain(`document.querySelectorAll('[role="status"],[role="alert"],[aria-live]')`);
  });
});
