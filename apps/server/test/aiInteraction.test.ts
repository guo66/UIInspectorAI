import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requestChatMock } = vi.hoisted(() => ({ requestChatMock: vi.fn() }));

vi.mock('../src/modules/ai/client.js', () => ({ requestChat: requestChatMock }));
vi.mock('../src/config.js', () => ({
  config: { discoveryAi: { enabled: true }, ai: { apiKey: 'test-key' } },
}));

import { planPageInteractions } from '../src/modules/plan/aiInteraction.js';

const candidates = [
  { ref: 'e1', text: '我的患者', role: '标签页', tag: 'div', isTab: true, action: 'click' as const, isPagination: false, isStar: false, isWrite: false },
  { ref: 'e2', text: '查询', role: '按钮', tag: 'button', isTab: false, action: 'click' as const, isPagination: false, isStar: false, isWrite: false },
  { ref: 'e3', text: '请输入姓名', role: '输入框', tag: 'input', isTab: false, action: 'fill' as const, isPagination: false, isStar: false, isWrite: false },
];

describe('planPageInteractions', () => {
  beforeEach(() => requestChatMock.mockReset());

  it('保留多步交互，过滤非法 ref 和动作不匹配的步骤', async () => {
    requestChatMock.mockResolvedValue({
      text: JSON.stringify({
        interactions: [
          {
            name: '按姓名查询患者',
            reason: '验证筛选和查询链路',
            steps: [
              { ref: 'e3', action: 'fill' },
              { ref: 'e2', action: 'click' },
              { ref: 'e99', action: 'click' },
            ],
          },
          { ref: 'e1', name: '旧格式', reason: '没有 steps' },
        ],
      }),
    });
    const result = await planPageInteractions({
      pageUrl: 'https://example.test/patient',
      pageTitle: '患者档案',
      candidates,
    });
    expect(result).toEqual([
      {
        name: '按姓名查询患者',
        reason: '验证筛选和查询链路',
        steps: [
          { ref: 'e3', action: 'fill' },
          { ref: 'e2', action: 'click' },
        ],
      },
    ]);
  });

  it('AI 返回非法 JSON 时返回 null，由调用方回退规则扫描', async () => {
    requestChatMock.mockResolvedValue({ text: 'not-json' });
    const result = await planPageInteractions({
      pageUrl: 'https://example.test/patient',
      pageTitle: '患者档案',
      candidates,
    });
    expect(result).toBeNull();
  });
});
