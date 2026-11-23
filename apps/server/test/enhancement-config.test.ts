import { describe, expect, it } from 'vitest';
import {
  ApiExpectationSchema,
  ApiExpectationsSchema,
  DANGEROUS_STEP_PATTERN,
  DEFAULT_INTERACTION_CONFIG,
  DEFAULT_VISUAL_CONFIG,
  INTERACTION_MAX_STEPS_PER_PAGE,
  INTERACTION_MAX_STEPS_TOTAL,
  ISSUE_TYPES,
  ISSUE_TYPE_LABELS,
  InteractionConfigSchema,
  NetworkEntrySchema,
  ProjectCreateSchema,
  ProjectDtoSchema,
  ProjectUpdateSchema,
  RULE_IDS,
  VisualConfigSchema,
  createEnhancementConfigSchema,
  isDangerousStepText,
  normalizeApiExpectations,
  normalizeInteractionConfig,
  normalizeVisualConfig,
} from '@uiai/shared';

const routes = [
  { name: '首页', path: '/' },
  { name: '订单列表', path: '/orders' },
];

/** 收集 Zod 校验失败项，便于断言字段级定位 */
function issuesOf(schema: { safeParse: (v: unknown) => any }, value: unknown) {
  const result = schema.safeParse(value);
  expect(result.success).toBe(false);
  return (result.error.issues as { path: (string | number)[]; message: string }[]).map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

function clickStep(overrides: Record<string, unknown> = {}) {
  return { type: 'click', selector: '#btn-save', label: '保存', routePath: '/orders', ...overrides };
}

describe('req#1 常量与契约扩展', () => {
  it('ISSUE_TYPES 追加 4 类且标签齐全', () => {
    for (const type of ['visual-change', 'click-no-response', 'api-structure', 'form-submit']) {
      expect(ISSUE_TYPES).toContain(type);
      expect(ISSUE_TYPE_LABELS[type as keyof typeof ISSUE_TYPE_LABELS]).toBeTruthy();
    }
    expect(ISSUE_TYPES).toHaveLength(12);
  });

  it('RULE_IDS 追加 R9~R12 且不重复', () => {
    expect(RULE_IDS.visualChange).toBe('R9_visual_change');
    expect(RULE_IDS.clickNoResponse).toBe('R10_click_no_response');
    expect(RULE_IDS.apiStructure).toBe('R11_api_structure');
    expect(RULE_IDS.formSubmit).toBe('R12_form_submit');
    expect(new Set(Object.values(RULE_IDS)).size).toBe(Object.values(RULE_IDS).length);
  });

  it('NetworkEntry 保持向后兼容，新增响应元数据为可选', () => {
    expect(NetworkEntrySchema.safeParse({ url: '/api/orders', status: 200 }).success).toBe(true);
    const withMeta = NetworkEntrySchema.safeParse({
      url: '/api/orders',
      status: 200,
      contentType: 'application/json',
      bodyLen: 24,
      bodyPreview: '{"data":null}',
      bodyTruncated: false,
    });
    expect(withMeta.success).toBe(true);
  });
});

describe('交互配置校验矩阵', () => {
  it('空配置按默认值：无步骤、提交关闭、超时 3000ms、期望 any', () => {
    const parsed = InteractionConfigSchema.parse({});
    expect(parsed).toEqual(DEFAULT_INTERACTION_CONFIG);
    const withStep = InteractionConfigSchema.parse({ steps: [clickStep()] });
    expect(withStep.steps[0]).toMatchObject({ expect: 'any', timeoutMs: 3000 });
  });

  it('危险选择器（中文/英文）在配置期被拒绝并定位到 selector', () => {
    for (const selector of ['#btn-delete', '#btn-pay', '#order-remove', '#logout', 'button.approve']) {
      const issues = issuesOf(InteractionConfigSchema, { steps: [clickStep({ selector })] });
      expect(issues.some((i) => i.path === 'steps.0.selector')).toBe(true);
    }
    for (const selector of ['#btn-删除', '#btn-支付', '#btn-审批', '#btn-退出', '#btn-注销']) {
      const issues = issuesOf(InteractionConfigSchema, { steps: [clickStep({ selector })] });
      expect(issues.some((i) => i.path === 'steps.0.selector')).toBe(true);
    }
    expect(isDangerousStepText('#btn-save')).toBe(false);
    expect(isDangerousStepText('')).toBe(false);
    expect(DANGEROUS_STEP_PATTERN.test('.sign-out')).toBe(true);
  });

  it('dangerous 正则不误伤普通词（display/payload 之外的中性选择器）', () => {
    for (const selector of ['#display-mode', '#replay-btn', '#btn-refresh']) {
      expect(InteractionConfigSchema.safeParse({ steps: [clickStep({ selector })] }).success).toBe(true);
    }
  });

  it('同一页面第 6 步被拒绝并定位到该步骤', () => {
    const steps = Array.from({ length: INTERACTION_MAX_STEPS_PER_PAGE + 1 }, (_, i) =>
      clickStep({ selector: `#btn-${i}` }),
    );
    const issues = issuesOf(InteractionConfigSchema, { steps });
    expect(issues.some((i) => i.path === 'steps.5.routePath')).toBe(true);
    expect(issues.some((i) => i.message.includes('单页上限'))).toBe(true);
  });

  it('步骤总数超过全项目上限被拒绝', () => {
    const steps = Array.from({ length: INTERACTION_MAX_STEPS_TOTAL + 1 }, (_, i) =>
      clickStep({ selector: `#btn-${i}`, routePath: `/p${i}` }),
    );
    const issues = issuesOf(InteractionConfigSchema, { steps });
    expect(issues.some((i) => i.path === 'steps' && i.message.includes('25'))).toBe(true);
  });

  it('未启用提交时 submit 步骤被拒绝', () => {
    const issues = issuesOf(InteractionConfigSchema, {
      submitEnabled: false,
      steps: [{ type: 'submit', selector: '#submit', routePath: '/orders' }],
    });
    expect(issues.some((i) => i.path === 'steps.0.type')).toBe(true);
    expect(
      InteractionConfigSchema.safeParse({
        submitEnabled: true,
        steps: [{ type: 'submit', selector: '#submit', routePath: '/orders' }],
      }).success,
    ).toBe(true);
  });

  it('超时越界与非整数被拒绝', () => {
    expect(issuesOf(InteractionConfigSchema, { steps: [clickStep({ timeoutMs: 999 })] }).length).toBeGreaterThan(0);
    expect(issuesOf(InteractionConfigSchema, { steps: [clickStep({ timeoutMs: 10001 })] }).length).toBeGreaterThan(0);
    expect(issuesOf(InteractionConfigSchema, { steps: [clickStep({ timeoutMs: 3000.5 })] }).length).toBeGreaterThan(0);
    expect(InteractionConfigSchema.safeParse({ steps: [clickStep({ timeoutMs: 10000 })] }).success).toBe(true);
  });

  it('非法的 expect 取值与缺失 routePath 被拒绝', () => {
    expect(issuesOf(InteractionConfigSchema, { steps: [clickStep({ expect: 'pixel' })] }).length).toBeGreaterThan(0);
    const noRoute = { type: 'click', selector: '#a' };
    expect(issuesOf(InteractionConfigSchema, { steps: [noRoute] }).some((i) => i.path === 'steps.0.routePath')).toBe(true);
  });

  it('routePath 必须命中项目路由（交叉校验）', () => {
    const schema = createEnhancementConfigSchema(routes);
    const bad = schema.safeParse({ interactionConfig: { steps: [clickStep({ routePath: '/not-exist' })] } });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      expect(bad.error.issues.map((i) => i.path.join('.'))).toContain(
        'interactionConfig.steps.0.routePath',
      );
    }
    expect(schema.safeParse({ interactionConfig: { steps: [clickStep({ routePath: '/orders' })] } }).success).toBe(
      true,
    );
  });
});

