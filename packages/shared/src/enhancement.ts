import { z } from 'zod';

/**
 * req#1 增强能力的共享契约：交互步骤、接口期望结构、视觉比对配置。
 * 仅做数据描述与校验，不引用 Node/浏览器 API，前后端与规则层共用。
 */

/* -------------------------------- 上限与默认值 -------------------------------- */

/** 全项目交互步骤总数上限 */
export const INTERACTION_MAX_STEPS_TOTAL = 25;
/** 单页面交互步骤上限 */
export const INTERACTION_MAX_STEPS_PER_PAGE = 5;

/** 单步超时范围（毫秒） */
export const INTERACTION_TIMEOUT_MIN_MS = 1000;
export const INTERACTION_TIMEOUT_MAX_MS = 10000;
export const INTERACTION_DEFAULT_TIMEOUT_MS = 3000;

/** 单条接口期望的必需字段上限 */
export const API_EXPECTED_FIELD_MAX = 20;
/** 接口期望字段路径长度上限 */
export const API_EXPECTED_PATH_MAX = 120;

export const VISUAL_DEFAULT_THRESHOLD = 0.005;
export const VISUAL_DEFAULT_PIXEL_TOLERANCE = 16;
export const VISUAL_DEFAULT_MIN_CLUSTER_PIXELS = 300;

/* ---------------------------------- 枚举 ---------------------------------- */

export const INTERACTION_STEP_TYPES = ['click', 'fill', 'submit'] as const;
export type InteractionStepType = (typeof INTERACTION_STEP_TYPES)[number];

/** 期望信号：any=任一信号即视为有响应；其余为指定信号 */
export const INTERACTION_EXPECT_SIGNALS = ['any', 'network', 'dom', 'route', 'visible'] as const;
export type InteractionExpectSignal = (typeof INTERACTION_EXPECT_SIGNALS)[number];

export const API_EXPECTATION_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export const API_EXPECTATION_FIELD_TYPES = ['string', 'number', 'boolean', 'object', 'array'] as const;
export const API_EXPECTATION_SEVERITIES = ['high', 'medium'] as const;

export const BASELINE_SOURCES = ['auto', 'manual'] as const;
export type BaselineSource = (typeof BASELINE_SOURCES)[number];

/* ------------------------------ 危险动作识别 ------------------------------ */

/**
 * 危险动作：删除/移除/清空/作废/支付/付款/结算/退款/审批/通过/驳回/拒绝/退出/注销/登出
 * 及对应英文。配置期校验选择器与页面路径，运行期再校验元素可见文本、aria-label、title、value。
 */
export const DANGEROUS_STEP_PATTERN =
  /(删除|移除|清空|作废|支付|付款|结算|退款|审批|通过|驳回|拒绝|退出|注销|登出|\b(?:delete|remove|pay|payment|checkout|refund|approve|reject|revoke|logout|sign-?out)\b)/i;

/** 命中危险动作词即返回 true；空值视为安全 */
export function isDangerousStepText(value: string | null | undefined): boolean {
  if (!value) return false;
  return DANGEROUS_STEP_PATTERN.test(value);
}

/* --------------------------------- 交互配置 --------------------------------- */

export const InteractionStepSchema = z
  .object({
    /** click=低风险点击；submit=表单提交，需项目显式启用 */
    type: z.enum(INTERACTION_STEP_TYPES),
    selector: z.string().trim().min(1, '选择器不能为空').max(1000, '选择器长度不能超过 1000'),
    /** 报告中展示的步骤名称 */
    label: z.string().trim().max(60, '步骤名称长度不能超过 60').optional(),
    /** fill 步骤写入的固定测试值 */
    value: z.string().trim().max(200, '填写值长度不能超过 200').optional(),
    /** 必填，必须与项目 routes[].path 完全一致 */
    routePath: z.string().trim().min(1, '所属页面路径不能为空').max(500, '页面路径长度不能超过 500'),
    expect: z.enum(INTERACTION_EXPECT_SIGNALS).default('any'),
    timeoutMs: z
      .number({ invalid_type_error: '超时必须为数字毫秒' })
      .int('超时必须为整数毫秒')
      .min(INTERACTION_TIMEOUT_MIN_MS, `超时不能小于 ${INTERACTION_TIMEOUT_MIN_MS}ms`)
      .max(INTERACTION_TIMEOUT_MAX_MS, `超时不能大于 ${INTERACTION_TIMEOUT_MAX_MS}ms`)
      .default(INTERACTION_DEFAULT_TIMEOUT_MS),
  })
  .superRefine((step, ctx) => {
    if (isDangerousStepText(step.selector)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['selector'],
        message: '选择器命中危险动作（删除/支付/审批/退出类），禁止配置',
      });
    }
    if (step.type === 'fill' && !step.value?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['value'],
        message: 'fill 步骤必须提供填写值',
      });
    }
    if (step.type !== 'fill' && step.value !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['value'],
        message: '只有 fill 步骤可以配置填写值',
      });
    }
    if (step.value && isDangerousStepText(step.value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['value'],
        message: '填写值命中危险动作，禁止配置',
      });
    }
    if (isDangerousStepText(step.routePath)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['routePath'],
        message: '页面路径命中危险动作（删除/支付/审批/退出类），禁止配置',
      });
    }
  });

