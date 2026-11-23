import { describe, expect, it } from 'vitest';
import type { ApiExpectation, ApiResponseSample, DomSummary } from '@uiai/shared';
import { apiStructureRule } from '../src/modules/rules/apiStructure.js';
import { rules, runRules } from '../src/modules/rules/index.js';
import type { RuleContext } from '../src/modules/rules/types.js';

const BASE_URL = 'http://mock.local';

function dom(overrides: Partial<DomSummary> = {}): DomSummary {
  return {
    title: '订单页',
    htmlLen: 6000,
    nodeCount: 80,
    visibleBlockCount: 10,
    bodyTextLen: 400,
    bodyTextSample: '订单列表内容',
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

function sample(overrides: Partial<ApiResponseSample> = {}): ApiResponseSample {
  const bodyText = overrides.bodyText ?? '{"data":{"items":[],"total":0}}';
  return {
    url: `${BASE_URL}/api/orders-v2`,
    method: 'GET',
    status: 200,
    contentType: 'application/json; charset=utf-8',
    bodyText,
    bodyBytes: Buffer.byteLength(bodyText, 'utf8'),
    truncated: false,
    unreadable: false,
    ts: 1,
    ...overrides,
  };
}

const ordersExpectation: ApiExpectation = {
  name: '订单列表',
  urlContains: '/api/orders-v2',
  method: 'GET',
  requiredFields: [
    { path: 'data.items', type: 'array' },
    { path: 'data.total', type: 'number' },
  ],
  severity: 'high',
};

function ctx(overrides: Partial<RuleContext> = {}): RuleContext {
  return {
    url: `${BASE_URL}/api-broken`,
    routeName: '订单页',
    viewport: { width: 1440, height: 900 },
    loadMs: 300,
    domSummary: dom(),
    consoleLog: [],
    networkLog: [],
    overlaps: [],
    apiResponses: [],
    apiExpectations: [],
    ...overrides,
  };
}

const violationsOf = (issues: { evidence?: Record<string, unknown> }[]): string[][] =>
  issues.map((issue) => (issue.evidence?.violations as string[]) ?? []);

describe('R11 接口响应结构异常', () => {
  it('已注册到规则注册表', () => {
    expect(rules.map((rule) => rule.id)).toContain('R11_api_structure');
  });

  it('正常 JSON 且满足期望时零误报', () => {
    const issues = apiStructureRule.detect(ctx({ apiResponses: [sample()], apiExpectations: [ordersExpectation] }));
    expect(issues).toHaveLength(0);
  });

  it('无接口样本时零误报（缺省字段兼容）', () => {
    const { apiResponses, apiExpectations, ...withoutApi } = ctx();
    expect(apiResponses).toEqual([]);
    expect(apiExpectations).toEqual([]);
    expect(apiStructureRule.detect(withoutApi as RuleContext)).toHaveLength(0);
  });

  it('A1：声明为 JSON 但无法解析 → high', () => {
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ bodyText: '{"data": [1, 2,,]}' })] }),
    );
    expect(issues).toHaveLength(1);
    expect(violationsOf(issues)).toEqual([['A1']]);
    expect(issues[0].severity).toBe('high');
    expect(issues[0].type).toBe('api-structure');
  });

  it('A1：以 { 开头但未声明 JSON 也判定', () => {
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ contentType: 'text/plain', bodyText: '{"a": }' })] }),
    );
    expect(violationsOf(issues)).toEqual([['A1']]);
  });

  it('A1：纯文本响应不误判', () => {
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ contentType: 'text/plain', bodyText: 'ok, 200 条记录' })] }),
    );
    expect(issues).toHaveLength(0);
  });

  it('A1/A4：截断响应不判定（只记证据）', () => {
    const issues = apiStructureRule.detect(
      ctx({
        apiResponses: [sample({ bodyText: '{"data":', truncated: true, bodyBytes: 300 * 1024 })],
        apiExpectations: [ordersExpectation],
      }),
    );
    expect(issues).toHaveLength(0);
  });

  it('A2：200 空响应体（json 声明）→ 空响应体', () => {
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ bodyText: '', bodyBytes: 0 })] }),
    );
    expect(violationsOf(issues)).toEqual([['A2']]);
  });

  it('A2：期望匹配时非 JSON 声明的空体也判定，并与 A4 合并为一条', () => {
    const issues = apiStructureRule.detect(
      ctx({
        apiResponses: [sample({ contentType: 'text/plain', bodyText: '', bodyBytes: 0 })],
        apiExpectations: [ordersExpectation],
      }),
    );
    expect(issues).toHaveLength(1);
    expect(violationsOf(issues)).toEqual([['A2', 'A4']]);
    const mismatches = issues[0].evidence?.mismatches as { path: string; actual: string }[];
    expect(mismatches.map((m) => `${m.path}:${m.actual}`)).toEqual(['data.items:missing', 'data.total:missing']);
  });

  it('A2：204 无响应体不参与判定', () => {
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ status: 204, bodyText: '', bodyBytes: 0 })] }),
    );
    expect(issues).toHaveLength(0);
  });

  it('A3：200 返回 HTML → 疑似会话失效', () => {
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ contentType: 'text/html; charset=utf-8', bodyText: '<!doctype html><html></html>' })] }),
    );
    expect(violationsOf(issues)).toEqual([['A3']]);
  });

  it('A3：4xx 的 HTML 不归 R11（由 R8 覆盖）', () => {
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ status: 404, contentType: 'text/html', bodyText: '<html>404</html>' })] }),
    );
    expect(issues).toHaveLength(0);
  });

  it('A4：字段缺失与类型不符分别记录', () => {
    const issues = apiStructureRule.detect(
      ctx({
        apiResponses: [sample({ bodyText: '{"data":{"items":null,"total":"n/a"}}' })],
        apiExpectations: [ordersExpectation],
      }),
    );
    expect(violationsOf(issues)).toEqual([['A4']]);
    const mismatches = issues[0].evidence?.mismatches as { path: string; expected: string; actual: string }[];
    expect(mismatches).toEqual([
      { path: 'data.items', expected: 'array', actual: 'null' },
      { path: 'data.total', expected: 'number', actual: 'string' },
    ]);
    expect(issues[0].evidence?.expectation).toBe('订单列表');
  });

  it('A4：数组下标与 length 路径解析', () => {
    const ok = apiStructureRule.detect(
      ctx({
        apiResponses: [sample({ bodyText: '{"data":{"items":[{"id":1}],"total":1}}' })],
        apiExpectations: [
          {
            urlContains: '/api/orders-v2',
            requiredFields: [
              { path: 'data.items.0.id', type: 'number' },
              { path: 'data.items.length', type: 'number' },
            ],
            severity: 'high',
          },
        ],
      }),
    );
    expect(ok).toHaveLength(0);

    const missingIndex = apiStructureRule.detect(
      ctx({
        apiResponses: [sample({ bodyText: '{"data":{"items":[],"total":0}}' })],
        apiExpectations: [
          {
            urlContains: '/api/orders-v2',
            requiredFields: [{ path: 'data.items.0.id', type: 'number' }],
            severity: 'high',
          },
        ],
      }),
    );
    expect(violationsOf(missingIndex)).toEqual([['A4']]);
  });

  it('A4：对象类型不接受 null 与数组', () => {
    const issues = apiStructureRule.detect(
      ctx({
        apiResponses: [sample({ bodyText: '{"data":null}' })],
        apiExpectations: [
          { urlContains: '/api/orders-v2', requiredFields: [{ path: 'data', type: 'object' }], severity: 'high' },
        ],
      }),
    );
    expect(violationsOf(issues)).toEqual([['A4']]);
    expect((issues[0].evidence?.mismatches as { actual: string }[])[0].actual).toBe('null');
  });

  it('A4：severity 取期望配置（medium）', () => {
    const issues = apiStructureRule.detect(
      ctx({
        apiResponses: [sample({ bodyText: '{"data":null}' })],
        apiExpectations: [{ ...ordersExpectation, severity: 'medium' }],
      }),
    );
    expect(issues[0].severity).toBe('medium');
  });

  it('同一 URL 重复样本只报一条', () => {
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ bodyText: '{"data": [1, 2,,]}' }), sample({ bodyText: '{"data": [1, 2,,]}' })] }),
    );
    expect(issues).toHaveLength(1);
  });

  it('单页最多上报 3 条，命中期望的优先', () => {
    const samples = [
      sample({ url: `${BASE_URL}/api/a`, bodyText: '<html>a</html>', contentType: 'text/html' }),
      sample({ url: `${BASE_URL}/api/b`, bodyText: '{"x": }' }),
      sample({ url: `${BASE_URL}/api/orders-v2`, bodyText: '{"data":null}' }),
      sample({ url: `${BASE_URL}/api/d`, bodyText: '', bodyBytes: 0 }),
    ];
    const issues = apiStructureRule.detect(ctx({ apiResponses: samples, apiExpectations: [ordersExpectation] }));
    expect(issues).toHaveLength(3);
    expect(issues[0].evidence?.url).toBe(`${BASE_URL}/api/orders-v2`);
  });

  it('非 2xx 不归 R11（500 非法 JSON 不产生缺陷）', () => {
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ status: 500, bodyText: '{"error": ' })] }),
    );
    expect(issues).toHaveLength(0);
  });

  it('不可读响应直接跳过', () => {
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ bodyText: '', bodyBytes: 0, unreadable: true })], apiExpectations: [ordersExpectation] }),
    );
    expect(issues).toHaveLength(0);
  });

  it('白屏联动：命中阈值时 blankLinked=true 且描述含不可用定位', () => {
    const empty = apiStructureRule.detect(
      ctx({
        domSummary: dom({ bodyTextLen: 0, visibleBlockCount: 0 }),
        apiResponses: [sample({ bodyText: '{"data":null}' })],
        apiExpectations: [ordersExpectation],
      }),
    );
    expect(empty[0].evidence?.blankLinked).toBe(true);
    expect(empty[0].description).toContain('页面主体为空');
    expect(empty[0].description).toContain('可能导致页面不可用');

    const normal = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ bodyText: '{"data":null}' })], apiExpectations: [ordersExpectation] }),
    );
    expect(normal[0].evidence?.blankLinked).toBe(false);
    expect(normal[0].description).not.toContain('页面主体为空');
  });

  it('证据体积不超过 4KB（大响应预览被裁剪）', () => {
    const bigPayload = JSON.stringify({ data: { items: 'x'.repeat(200 * 1024) } });
    const issues = apiStructureRule.detect(
      ctx({ apiResponses: [sample({ bodyText: bigPayload })], apiExpectations: [ordersExpectation] }),
    );
    expect(issues).toHaveLength(1);
    expect(Buffer.byteLength(JSON.stringify(issues[0].evidence), 'utf8')).toBeLessThanOrEqual(4096);
  });

  it('通过 runRules 与其他规则共同执行时产出 api-structure', () => {
    const issues = runRules(
      ctx({ apiResponses: [sample({ bodyText: '{"data": [1, 2,,]}' })] }),
    );
    expect(issues.filter((issue) => issue.type === 'api-structure')).toHaveLength(1);
  });
});
