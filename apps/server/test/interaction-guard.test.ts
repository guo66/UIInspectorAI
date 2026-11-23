import { describe, expect, it } from 'vitest';
import type { InteractionStep } from '@uiai/shared';
import {
  INTERACTION_MAX_STEPS_PER_PAGE,
  InteractionConfigSchema,
  InteractionLogSchema,
  normalizeInteractionLog,
} from '@uiai/shared';
import { decideStep, isDangerousElement, type GuardContext } from '../src/modules/interaction/guard.js';

const routes = ['/no-response', '/settings'];

function step(overrides: Partial<InteractionStep> = {}): InteractionStep {
  return {
    type: 'click',
    selector: '#btn-save',
    label: '保存',
    routePath: '/no-response',
    expect: 'any',
    timeoutMs: 3000,
    ...overrides,
  } as InteractionStep;
}

function ctx(overrides: Partial<GuardContext> = {}): GuardContext {
  return {
    step: step(),
    pageRoutePath: '/no-response',
    projectRoutePaths: routes,
    interactionEnabled: true,
    submitEnabled: false,
    maxStepsPerPage: INTERACTION_MAX_STEPS_PER_PAGE,
    pageStepIndex: 0,
    ...overrides,
  };
}

describe('交互安全门判定', () => {
  it('正常步骤放行', () => {
    expect(decideStep(ctx())).toEqual({ action: 'execute' });
  });

  it('routePath 不在项目 routes → route_unmatched（T2 P1 裁定：存量配置不得误点）', () => {
    const decision = decideStep(
      ctx({ step: step({ routePath: '/orders' }), projectRoutePaths: ['/no-response'] }),
    );
    expect(decision).toEqual({ action: 'skip', reason: 'route_unmatched' });
  });

  it('route_unmatched 优先于 route_mismatch', () => {
    // 步骤属于被删页面，同时也不是当前页：应报 route_unmatched 而不是 route_mismatch
    const decision = decideStep(ctx({ step: step({ routePath: '/removed' }), projectRoutePaths: routes }));
    expect(decision).toEqual({ action: 'skip', reason: 'route_unmatched' });
  });

  it('步骤属于项目其他页面 → route_mismatch', () => {
    const decision = decideStep(ctx({ step: step({ routePath: '/settings' }) }));
    expect(decision).toEqual({ action: 'skip', reason: 'route_mismatch' });
  });

  it('全局开关关闭 → globally_disabled（优先于提交/步数/危险检查）', () => {
    const decision = decideStep(
      ctx({
        interactionEnabled: false,
        step: step({ type: 'submit', selector: '#btn-delete' }),
        pageStepIndex: 9,
      }),
    );
    expect(decision).toEqual({ action: 'skip', reason: 'globally_disabled' });
  });

  it('submit 步骤但项目未启用提交 → submit_disabled', () => {
    const decision = decideStep(ctx({ step: step({ type: 'submit', selector: '#submit-ok' }), submitEnabled: false }));
    expect(decision).toEqual({ action: 'skip', reason: 'submit_disabled' });
  });

  it('submit 步骤且已启用提交 → 放行（执行由 T6 接入）', () => {
    const decision = decideStep(ctx({ step: step({ type: 'submit', selector: '#submit-ok' }), submitEnabled: true }));
    expect(decision).toEqual({ action: 'execute' });
  });

  it('超过运行期单页上限 → step_limit', () => {
    expect(decideStep(ctx({ pageStepIndex: 4, maxStepsPerPage: 5 }))).toEqual({ action: 'execute' });
    expect(decideStep(ctx({ pageStepIndex: 5, maxStepsPerPage: 5 }))).toEqual({
      action: 'skip',
      reason: 'step_limit',
    });
    // 环境上限调小后同页第 4 步即被限流
    expect(decideStep(ctx({ pageStepIndex: 3, maxStepsPerPage: 3 }))).toEqual({
      action: 'skip',
      reason: 'step_limit',
    });
  });

  it('选择器命中危险词 → dangerous_selector', () => {
    for (const selector of ['#btn-delete', '#order-支付', '#logout-btn']) {
      expect(decideStep(ctx({ step: step({ selector }) }))).toEqual({
        action: 'skip',
        reason: 'dangerous_selector',
      });
    }
  });

  it('运行期元素文案命中危险词 → isDangerousElement', () => {
    expect(isDangerousElement({ elementText: '删除订单' })).toBe(true);
    expect(isDangerousElement({ ariaLabel: 'Payment' })).toBe(true);
    expect(isDangerousElement({ title: '退出登录' })).toBe(true);
    expect(isDangerousElement({ value: 'approve' })).toBe(true);
    expect(isDangerousElement({ elementText: '保存', ariaLabel: 'save' })).toBe(false);
    expect(isDangerousElement({})).toBe(false);
  });
});

describe('交互日志契约', () => {
  it('合法日志通过校验并保留字段', () => {
    const log = InteractionLogSchema.parse([
      {
        stepIndex: 0,
        type: 'click',
        label: '立即处理',
        selector: '#btn-dead',
        routePath: '/no-response',
        outcome: 'no-response',
        signals: { domChanged: false, networkSent: false, routeChanged: false, visibleFeedback: false },
        durationMs: 3012,
        bbox: { x: 24, y: 220, width: 96, height: 32 },
        elementText: '立即处理',
        expect: 'any',
        timeoutMs: 3000,
      },
      {
        stepIndex: 1,
        type: 'click',
        selector: '#btn-disabled',
        routePath: '/no-response',
        outcome: 'skipped',
        reason: 'disabled',
      },
    ]);
    expect(log).toHaveLength(2);
    expect(log[0].signals?.networkSent).toBe(false);
    expect(log[1].reason).toBe('disabled');
  });

  it('非法 reason / outcome 被拒绝', () => {
    expect(
      InteractionLogSchema.safeParse([
        { stepIndex: 0, type: 'click', selector: '#a', routePath: '/a', outcome: 'skipped', reason: 'whatever' },
      ]).success,
    ).toBe(false);
    expect(
      InteractionLogSchema.safeParse([
        { stepIndex: 0, type: 'click', selector: '#a', routePath: '/a', outcome: 'unknown' },
      ]).success,
    ).toBe(false);
  });

  it('存量空值与坏数据归一化为空数组', () => {
    expect(normalizeInteractionLog(null)).toEqual([]);
    expect(normalizeInteractionLog('not-json')).toEqual([]);
    expect(normalizeInteractionLog([{ stepIndex: -1 }])).toEqual([]);
  });

  it('配置仍限制单页 5 步（与运行期上限配合）', () => {
    const six = Array.from({ length: 6 }, (_, i) => step({ selector: `#btn-${i}` }));
    expect(InteractionConfigSchema.safeParse({ steps: six }).success).toBe(false);
    expect(InteractionConfigSchema.safeParse({ steps: six.slice(0, 5) }).success).toBe(true);
  });
});
