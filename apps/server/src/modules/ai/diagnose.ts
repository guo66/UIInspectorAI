import { DiagnosisSchema, type DiagnosisOutput, type IssueType } from '@uiai/shared';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { buildMessages, buildRepairMessages, type DiagnoseInput } from './prompt.js';
import { requestChat } from './client.js';

export interface DiagnoseSuccess {
  ok: true;
  output: DiagnosisOutput;
  model: string;
  latencyMs: number;
}

export interface DiagnoseFailure {
  ok: false;
  reason: string;
  model: string;
  latencyMs: number;
}

export type DiagnoseResult = DiagnoseSuccess | DiagnoseFailure;

/** AI 是否可用：mock 永远可用；真实供应商需要 Key */
export function isAiUsable(): boolean {
  if (!config.ai.enabled) return false;
  if (config.ai.provider === 'mock') return true;
  return Boolean(config.ai.apiKey);
}

/** 从模型输出中尽力提取 JSON（容忍 Markdown 代码块与前后废话） */
export function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return candidate.trim();
  return candidate.slice(start, end + 1).trim();
}

const MOCK_TEMPLATES: Record<string, { category: string; rootCause: string; suggestion: string }> = {
  blank: {
    category: 'render',
    rootCause: '页面主体未渲染：可能是路由未匹配、入口脚本执行失败，或首屏数据请求阻塞了渲染。',
    suggestion: '先在浏览器控制台确认入口 JS 是否报错；检查路由/权限守卫是否把页面重定向到空白容器；为数据请求增加失败兜底与骨架屏。',
  },
  overflow: {
    category: 'layout',
    rootCause: '容器内子元素固定宽度（或表格列宽总和）超过父容器可用宽度，且父级未设置溢出策略。',
    suggestion: '为表格外层容器设置 overflow-x: auto；把固定列宽改为自适应（width/min-width + table-layout: fixed）；小屏下改为卡片式布局。',
  },
  'main-area': {
    category: 'layout',
    rootCause: '主内容区高度由内联内容撑开且缺少最小高度，或依赖绝对定位导致高度塌陷。',
    suggestion: '为主内容区设置 min-height（如 calc(100vh - header)），检查是否存在 float/absolute 未清除；用 flex 布局替代高度硬编码。',
  },
  'out-of-viewport': {
    category: 'layout',
    rootCause: '子元素宽度超出父容器且父容器设置了 overflow: hidden，超出部分被裁切。',
    suggestion: '将父容器的 overflow: hidden 改为 auto/visible，或让子元素使用 max-width: 100% + 自适应换行。',
  },
  overlap: {
    category: 'layout',
    rootCause: '浮层（绝对定位元素）与页面内容区域重叠，且缺少层级隔离或占位。',
    suggestion: '为浮层预留占位空间或改为非遮挡式布局；必要时提升内容区 z-index 并调整浮层偏移；加遮罩避免误触。',
  },
  'image-broken': {
    category: 'asset',
    rootCause: '图片资源返回 404/500，或静态资源路径在部署环境中不正确。',
    suggestion: '确认图片文件存在且路径大小写正确；为 img 增加 onerror 兜底占位图；静态资源走 CDN 时检查 publicPath 配置。',
  },
  'console-error': {
    category: 'runtime',
    rootCause: '代码读取了未初始化对象的属性，或异步数据尚未返回时即访问其字段。',
    suggestion: '在使用前做可选链与默认值判空；为异步数据增加 loading 态与错误边界；修复后回归该页面交互路径。',
  },
  'network-error': {
    category: 'network',
    rootCause: '后端接口返回 5xx 或请求在连接层失败，可能由服务异常、超时或鉴权失效引起。',
    suggestion: '查看服务端日志定位 5xx 根因；前端为关键请求增加超时、重试与错误提示；确认鉴权 token 未过期。',
  },
  'visual-change': {
    category: 'layout',
    rootCause: '页面渲染结果与基线截图存在像素差异，常见原因包含样式覆盖、布局容器尺寸调整、组件顺序变化或动态内容。',
    suggestion: '对照差异区域截图确认是否符合本次发布预期；预期内变更请更新基线，非预期变更检查最近改动的样式与组件。',
  },
  'click-no-response': {
    category: 'interaction',
    rootCause: '点击后超时内没有 DOM 变化、网络请求、路由变化或可见反馈，事件监听未绑定或被其他逻辑阻断。',
    suggestion: '确认元素是否绑定事件（框架中检查事件名与作用域）；排查 preventDefault/冒泡拦截与浮层遮挡；补充加载态或结果提示。',
  },
  'api-structure': {
    category: 'network',
    rootCause: '接口响应内容不符合预期结构（非法 JSON、空响应体、返回 HTML 登录页或字段缺失/类型不符），前端读取时可能抛错或渲染中断。',
    suggestion: '核对接口实际返回体与前端取值路径；为响应做结构校验与默认值兜底；会话失效场景统一由前端拦截器跳转登录页。',
  },
  'form-submit': {
    category: 'interaction',
    rootCause: '表单提交未发出请求、请求无响应返回，或提交后没有任何成功/失败提示，用户无法确认提交结果。',
    suggestion: '检查提交按钮是否阻止默认行为但未发起请求、接口是否超时；提交后补充成功与失败提示，并在请求期间禁用按钮防重复提交。',
  },
};

