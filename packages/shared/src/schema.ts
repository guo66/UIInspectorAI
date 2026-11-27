import { z } from 'zod';
import {
  AI_STATUSES,
  INSPECTION_STATUSES,
  ISSUE_TYPES,
  LOGIN_TYPES,
  PAGE_STATUSES,
  SEVERITIES,
} from './constants.js';
import {
  ApiExpectationsSchema,
  BASELINE_SOURCES,
  InteractionConfigSchema,
  InteractionLogSchema,
  VisualConfigSchema,
  VisualDiffSchema,
} from './enhancement.js';

/* ---------------------------------- 基础 ---------------------------------- */

export const SeveritySchema = z.enum(SEVERITIES);
export const InspectionStatusSchema = z.enum(INSPECTION_STATUSES);
export const PageStatusSchema = z.enum(PAGE_STATUSES);
export const LoginTypeSchema = z.enum(LOGIN_TYPES);
export const IssueTypeSchema = z.enum(ISSUE_TYPES);
export const AiStatusSchema = z.enum(AI_STATUSES);

export const IdSchema = z.string().min(1).max(64);

/** 仅允许 http/https，禁止 javascript:/file: 等 */
export const HttpUrlSchema = z
  .string()
  .trim()
  .min(1, 'URL 不能为空')
  .max(2048)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, '必须是合法的 http/https 地址');

/* ---------------------------------- 项目 ---------------------------------- */