export const InteractionConfigSchema = z
  .object({
    version: z.literal(1).default(1),
    /** 默认关闭；显式开启后才执行 submit 类步骤 */
    submitEnabled: z.boolean().default(false),
    steps: z
      .array(InteractionStepSchema)
      .max(INTERACTION_MAX_STEPS_TOTAL, `交互步骤总数不能超过 ${INTERACTION_MAX_STEPS_TOTAL} 步`)
      .default([]),
  })
  .superRefine((config, ctx) => {
    const perPage = new Map<string, number>();
    config.steps.forEach((step, index) => {
      if (step.type === 'submit' && !config.submitEnabled) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['steps', index, 'type'],
          message: '未启用表单提交时不能配置 submit 步骤（需先开启 submitEnabled）',
        });
      }
      const count = (perPage.get(step.routePath) ?? 0) + 1;
      perPage.set(step.routePath, count);
      if (count > INTERACTION_MAX_STEPS_PER_PAGE) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['steps', index, 'routePath'],
          message: `页面 ${step.routePath} 的交互步骤超过单页上限 ${INTERACTION_MAX_STEPS_PER_PAGE} 步`,
        });
      }
    });
  });

/* -------------------------------- 接口期望结构 -------------------------------- */

/** 字段路径：a.b.c 形式，字母/数字/下划线，纯数字段表示数组下标 */
export const API_EXPECTED_PATH_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/;

export const ApiExpectedFieldSchema = z.object({
  path: z
    .string()
    .trim()
    .min(1, '字段路径不能为空')
    .max(API_EXPECTED_PATH_MAX, `字段路径长度不能超过 ${API_EXPECTED_PATH_MAX}`)
    .refine(
      (value) => API_EXPECTED_PATH_PATTERN.test(value),
      '字段路径只允许 a.b.c 形式（字母/数字/下划线，数字段表示数组下标）',
    ),
  type: z.enum(API_EXPECTATION_FIELD_TYPES),
});

export const ApiExpectationSchema = z.object({
  name: z.string().trim().max(60, '接口期望名称长度不能超过 60').optional(),
  /** URL 子串匹配，不做正则 */
  urlContains: z.string().trim().min(1, '接口 URL 子串不能为空').max(500, '接口 URL 子串长度不能超过 500'),
  method: z.enum(API_EXPECTATION_METHODS).optional(),
  requiredFields: z
    .array(ApiExpectedFieldSchema)
    .max(API_EXPECTED_FIELD_MAX, `单条接口期望的必需字段不能超过 ${API_EXPECTED_FIELD_MAX} 个`)
    .default([]),
  severity: z.enum(API_EXPECTATION_SEVERITIES).default('high'),
});

export const ApiExpectationsSchema = z.array(ApiExpectationSchema).default([]);

/* ------------------------------ 视觉比对结果 ------------------------------ */

export const VISUAL_DIFF_STATUSES = ['baseline_created', 'compared', 'skipped'] as const;
export type VisualDiffStatus = (typeof VISUAL_DIFF_STATUSES)[number];

/**
 * 跳过原因（page_results.visual_diff.reason）：
 * disabled=全局或项目关闭；dimension_mismatch=与基线尺寸不同；
 * decode_error=PNG 解码失败；baseline_unreadable=基线文件读取失败；
 * probe_error=空白页创建/脚本执行失败；timeout=比对超过 5s；
 * state_variant=同 URL 状态变体，现有按路径的基线无法区分。
 */
