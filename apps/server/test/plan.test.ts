import { describe, expect, it } from 'vitest';
import { canonicalizePath, InspectionPlanSchema, type InteractionConfig } from '@uiai/shared';
import { buildPlanPages, applyInteractionConfig } from '../src/repositories/plans.js';

describe('canonicalizePath', () => {
  it('去掉查询串并归一数字段', () => {
    expect(canonicalizePath('/orders/123?tab=1')).toBe('/orders/:id');
    expect(canonicalizePath('/orders/42')).toBe('/orders/:id');
  });

  it('保留 hash 路由并归一 hash 内的数字段', () => {
    expect(canonicalizePath('/login#/workpanel')).toBe('/login#/workpanel');
    expect(canonicalizePath('/login#/orders/123?x=1')).toBe('/login#/orders/:id');
  });

  it('归一 UUID 与长十六进制段', () => {
    expect(canonicalizePath('/detail/550e8400-e29b-41d4-a716-446655440000')).toBe('/detail/:id');
    expect(canonicalizePath('/asset/abcdefabcdefabcdef')).toBe('/asset/:id');
  });

  it('完整 URL 只保留路径与 hash', () => {
    expect(canonicalizePath('http://127.0.0.1:4000/orders/1?x=1')).toBe('/orders/:id');
  });

  it('根路径保持不变', () => {
    expect(canonicalizePath('/')).toBe('/');
  });
});

describe('buildPlanPages', () => {
  it('同 canonical 只保留首个页面', () => {
    const pages = buildPlanPages([
      { name: '订单 1', path: '/orders/1' },
      { name: '订单 2', path: '/orders/2' },
      { name: '报表', path: '/reports' },
    ]);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({ name: '订单 1', path: '/orders/1', canonical: '/orders/:id', enabled: true });
    expect(pages[1]).toMatchObject({ name: '报表', path: '/reports', canonical: '/reports' });
  });

  it('页面 ID 稳定且唯一', () => {
    const first = buildPlanPages([{ name: '订单', path: '/orders' }])[0];
    const second = buildPlanPages([{ name: '订单', path: '/orders' }])[0];
    expect(first.id).toBe(second.id);
    const pages = buildPlanPages([
      { name: 'A', path: '/a' },
      { name: 'B', path: '/b' },
    ]);
    expect(new Set(pages.map((page) => page.id)).size).toBe(2);
  });

  it('把交互步骤挂到对应页面', () => {
    const config = {
      version: 1,
      submitEnabled: true,
      steps: [
        { type: 'click', selector: '#a', routePath: '/orders', expect: 'any' },
        { type: 'click', selector: '#b', routePath: '/reports', expect: 'any' },
      ],
    } as InteractionConfig;
    const pages = buildPlanPages(
      [
        { name: '订单', path: '/orders' },
        { name: '报表', path: '/reports' },
      ],
      config,
    );
    expect(pages[0].steps).toHaveLength(1);
    expect(pages[0].steps[0].selector).toBe('#a');
    expect(pages[1].steps[0].selector).toBe('#b');
    expect(applyInteractionConfig(pages, config)[0].steps).toHaveLength(1);
  });

  it('页面默认没有状态，方案可携带同页状态', () => {
    const page = buildPlanPages([{ name: '订单', path: '/orders' }])[0];
    expect(page.states).toEqual([]);
    const plan = InspectionPlanSchema.parse({
      version: 1,
      pages: [
        {
          ...page,
          states: [
            {
              id: 'state_detail',
              name: '详情',
              steps: [{ type: 'click', selector: '#detail', routePath: '/orders', expect: 'any' }],
            },
          ],
        },
      ],
    });
    expect(plan.pages[0].states[0].name).toBe('详情');
    expect(plan.pages[0].states[0].enabled).toBe(true);
  });
});