function mockDiagnosis(input: DiagnoseInput): DiagnosisOutput {
  const template = MOCK_TEMPLATES[input.issue.type] ?? {
    category: 'unknown',
    rootCause: '证据不足，需人工确认。',
    suggestion: '建议人工复现该页面并检查相关模块。',
  };
  return {
    isIssue: true,
    severity: input.issue.severity,
    category: template.category,
    title: input.issue.title.slice(0, 40),
    description: `[mock] ${input.issue.description}`,
    rootCause: template.rootCause,
    suggestion: template.suggestion,
    confidence: 0.72,
  };
}

/**
 * 诊断单个异常。
 * 绝不抛异常：任何失败都以 { ok:false } 返回，调用方据此把 ai_status 置为 failed，
 * 巡检主流程与结果展示不受影响。
 */
export async function diagnoseIssue(input: DiagnoseInput): Promise<DiagnoseResult> {
  const startedAt = Date.now();
  const model = config.ai.provider === 'mock' ? 'mock' : config.ai.model;

  if (!config.ai.enabled) {
    return { ok: false, reason: 'AI 已在配置中关闭', model, latencyMs: 0 };
  }

  if (config.ai.provider === 'mock') {
    return {
      ok: true,
      output: mockDiagnosis(input),
      model: 'mock',
      latencyMs: Date.now() - startedAt,
    };
  }

  if (!config.ai.apiKey) {
    return { ok: false, reason: '未配置 AI_API_KEY，已跳过真实诊断', model, latencyMs: 0 };
  }

  try {
    const first = await requestChat(buildMessages(input));
    const parsed = DiagnosisSchema.safeParse(safeParseJson(extractJson(first.text)));
    if (parsed.success) {
      return { ok: true, output: parsed.data, model: first.model, latencyMs: first.latencyMs };
    }

    // Schema 校验失败：带着错误信息重试一次
    const errorText = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    logger.warn({ issueType: input.issue.type, errorText }, 'AI 输出未通过 Schema 校验，尝试修复');
    const second = await requestChat(buildRepairMessages(input, first.text, errorText));
    const repaired = DiagnosisSchema.safeParse(safeParseJson(extractJson(second.text)));
    if (repaired.success) {
      return {
        ok: true,
        output: repaired.data,
        model: second.model,
        latencyMs: Date.now() - startedAt,
      };
    }

    const retryError = repaired.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    return {
      ok: false,
      reason: `AI 输出两次均未通过 Schema 校验：${retryError}`,
      model,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    logger.warn({ err, issueType: input.issue.type }, 'AI 诊断失败（不影响巡检）');
    return { ok: false, reason: reason.slice(0, 300), model, latencyMs: Date.now() - startedAt };
  }
}

function safeParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export { mockDiagnosis };
export type { DiagnoseInput };
export { MOCK_TEMPLATES };
export type { IssueType };
