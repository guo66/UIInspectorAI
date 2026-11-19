import { describe, expect, it } from 'vitest';
import { DiagnosisSchema, ISSUE_TYPES, type ConsoleEntry, type DomSummary, type NetworkEntry } from '@uiai/shared';
import { redactDeep, redactText } from '../src/lib/redact.js';
import { SUMMARY_LIMITS, summarizeConsole, summarizeDom, summarizeNetwork } from '../src/lib/summary.js';
import { diagnoseIssue, extractJson, isAiUsable, MOCK_TEMPLATES } from '../src/modules/ai/diagnose.js';
import type { DiagnoseInput } from '../src/modules/ai/prompt.js';

const dom: DomSummary = {
  title: '订单列表 · 演示业务系统',
  htmlLen: 9000,
  nodeCount: 120,
  visibleBlockCount: 14,
  bodyTextLen: 600,
  bodyTextSample: '订单列表 ORD-2026-1001 张伟',
  scrollWidth: 2624,
  clientWidth: 1440,
  scrollHeight: 1400,
  clientHeight: 900,
  brokenImages: [],
  overflowElements: [{ tag: 'table', id: 'orders-table', selector: '#orders-table', left: 24, right: 2624 }],
  mainArea: { selector: 'main', width: 1200, height: 700 },
};

function input(overrides: Partial<DiagnoseInput> = {}): DiagnoseInput {
  return {
    issue: {
      ruleId: 'R2_horizontal_overflow',
      type: 'overflow',
      severity: 'high',
      title: '页面出现水平溢出（超出 1184px）',
      description: '页面内容宽度 2624px 超过视口宽度 1440px。',
      selector: '#orders-table',
      elementTag: 'table',
      evidence: { scrollWidth: 2624, clientWidth: 1440, overflowPx: 1184 },
    },
    context: { url: 'http://127.0.0.1:4000/orders', routeName: '订单列表', domSummary: dom, consoleLog: [], networkLog: [] },
    ...overrides,
  };
}

describe('脱敏', () => {
  it('遮蔽密码、token、邮箱、手机号、身份证', () => {
    const raw = [
      'password=SuperSecret123',
      'token: abcdefghijklmnop123456',
      'user admin@example.com',
      'phone 13812345678',
      'id 110101199003071234',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
    ].join('\n');
    const out = redactText(raw);
    expect(out).not.toContain('SuperSecret123');
    expect(out).not.toContain('abcdefghijklmnop123456');
    expect(out).not.toContain('admin@example.com');
    expect(out).not.toContain('13812345678');
    expect(out).not.toContain('110101199003071234');
    expect(out).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9');
    expect(out).toContain('***');
  });

  it('URL 查询参数中的 token 被遮蔽', () => {
    const out = redactText('GET http://x/cb?token=abc123def456&state=1');
    expect(out).not.toContain('abc123def456');
    expect(out).toContain('state=1');
  });

  it('递归脱敏对象，敏感 key 直接置空', () => {
    const out = redactDeep({ username: 'demo', password: 'p@ss', nested: { accessToken: 'xyz123', note: 'a@b.com' } });
    expect(out.password).toBe('***');
    expect(out.nested.accessToken).toBe('***');
    expect(out.nested.note).toBe('***@***');
    expect(out.username).toBe('demo');
  });
});

describe('上下文摘要', () => {
  it('DOM 摘要不包含整页 HTML，且包含关键指标', () => {
    const text = summarizeDom(dom);
    expect(text).toContain('clientWidth=1440');
    expect(text).toContain('scrollWidth=2624');
    expect(text).toContain('#orders-table');
    expect(text.length).toBeLessThanOrEqual(SUMMARY_LIMITS.domChars + 200);
  });

  it('DOM 缺失时给出占位说明', () => {
    expect(summarizeDom(null)).toContain('无 DOM 摘要');
  });

  it('Console 摘要限制条数', () => {
    const entries: ConsoleEntry[] = Array.from({ length: 50 }, (_, i) => ({
      type: 'error',
      text: `err-${i}`,
    }));
    const text = summarizeConsole(entries);
    expect(text).toContain('共 50 条');
    expect(text).toContain('err-19');
    expect(text).not.toContain('err-20');
  });

  it('Network 摘要区分状态码与连接失败', () => {
    const entries: NetworkEntry[] = [
      { url: 'http://x/api/500', method: 'GET', status: 500 },
      { url: 'http://x/api/down', failure: 'net::ERR_CONNECTION_REFUSED' },
    ];
    const text = summarizeNetwork(entries);
    expect(text).toContain('HTTP 500');
    expect(text).toContain('ERR_CONNECTION_REFUSED');
  });
});

describe('JSON 提取', () => {
  it('容忍 Markdown 代码块', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it('容忍前后解释性文字', () => {
    expect(extractJson('分析如下：{"a":1} 希望有帮助')).toBe('{"a":1}');
  });

  it('无 JSON 时原样返回', () => {
    expect(extractJson('no json here')).toBe('no json here');
  });
});

describe('AI 诊断（mock provider）', () => {
  it('mock provider 可用', () => {
    expect(isAiUsable()).toBe(true);
  });

  it('输出通过 DiagnosisSchema 校验', async () => {
    const result = await diagnoseIssue(input());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(() => DiagnosisSchema.parse(result.output)).not.toThrow();
    expect(result.model).toBe('mock');
    expect(result.output.isIssue).toBe(true);
  });

  it('8 种异常类型都有 mock 模板且输出合法', async () => {
    for (const type of ISSUE_TYPES) {
      expect(MOCK_TEMPLATES[type], `缺少 ${type} 模板`).toBeDefined();
      const result = await diagnoseIssue(
        input({
          issue: { ...input().issue, type, severity: 'medium', title: `${type} 问题` },
        }),
      );
      expect(result.ok).toBe(true);
      if (result.ok) expect(DiagnosisSchema.safeParse(result.output).success).toBe(true);
    }
  });

  it('给出的根因与建议非空且贴合类型', async () => {
    const result = await diagnoseIssue(input());
    if (!result.ok) throw new Error('mock 诊断不应失败');
    expect(result.output.rootCause.length).toBeGreaterThan(10);
    expect(result.output.suggestion).toContain('overflow');
    expect(result.output.category).toBe('layout');
  });

  it('诊断结果不会包含未脱敏的敏感信息', async () => {
    const result = await diagnoseIssue(
      input({
        issue: {
          ...input().issue,
          evidence: { password: 'SuperSecret123', token: 'abcdefghijklmnop123456' },
        },
      }),
    );
    if (!result.ok) throw new Error('mock 诊断不应失败');
    const text = JSON.stringify(result.output);
    expect(text).not.toContain('SuperSecret123');
    expect(text).not.toContain('abcdefghijklmnop123456');
  });
});