describe('接口期望结构校验矩阵', () => {
  it('合法期望按默认值补全 severity=high 与空字段列表', () => {
    const parsed = ApiExpectationSchema.parse({ urlContains: '/api/orders' });
    expect(parsed.severity).toBe('high');
    expect(parsed.requiredFields).toEqual([]);
  });

  it('字段路径非法被拒绝并定位到 path', () => {
    for (const path of ['', 'data..items', '.items', 'data-items', 'data items', '1abc']) {
      const issues = issuesOf(ApiExpectationSchema, {
        urlContains: '/api/orders',
        requiredFields: [{ path, type: 'array' }],
      });
      expect(issues.some((i) => i.path === 'requiredFields.0.path')).toBe(true);
    }
  });

  it('字段路径合法形式：点分、数组下标、length', () => {
    for (const path of ['data', 'data.items', 'data.list.0.id', 'data.items.length']) {
      expect(
        ApiExpectationSchema.safeParse({ urlContains: '/x', requiredFields: [{ path, type: 'array' }] }).success,
      ).toBe(true);
    }
  });

  it('必需字段超过 20 个被拒绝', () => {
    const requiredFields = Array.from({ length: 21 }, (_, i) => ({ path: `data.f${i}`, type: 'string' }));
    const issues = issuesOf(ApiExpectationSchema, { urlContains: '/x', requiredFields });
    expect(issues.some((i) => i.path === 'requiredFields')).toBe(true);
  });

  it('severity/method/type 非法取值被拒绝', () => {
    expect(issuesOf(ApiExpectationSchema, { urlContains: '/x', severity: 'low' }).length).toBeGreaterThan(0);
    expect(issuesOf(ApiExpectationSchema, { urlContains: '/x', method: 'HEAD' }).length).toBeGreaterThan(0);
    expect(
      issuesOf(ApiExpectationSchema, { urlContains: '/x', requiredFields: [{ path: 'a', type: 'date' }] }).some(
        (i) => i.path === 'requiredFields.0.type',
      ),
    ).toBe(true);
  });

  it('空 URL 子串被拒绝', () => {
    expect(issuesOf(ApiExpectationSchema, { urlContains: '  ' }).some((i) => i.path === 'urlContains')).toBe(true);
  });
});