export const VISUAL_DIFF_SKIP_REASONS = [
  'disabled',
  'dimension_mismatch',
  'decode_error',
  'baseline_unreadable',
  'probe_error',
  'timeout',
  'adhoc_not_compared',
  'state_variant',
] as const;
export type VisualDiffSkipReason = (typeof VISUAL_DIFF_SKIP_REASONS)[number];

export const VisualDiffBBoxSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
});

/** 差异聚类：bbox 为该聚类内实际差异像素的包围盒，cropIndex 指向已落盘的裁剪图序号 */
export const VisualDiffClusterSchema = z.object({
  bbox: VisualDiffBBoxSchema,
  pixels: z.number().int().nonnegative(),
  cropIndex: z.number().int().nonnegative().max(2).optional(),
});

/**
 * 视觉比对结果摘要（page_results.visual_diff）。
 * 只描述测量事实，不含缺陷判定结论；判定由 R9 与抑制逻辑负责。
 */
export const VisualDiffSchema = z.object({
  status: z.enum(VISUAL_DIFF_STATUSES),
  /** 跳过原因，status='compared' 时为空 */
  reason: z.string().max(120).optional(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  diffPixels: z.number().int().nonnegative(),
  /** 差异像素占比 = diffPixels / (width*height) */
  ratio: z.number().min(0).max(1),
  clusters: z.array(VisualDiffClusterSchema).max(5).default([]),
  threshold: z.number().min(0).max(1),
  pixelTolerance: z.number().int().min(0).max(128),
  /** 视觉结论让位于静态布局规则时为 true */
  suppressed: z.boolean().optional(),
  /** 命中的静态布局规则 ID */
  suppressedBy: z.array(z.string()).optional(),
  baselineId: z.string().optional(),
  /** 前 3 个聚类的裁剪图（storage 相对路径） */
  cropPaths: z.array(z.string()).optional(),
});

export type VisualDiffSummary = z.infer<typeof VisualDiffSchema>;

/* --------------------------------- 视觉配置 --------------------------------- */

export const VisualConfigSchema = z.object({
  /** 默认开启：只读比对，比对失败仅降级该环节 */
  enabled: z.boolean().default(true),
  /** 差异像素占比阈值 0~1 */
  threshold: z
    .number({ invalid_type_error: '差异阈值必须为数字' })
    .min(0, '差异阈值不能小于 0')
    .max(1, '差异阈值不能大于 1')
    .default(VISUAL_DEFAULT_THRESHOLD),
  /** 单通道颜色容差 0~128，抑制抗锯齿与字体渲染噪声 */
  pixelTolerance: z
    .number({ invalid_type_error: '像素容差必须为数字' })
    .int('像素容差必须为整数')
    .min(0, '像素容差不能小于 0')
    .max(128, '像素容差不能大于 128')
    .default(VISUAL_DEFAULT_PIXEL_TOLERANCE),
  /** 单个差异聚类的最小差异像素数 */
  minClusterPixels: z
    .number({ invalid_type_error: '最小聚类像素必须为数字' })
    .int('最小聚类像素必须为整数')
    .min(0, '最小聚类像素不能小于 0')
    .default(VISUAL_DEFAULT_MIN_CLUSTER_PIXELS),
});

/* ---------------------------------- 类型 ---------------------------------- */

export type InteractionStep = z.infer<typeof InteractionStepSchema>;
export type InteractionConfig = z.infer<typeof InteractionConfigSchema>;
export type ApiExpectedField = z.infer<typeof ApiExpectedFieldSchema>;
export type ApiExpectation = z.infer<typeof ApiExpectationSchema>;
export type ApiExpectations = z.infer<typeof ApiExpectationsSchema>;
export type VisualConfig = z.infer<typeof VisualConfigSchema>;

/* -------------------------------- 默认值常量 -------------------------------- */

/** 未配置交互时的默认值：无步骤、提交关闭 */
export const DEFAULT_INTERACTION_CONFIG: Readonly<InteractionConfig> = {
  version: 1,
  submitEnabled: false,
  steps: [],
};

/** 未配置视觉比对时的默认值：启用、阈值 0.005、容差 16、最小聚类 300 */
export const DEFAULT_VISUAL_CONFIG: Readonly<VisualConfig> = {
  enabled: true,
  threshold: VISUAL_DEFAULT_THRESHOLD,
  pixelTolerance: VISUAL_DEFAULT_PIXEL_TOLERANCE,
  minClusterPixels: VISUAL_DEFAULT_MIN_CLUSTER_PIXELS,
};

/** 未配置接口期望时的默认值：空数组（仅做通用结构检查） */
export const DEFAULT_API_EXPECTATIONS: readonly ApiExpectation[] = [];

/* ------------------------------ 读库归一化（容错） ------------------------------ */

/** 存量 NULL 或历史非法数据按默认值返回，避免一条坏配置打断项目读取 */
export function normalizeInteractionConfig(value: unknown): InteractionConfig {
  const parsed = InteractionConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : { ...DEFAULT_INTERACTION_CONFIG, steps: [] };
}

export function normalizeApiExpectations(value: unknown): ApiExpectation[] {
  const parsed = ApiExpectationsSchema.safeParse(value ?? []);
  return parsed.success ? parsed.data : [];
}

export function normalizeVisualConfig(value: unknown): VisualConfig {
  const parsed = VisualConfigSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : { ...DEFAULT_VISUAL_CONFIG };
}

/* ------------------------------ 交互执行结果 ------------------------------ */

/** 单步执行结论：responded=有响应；no-response=四信号全无；skipped=安全门/环境跳过；refused=运行期拒绝 */
export const INTERACTION_OUTCOMES = ['responded', 'no-response', 'skipped', 'refused'] as const;
export type InteractionOutcome = (typeof INTERACTION_OUTCOMES)[number];

/**
 * 提交步骤结论（设计 §5 S1~S7）：
 * ok=S6 响应 2xx 且有可见反馈；error-shown=S4 响应非 2xx 且有明确错误提示；
 * no-request=S1 超时内未发出请求；no-response=S2 请求已发出但超时无响应；
 * no-feedback=S3 响应 2xx 但无任何可见反馈；error-no-feedback=S5 响应非 2xx 且无反馈；
 * request-failed=S7 请求失败（连接错误/被中断）。
 */
export const SUBMIT_OUTCOMES = [
  'ok',
  'error-shown',
  'no-request',
  'no-response',
  'no-feedback',
  'error-no-feedback',
  'request-failed',
  /** 整页表单提交/导航后响应与反馈不可观测：不判 S1~S7，也不产生缺陷（设计 §9-7） */
  'unobservable',
] as const;
export type SubmitOutcome = (typeof SUBMIT_OUTCOMES)[number];

/** 步骤记录的 outcome 允许值：点击结论（responded/no-response/skipped/refused）与提交结论（S1~S7 + unobservable）的并集，no-response 两类共用 */
export const STEP_OUTCOMES = [
  'responded',
  'no-response',
  'skipped',
  'refused',
  'ok',
  'error-shown',
  'no-request',
  'no-feedback',
  'error-no-feedback',
  'request-failed',
  'unobservable',
] as const;
export type StepOutcome = (typeof STEP_OUTCOMES)[number];

/** 跳过/拒绝原因（写入 interaction_log，供前端与排查展示） */
export const INTERACTION_SKIP_REASONS = [
  'globally_disabled',
  'route_unmatched',
  'route_mismatch',
  'submit_disabled',
  /** 历史值：T5 阶段提交类步骤尚未接入执行器时使用，T6 起不再产出（保留以兼容存量日志） */
  'submit_pending',
  'step_limit',
  'dangerous_selector',
  'element_not_found',
  'not_visible',
  'disabled',
  'covered_by_overlay',
  'click_failed',
  'probe_error',
  'page_closed',
  'previous_step_navigated',
  /** 提交后发生整页导航（document 请求或 URL 变化且无 xhr 提交），响应与反馈不可观测 */
  'navigation_after_submit',
  /** 窗口内只有同源 GET 弱候选、无写方法请求：S1 no-request 的依据标注（设计 §9-8-11） */
  'no-write-request',
] as const;
export type InteractionSkipReason = (typeof INTERACTION_SKIP_REASONS)[number];

export const InteractionBBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

/** 四类响应信号快照 */
export const InteractionSignalsSchema = z.object({
  domChanged: z.boolean(),
  networkSent: z.boolean(),
  routeChanged: z.boolean(),
  visibleFeedback: z.boolean(),
});
export type InteractionSignals = z.infer<typeof InteractionSignalsSchema>;

/** 提交步骤的请求事实（不保存响应体，只留定位用的元数据） */
export const SubmitRequestInfoSchema = z.object({
  url: z.string().max(500).optional(),
  method: z.string().max(16).optional(),
  status: z.number().int().optional(),
  durationMs: z.number().int().min(0).optional(),
  /** 请求失败原因（连接错误/被中断），对应 S7 */
  failure: z.string().max(120).optional(),
  /** 该次提交是否触发了整页导航（document 请求/URL 变化且无 xhr），对应 unobservable */
  navigation: z.boolean().optional(),
});
export type SubmitRequestInfo = z.infer<typeof SubmitRequestInfoSchema>;

/** 提交步骤的可见反馈事实：kind=success/error/none，explicitError 为错误关键词命中 */
export const SubmitFeedbackSchema = z.object({
  kind: z.enum(['none', 'success', 'error']),
  explicitError: z.boolean().optional(),
  /** 反馈文本样本（≤200 字符，不外传整段 DOM） */
  text: z.string().max(200).optional(),
});
export type SubmitFeedback = z.infer<typeof SubmitFeedbackSchema>;

/** 单步执行记录（落 page_results.interaction_log） */
export const InteractionStepLogSchema = z.object({
  stepIndex: z.number().int().min(0),
  type: z.enum(INTERACTION_STEP_TYPES),
  label: z.string().max(60).optional(),
  selector: z.string().max(1000),
  routePath: z.string().max(500),
  outcome: z.enum(STEP_OUTCOMES),
  signals: InteractionSignalsSchema.optional(),
  durationMs: z.number().int().min(0).optional(),
  bbox: InteractionBBoxSchema.optional(),
  reason: z.enum(INTERACTION_SKIP_REASONS).optional(),
  /** 点击元素可见文本（≤120 字符，用于证据与人工核对） */
  elementText: z.string().max(120).optional(),
  /** 该步声明的期望信号与实际生效超时（便于复核判定口径） */
  expect: z.enum(INTERACTION_EXPECT_SIGNALS).optional(),
  timeoutMs: z.number().int().min(0).optional(),
  /** 提交步骤的请求事实：只记录 URL/方法/状态/耗时/失败原因，不保存响应体 */
  request: SubmitRequestInfoSchema.optional(),
  /** 提交步骤的可见反馈事实（文本样本 ≤200 字符） */
  feedback: SubmitFeedbackSchema.optional(),
  /** 执行时项目是否启用提交（运行期复核依据） */
  submitEnabled: z.boolean().optional(),
  /** 提交观察窗口（毫秒） */
  submitWindowMs: z.number().int().min(0).optional(),
});
export type InteractionStepLog = z.infer<typeof InteractionStepLogSchema>;

export const InteractionLogSchema = z.array(InteractionStepLogSchema);
export type InteractionLog = z.infer<typeof InteractionLogSchema>;

/** 未配置或未执行交互时的默认值 */
export const DEFAULT_INTERACTION_LOG: readonly InteractionStepLog[] = [];

/** 存量 NULL 或历史非法记录按空数组返回，避免一条坏日志打断页面结果读取 */
export function normalizeInteractionLog(value: unknown): InteractionStepLog[] {
  const parsed = InteractionLogSchema.safeParse(value ?? []);
  return parsed.success ? parsed.data : [];
}

/* --------------------------- 依赖项目路由的交叉校验 --------------------------- */

export const EnhancementConfigInputSchema = z.object({
  interactionConfig: InteractionConfigSchema.optional(),
  apiExpectations: ApiExpectationsSchema.optional(),
  visualConfig: VisualConfigSchema.optional(),
});

/**
 * 生成带项目路由上下文的校验 Schema：
 * 交互步骤的 routePath 必须命中项目 routes[].path（创建时用请求路由，更新时用合并后的路由）。
 */
export function createEnhancementConfigSchema(routes: readonly { path: string }[]) {
  const routePaths = new Set(routes.map((route) => route.path));
  return EnhancementConfigInputSchema.superRefine((value, ctx) => {
    value.interactionConfig?.steps.forEach((step, index) => {
      if (!routePaths.has(step.routePath)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['interactionConfig', 'steps', index, 'routePath'],
          message: `页面路径 ${step.routePath} 不存在于项目巡检页面配置`,
        });
      }
    });
  });
}

export type EnhancementConfigInput = z.infer<typeof EnhancementConfigInputSchema>;