export const RouteSchema = z.object({
  name: z.string().trim().min(1, '页面名称不能为空').max(60),
  path: z
    .string()
    .trim()
    .min(1, '页面路径不能为空')
    .max(500)
    .refine((v) => v.startsWith('/') || /^https?:\/\//i.test(v), '页面路径需以 / 开头或为完整 URL'),
});

export const LoginConfigSchema = z.object({
  usernameSelector: z.string().trim().max(300).optional(),
  passwordSelector: z.string().trim().max(300).optional(),
  submitSelector: z.string().trim().max(300).optional(),
  successUrlPattern: z.string().trim().max(300).optional(),
  successSelector: z.string().trim().max(300).optional(),
  /** 登录后需要选择的机构/租户名称（页面可见文字，如“小果子tt机构”） */
  orgName: z.string().trim().max(120).optional(),
  /** 登录成功后的页面可见文字（如“工作台”），用于替代选择器判定 */
  successText: z.string().trim().max(120).optional(),
  /**
   * 登录后置步骤：按顺序点击的选择器（最多 5 步）。
   * 用于"提交账号密码后还要选机构/同意协议/点确认"的两步或多步登录系统。
   */
  postLoginClicks: z.array(z.string().trim().min(1).max(300)).max(5).optional(),
  cookies: z
    .array(
      z.object({
        name: z.string().min(1),
        value: z.string(),
        domain: z.string().min(1),
        path: z.string().default('/'),
      }),
    )
    .optional(),
  storageStateJson: z.string().max(200_000).optional(),
});

/** 项目字段基座：create 与 update 共用，避免 ZodEffects 无法 .partial() 的问题 */
const ProjectBaseSchema = z.object({
  name: z.string().trim().min(1, '项目名称不能为空').max(60),
  baseUrl: HttpUrlSchema,
  loginUrl: HttpUrlSchema.optional().or(z.literal('').transform(() => undefined)),
  loginType: LoginTypeSchema.default('form'),
  username: z.string().trim().max(120).optional(),
  password: z.string().max(200).optional(),
  loginConfig: LoginConfigSchema.optional(),
  routes: z.array(RouteSchema).min(1, '至少配置一个巡检页面').max(100),
  aiEnabled: z.boolean().default(true),
  /** req#1：交互步骤与提交开关；缺省按默认值（无步骤、提交关闭） */
  interactionConfig: InteractionConfigSchema.optional(),
  /** req#1：接口响应结构期望；缺省空数组（仅通用结构检查） */
  apiExpectations: ApiExpectationsSchema.optional(),
  /** req#1：视觉比对开关与阈值；部分字段缺省按默认值 */
  visualConfig: VisualConfigSchema.optional(),
});

export const ProjectCreateSchema = ProjectBaseSchema.superRefine((val, ctx) => {
  if (val.loginType === 'form') {
    if (!val.loginUrl) {
      ctx.addIssue({ code: 'custom', path: ['loginUrl'], message: '表单登录必须填写登录地址' });
    }
    if (!val.username) {
      ctx.addIssue({ code: 'custom', path: ['username'], message: '表单登录必须填写测试账号' });
    }
    if (!val.password) {
      ctx.addIssue({ code: 'custom', path: ['password'], message: '表单登录必须填写测试密码' });
    }
  }
});

/** 更新：所有字段可选；不传 password 表示保留原密码 */
export const ProjectUpdateSchema = ProjectBaseSchema.partial();

/** 对外暴露的项目（密码永不返回，仅返回是否已配置） */
export const ProjectDtoSchema = z.object({
  id: IdSchema,
  name: z.string(),
  baseUrl: z.string(),
  loginUrl: z.string().nullable(),
  loginType: LoginTypeSchema,
  username: z.string().nullable(),
  hasPassword: z.boolean(),
  loginConfig: LoginConfigSchema.nullable(),
  routes: z.array(RouteSchema),
  aiEnabled: z.boolean(),
  /** req#1：未配置时返回默认值（无步骤/提交关闭、空数组、视觉启用阈值 0.005） */
  interactionConfig: InteractionConfigSchema,
  apiExpectations: ApiExpectationsSchema,
  visualConfig: VisualConfigSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  lastInspectionStatus: InspectionStatusSchema.nullable().optional(),
  lastInspectionAt: z.string().nullable().optional(),
});

/* -------------------------------- 巡检任务 -------------------------------- */

export const InspectionDtoSchema = z.object({
  id: IdSchema,
  projectId: IdSchema,
  projectName: z.string().optional(),
  status: InspectionStatusSchema,
  /** full=方案/路由全量巡检；adhoc=插件单页巡检 */
  kind: z.enum(['full', 'adhoc']).default('full'),
  /** 执行时冻结的方案 */
  planId: z.string().nullable().optional(),
  planVersion: z.number().int().nonnegative().nullable().optional(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  totalPages: z.number().int().nonnegative(),
  passedPages: z.number().int().nonnegative(),
  failedPages: z.number().int().nonnegative(),
  issueCount: z.number().int().nonnegative(),
  highCount: z.number().int().nonnegative(),
  error: z.string().nullable(),
  aiEnabled: z.boolean(),
});

export const InspectionProgressSchema = z.object({
  id: IdSchema,
  status: InspectionStatusSchema,
  totalPages: z.number().int().nonnegative(),
  donePages: z.number().int().nonnegative(),
  currentPage: z.string().nullable(),
  issueCount: z.number().int().nonnegative(),
  highCount: z.number().int().nonnegative(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});

/* -------------------------------- 页面结果 -------------------------------- */

export const ConsoleEntrySchema = z.object({
  type: z.enum(['error', 'warning', 'pageerror', 'info']),
  text: z.string(),
  url: z.string().optional(),
  line: z.number().optional(),
  ts: z.number().optional(),
});

export const NetworkEntrySchema = z.object({
  url: z.string(),
  method: z.string().optional(),
  status: z.number().optional(),
  resourceType: z.string().optional(),
  failure: z.string().optional(),
  durationMs: z.number().optional(),
  /** req#1：xhr/fetch 响应元数据（向后兼容，旧数据缺省） */
  contentType: z.string().max(120).optional(),
  bodyLen: z.number().optional(),
  /** ≤512 字符，已脱敏 */
  bodyPreview: z.string().max(512).optional(),
  bodyTruncated: z.boolean().optional(),
});

/**
 * req#1：XHR/fetch 响应样本，规则的输入契约。
 * 只在采集内存与规则层之间传递，完整 body 不落库；落库仅 NetworkEntry 的元数据与脱敏预览。
 */
export const ApiResponseSampleSchema = z.object({
  url: z.string(),
  method: z.string(),
  status: z.number(),
  contentType: z.string(),
  /** 响应体文本，最长 256KB（超出部分截断） */
  bodyText: z.string(),
  /** 响应体真实字节数（截断前） */
  bodyBytes: z.number(),
  /** 超过读取上限，已截断：不参与 JSON 解析与字段断言 */
  truncated: z.boolean(),
  /** 跨域不可读或读取超时：跳过该条的结构检查 */
  unreadable: z.boolean(),
  /** 响应完成时间（毫秒），用于与交互步骤对齐 */
  ts: z.number(),
});

export const DomSummarySchema = z.object({
  title: z.string(),
  htmlLen: z.number(),
  nodeCount: z.number(),
  visibleBlockCount: z.number(),
  bodyTextLen: z.number(),
  bodyTextSample: z.string(),
  scrollWidth: z.number(),
  clientWidth: z.number(),
  scrollHeight: z.number(),
  clientHeight: z.number(),
  brokenImages: z.array(z.string()),
  overflowElements: z.array(
    z.object({
      tag: z.string(),
      id: z.string().optional(),
      cls: z.string().optional(),
      selector: z.string().optional(),
      left: z.number(),
      right: z.number(),
      /** 元素自身承载可见内容（文字/图片/表单控件）；纯装饰容器为 false */
      hasContent: z.boolean().optional(),
      /** 超出部分能通过横向滚动条查看（滚动容器或表格联动滚动）；为 true 时不算异常 */
      reachableByScroll: z.boolean().optional(),
    }),
  ),
  mainArea: z
    .object({ selector: z.string().optional(), width: z.number(), height: z.number() })
    .nullable(),
});

export const BBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

/** 元素遮挡候选：由页面内采集产出，规则层只消费 */
export const OverlapCandidateSchema = z.object({
  selector: z.string(),
  tag: z.string(),
  text: z.string(),
  coveredBy: z.object({
    selector: z.string(),
    tag: z.string(),
    text: z.string(),
    position: z.string(),
    zIndex: z.string(),
  }),
  bbox: BBoxSchema,
  /** 覆盖者属于通知/弹出类浮层时给出类型；非浮层为 null */
  coveringKind: z.string().nullable().optional(),
  /** 遮挡发生在同一表格布局内（表体滚动、固定列/表头压住单元格），属正常滚动表现 */
  tableLayout: z.boolean().optional(),
});
export type OverlapCandidate = z.infer<typeof OverlapCandidateSchema>;

export const PageResultDtoSchema = z.object({
  id: IdSchema,
  inspectionId: IdSchema,
  url: z.string(),
  routeName: z.string().nullable(),
  status: PageStatusSchema,
  httpStatus: z.number().nullable(),
  loadMs: z.number().nullable(),
  screenshotUrl: z.string().nullable(),
  hasSnapshot: z.boolean(),
  issueCount: z.number().int().nonnegative(),
  error: z.string().nullable(),
  /** req#1：视觉比对结果摘要；未比对（含全局关闭）为 null */
  visualDiff: VisualDiffSchema.nullable().optional(),
  /** req#1：交互步骤执行记录；未执行交互（含全局关闭/未配置）为空数组 */
  interactionLog: InteractionLogSchema.optional(),
  /** 采集视口；插件单页巡检记录实际视口，存量数据为空 */
  viewport: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).nullable().optional(),
  /** 采集来源：Playwright 全量或浏览器插件 */
  captureSource: z.enum(['playwright', 'extension']).nullable().optional(),
});

/* -------------------------------- 视觉基线 -------------------------------- */

/** 基线来源：巡检自动建立 / 人工指定覆盖 */
export const BaselineSourceSchema = z.enum(BASELINE_SOURCES);

export const VisualBaselineDtoSchema = z.object({
  id: IdSchema,
  routePath: z.string(),
  routeName: z.string().nullable(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  source: BaselineSourceSchema,
  updatedAt: z.string(),
  imageUrl: z.string(),
});

/** 人工覆盖基线：用同项目某次巡检的成功页截图建立基线 */
export const VisualBaselineCreateSchema = z.object({
  routePath: z.string().trim().min(1, '页面路径不能为空').max(500, '页面路径长度不能超过 500'),
  pageResultId: IdSchema,
});

/* --------------------------------- 异常 ---------------------------------- */

export const RawIssueSchema = z.object({
  ruleId: z.string(),
  type: IssueTypeSchema,
  severity: SeveritySchema,
  title: z.string(),
  description: z.string(),
  selector: z.string().optional(),
  elementTag: z.string().optional(),
  elementText: z.string().optional(),
  bbox: BBoxSchema.optional(),
  evidence: z.record(z.unknown()).default({}),
});
export type RawIssue = z.infer<typeof RawIssueSchema>;

export const IssueDtoSchema = z.object({
  id: IdSchema,
  inspectionId: IdSchema,
  pageResultId: IdSchema,
  projectId: IdSchema,
  projectName: z.string().optional(),
  url: z.string(),
  ruleId: z.string(),
  type: IssueTypeSchema,
  severity: SeveritySchema,
  title: z.string(),
  description: z.string(),
  selector: z.string().nullable(),
  bbox: BBoxSchema.nullable(),
  aiStatus: AiStatusSchema,
  createdAt: z.string().optional(),
});

/* ------------------------------- AI 诊断 --------------------------------- */

/** AI 结构化输出契约（必须通过校验，否则降级为 failed） */
export const DiagnosisSchema = z.object({
  isIssue: z.boolean(),
  severity: SeveritySchema,
  category: z.string().min(1).max(40),
  title: z.string().min(1).max(120),
  description: z.string().min(1).max(1000),
  rootCause: z.string().max(1000),
  suggestion: z.string().max(1500),
  confidence: z.number().min(0).max(1),
});
export type DiagnosisOutput = z.infer<typeof DiagnosisSchema>;

export const DiagnosisDtoSchema = DiagnosisSchema.extend({
  id: IdSchema,
  issueId: IdSchema,
  model: z.string().nullable(),
  latencyMs: z.number().nullable(),
  createdAt: z.string(),
});

/* -------------------------------- API 包装 -------------------------------- */

export const ApiErrorBodySchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

export type ApiSuccess<T> = { ok: true; data: T };
export type ApiFailure = z.infer<typeof ApiErrorBodySchema>;
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

/* -------------------------------- 首页统计 -------------------------------- */

export const OverviewStatsSchema = z.object({
  projectCount: z.number().int().nonnegative(),
  inspectionCount: z.number().int().nonnegative(),
  issueCount: z.number().int().nonnegative(),
  highIssueCount: z.number().int().nonnegative(),
  recentInspections: z.array(InspectionDtoSchema).max(10),
  severityDistribution: z.array(z.object({ severity: SeveritySchema, count: z.number().int() })),
});