describe('视觉配置校验矩阵', () => {
  it('空对象按默认值：启用、阈值 0.005、容差 16、最小聚类 300', () => {
    expect(VisualConfigSchema.parse({})).toEqual(DEFAULT_VISUAL_CONFIG);
  });

  it('阈值越界与非数字被拒绝', () => {
    expect(issuesOf(VisualConfigSchema, { threshold: -0.1 }).some((i) => i.path === 'threshold')).toBe(true);
    expect(issuesOf(VisualConfigSchema, { threshold: 1.1 }).some((i) => i.path === 'threshold')).toBe(true);
    expect(issuesOf(VisualConfigSchema, { threshold: 'high' }).some((i) => i.path === 'threshold')).toBe(true);
  });

  it('像素容差范围与类型受限', () => {
    expect(issuesOf(VisualConfigSchema, { pixelTolerance: 129 }).some((i) => i.path === 'pixelTolerance')).toBe(true);
    expect(issuesOf(VisualConfigSchema, { pixelTolerance: 1.5 }).some((i) => i.path === 'pixelTolerance')).toBe(true);
    expect(VisualConfigSchema.safeParse({ pixelTolerance: 128 }).success).toBe(true);
  });

  it('部分字段缺省时用默认值补齐', () => {
    expect(VisualConfigSchema.parse({ threshold: 0.9 })).toEqual({
      enabled: true,
      threshold: 0.9,
      pixelTolerance: 16,
      minClusterPixels: 300,
    });
  });
});

