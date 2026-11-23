/** 严重程度 */
export const SEVERITIES = ['high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_LABELS: Record<Severity, string> = {
  high: '高危',
  medium: '中危',
  low: '低危',
};

/** 巡检任务状态 */
export const INSPECTION_STATUSES = ['pending', 'running', 'success', 'partial', 'failed'] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

export const INSPECTION_STATUS_LABELS: Record<InspectionStatus, string> = {
  pending: '排队中',
  running: '执行中',
  success: '成功',
  partial: '部分成功',
  failed: '失败',
};

/** 单页结果状态 */
export const PAGE_STATUSES = ['success', 'failed'] as const;
export type PageStatus = (typeof PAGE_STATUSES)[number];

/** 登录方式 */
export const LOGIN_TYPES = ['form', 'cookie', 'none'] as const;
export type LoginType = (typeof LOGIN_TYPES)[number];

/** 异常类型（与规则 ID 一一对应） */
export const ISSUE_TYPES = [
  'blank',
  'overflow',
  'main-area',
  'out-of-viewport',
  'overlap',
  'image-broken',
  'console-error',
  'network-error',
  'visual-change',
  'click-no-response',
  'api-structure',
  'form-submit',
] as const;
export type IssueType = (typeof ISSUE_TYPES)[number];

export const ISSUE_TYPE_LABELS: Record<IssueType, string> = {
  blank: '白屏/主体缺失',
  overflow: '水平溢出',
  'main-area': '主内容区尺寸异常',
  'out-of-viewport': '元素超出视口',
  overlap: '元素遮挡/重叠',
  'image-broken': '图片加载失败',
  'console-error': 'Console 错误',
  'network-error': '接口/请求异常',
  'visual-change': '页面视觉布局变化',
  'click-no-response': '点击无响应',
  'api-structure': '接口响应结构异常',
  'form-submit': '表单提交异常',
};

/** 规则 ID */
export const RULE_IDS = {
  blankScreen: 'R1_blank_screen',
  horizontalOverflow: 'R2_horizontal_overflow',
  mainAreaSize: 'R3_main_area_size',
  elementOutOfViewport: 'R4_element_out_of_viewport',
  elementOverlap: 'R5_element_overlap',
  imageBroken: 'R6_image_broken',
  consoleError: 'R7_console_error',
  networkError: 'R8_network_error',
  visualChange: 'R9_visual_change',
  clickNoResponse: 'R10_click_no_response',
  apiStructure: 'R11_api_structure',
  formSubmit: 'R12_form_submit',
} as const;
export type RuleId = (typeof RULE_IDS)[keyof typeof RULE_IDS];

/** AI 诊断状态 */
export const AI_STATUSES = ['none', 'pending', 'done', 'failed', 'skipped'] as const;
export type AiStatus = (typeof AI_STATUSES)[number];

/** AI 不依赖的降级开关来源 */
export const AI_PROVIDERS = ['mock', 'deepseek', 'openai'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const DEFAULT_ROUTE_SETTLE_MS = 800;
export const DEFAULT_NAV_TIMEOUT_MS = 15000;
