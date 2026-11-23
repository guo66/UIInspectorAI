import { describe, expect, it } from 'vitest';
import type { InteractionSignals } from '@uiai/shared';
import { expected } from '../src/modules/interaction/executor.js';

const none: InteractionSignals = {
  domChanged: false,
  networkSent: false,
  routeChanged: false,
  visibleFeedback: false,
};

const withSignal = (patch: Partial<InteractionSignals>): InteractionSignals => ({ ...none, ...patch });

describe('交互响应判定（expected）', () => {
  it('路由变化优先于 expect 类型：任何 expect 下都判 responded', () => {
    const route = withSignal({ routeChanged: true });
    for (const kind of ['any', 'dom', 'network', 'route', 'visible'] as const) {
      expect(expected(route, kind)).toBe(true);
    }
  });

  it('未跳转时按 expect 选择信号', () => {
    expect(expected(withSignal({ domChanged: true }), 'dom')).toBe(true);
    expect(expected(withSignal({ domChanged: true }), 'visible')).toBe(false);
    expect(expected(withSignal({ visibleFeedback: true }), 'visible')).toBe(true);
    expect(expected(withSignal({ visibleFeedback: true }), 'network')).toBe(false);
    expect(expected(withSignal({ networkSent: true }), 'network')).toBe(true);
    expect(expected(withSignal({ networkSent: true }), 'dom')).toBe(false);
  });

  it('expect=any 任一信号即为响应', () => {
    expect(expected(withSignal({ domChanged: true }), 'any')).toBe(true);
    expect(expected(withSignal({ networkSent: true }), 'any')).toBe(true);
    expect(expected(withSignal({ visibleFeedback: true }), 'any')).toBe(true);
    expect(expected(none, 'any')).toBe(false);
  });

  it('四信号全 0 才判无响应（R10 前提）', () => {
    for (const kind of ['any', 'dom', 'network', 'route', 'visible'] as const) {
      expect(expected(none, kind)).toBe(false);
    }
  });
});