describe('项目契约集成', () => {
  const baseProject = {
    name: '增强配置项目',
    baseUrl: 'http://127.0.0.1:4000',
    loginType: 'none' as const,
    routes,
  };

  it('创建请求可携带三个配置字段并补全默认值', () => {
    const parsed = ProjectCreateSchema.parse({
      ...baseProject,
      interactionConfig: { submitEnabled: true, steps: [{ type: 'submit', selector: '#submit', routePath: '/' }] },
      apiExpectations: [{ urlContains: '/api/orders', requiredFields: [{ path: 'data.items', type: 'array' }] }],
      visualConfig: { threshold: 0.02 },
    });
    expect(parsed.interactionConfig?.steps[0]).toMatchObject({ timeoutMs: 3000, expect: 'any' });
    expect(parsed.apiExpectations?.[0].severity).toBe('high');
    expect(parsed.visualConfig).toEqual({ enabled: true, threshold: 0.02, pixelTolerance: 16, minClusterPixels: 300 });
  });

  it('未携带配置字段时为 undefined（由读取端给默认值）', () => {
    const parsed = ProjectCreateSchema.parse(baseProject);
    expect(parsed.interactionConfig).toBeUndefined();
    expect(parsed.apiExpectations).toBeUndefined();
    expect(parsed.visualConfig).toBeUndefined();
  });

  it('更新请求的配置字段可选，不传即不修改', () => {
    expect(ProjectUpdateSchema.parse({ name: '改名' })).toEqual({ name: '改名' });
    expect(ProjectUpdateSchema.parse({ visualConfig: { enabled: false } }).visualConfig).toEqual({
      enabled: false,
      threshold: 0.005,
      pixelTolerance: 16,
      minClusterPixels: 300,
    });
  });

  it('DTO 契约要求三个字段齐全', () => {
    const dto = {
      id: 'p1',
      name: '项目',
      baseUrl: 'http://127.0.0.1:4000',
      loginUrl: null,
      loginType: 'none',
      username: null,
      hasPassword: false,
      loginConfig: null,
      routes,
      aiEnabled: true,
      interactionConfig: DEFAULT_INTERACTION_CONFIG,
      apiExpectations: [],
      visualConfig: DEFAULT_VISUAL_CONFIG,
      createdAt: '2026-11-23T00:00:00.000Z',
      updatedAt: '2026-11-23T00:00:00.000Z',
    };
    expect(ProjectDtoSchema.safeParse(dto).success).toBe(true);
    const { interactionConfig: _omit, ...missing } = dto;
    expect(ProjectDtoSchema.safeParse(missing).success).toBe(false);
  });
});

describe('读库归一化', () => {
  it('NULL 与坏数据按默认值返回', () => {
    expect(normalizeInteractionConfig(null)).toEqual(DEFAULT_INTERACTION_CONFIG);
    expect(normalizeInteractionConfig({ steps: 'oops' })).toEqual(DEFAULT_INTERACTION_CONFIG);
    expect(normalizeVisualConfig(null)).toEqual(DEFAULT_VISUAL_CONFIG);
    expect(normalizeVisualConfig({ threshold: 99 })).toEqual(DEFAULT_VISUAL_CONFIG);
    expect(normalizeApiExpectations(null)).toEqual([]);
    expect(normalizeApiExpectations([{ urlContains: '' }])).toEqual([]);
  });

  it('合法存量数据保持原值', () => {
    const config = { version: 1, submitEnabled: false, steps: [clickStep()] };
    expect(normalizeInteractionConfig(config).steps).toHaveLength(1);
    expect(normalizeApiExpectations([{ urlContains: '/api/x', requiredFields: [], severity: 'medium' }])).toHaveLength(1);
    expect(normalizeVisualConfig({ enabled: false }).enabled).toBe(false);
  });

  it('期望数组缺省为空数组', () => {
    expect(ApiExpectationsSchema.parse(undefined)).toEqual([]);
  });
});
