import type { Page } from 'playwright';
import type {
  InteractionSignals,
  InteractionStep,
  InteractionStepLog,
  NetworkEntry,
  SubmitFeedback,
  SubmitOutcome,
  SubmitRequestInfo,
} from '@uiai/shared';
import { logger } from '../../lib/logger.js';

/**
 * 表单提交执行与事实采集（设计 §5）。
 * 只采集“是否发出请求 / 响应状态 / 可见反馈 / 错误提示”这些事实并归类为 S1~S7，
 * 不做业务数据校验；是否算缺陷由 rules/formSubmit.ts 按 severity 映射判定。
 *
 * 约束：
 * - 只在项目显式启用提交时被调用（安全门在 executor 内先执行）；
 * - 不读响应体，只记录 URL/方法/状态/耗时/失败原因；
 * - 观察窗口内失败只影响该步骤结论，不抛出到 runner。
 */

/** 提交观察窗口（设计 §5：默认 5000ms） */
export const SUBMIT_WINDOW_MS = 5000;
/** 读取采集器记录的步长（设计 §5：50ms） */
const SUBMIT_POLL_INTERVAL_MS = 50;
/** 点击动作自身超时上限，避免元素不可交互时长时间阻塞 */
const CLICK_TIMEOUT_CAP_MS = 3000;
/** 反馈文本样本上限（证据与日志都按该长度截断） */
const FEEDBACK_TEXT_MAX = 200;

/** 明确错误提示关键词（仅用于区分“有错误提示”，不做业务校验） */
const EXPLICIT_ERROR_PATTERN =
  /(错误|失败|异常|请重试|不能为空|必填|不合法|无权限|error|failed|invalid|forbidden|required)/i;

/** 提交请求方法优先级：写方法优先，其次 GET */
const METHOD_PRIORITY: Record<string, number> = { POST: 0, PUT: 1, PATCH: 2, DELETE: 3, GET: 4 };

const API_TYPES = new Set(['xhr', 'fetch']);

/** 是否为接口请求（xhr/fetch）；失败请求的 resourceType 可能缺失 */
const isApiEntry = (entry: NetworkEntry): boolean =>
  Boolean(entry.resourceType && API_TYPES.has(entry.resourceType));

export interface SubmitStepInput {
  page: Page;
  step: InteractionStep;
  stepIndex: number;
  bbox?: { x: number; y: number; width: number; height: number };
  elementText?: string;
  /** 采集器网络日志（live 数组，只读引用；提交前后按长度差取新记录） */
  networkLog: readonly NetworkEntry[];
  /** 采集器请求级计数（点击后发出但未返回也算已发出） */
  getRequestCount: () => number;
  /** 复用点击步骤注入的观察器，读取 DOM/可见反馈/路由信号 */
  readSignals: () => Promise<InteractionSignals>;
  windowMs?: number;
}

interface FeedbackSample extends SubmitFeedback {
  /** 页面是否存在可见的 live 区域文本（用于区分“无反馈”与“反馈文案为空”） */
  liveTextPresent: boolean;
}

/**
 * 读取可见反馈文本样本：只取 role=status/alert 或 aria-live 区域的可见文本，
 * 避免把整页 DOM 文本当成反馈。文本节点按父元素判可见性。
 */
const FEEDBACK_SCRIPT = `(() => {
  var keywords = ${EXPLICIT_ERROR_PATTERN.toString()};
  var texts = [];
  var nodes = document.querySelectorAll('[role="status"],[role="alert"],[aria-live]');
  for (var i = 0; i < nodes.length && texts.length < 5; i += 1) {
    var el = nodes[i];
    if (!el.getBoundingClientRect) continue;
    var box = el.getBoundingClientRect();
    var style = window.getComputedStyle(el);
    var visible = box.width > 0 && box.height > 0
      && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.01;
    if (!visible) continue;
    var text = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
    if (text) texts.push(text);
  }
  var joined = texts.join(' ').slice(0, ${FEEDBACK_TEXT_MAX});
  if (!joined) return { kind: 'none', liveTextPresent: false };
  var explicit = keywords.test(joined);
  return { kind: explicit ? 'error' : 'success', explicitError: explicit, text: joined, liveTextPresent: true };
})()`;

async function readFeedback(page: Page): Promise<FeedbackSample> {
  try {
    const remote = (await page.evaluate(FEEDBACK_SCRIPT)) as Partial<FeedbackSample> | null;
    if (!remote) return { kind: 'none', liveTextPresent: false };
    const kind = remote.kind === 'error' || remote.kind === 'success' ? remote.kind : 'none';
    return {
      kind,
      liveTextPresent: Boolean(remote.liveTextPresent),
      ...(remote.explicitError !== undefined ? { explicitError: Boolean(remote.explicitError) } : {}),
      ...(remote.text ? { text: String(remote.text).slice(0, FEEDBACK_TEXT_MAX) } : {}),
    };
  } catch {
    // 页面已跳转或上下文销毁：按无反馈处理，由调用方结合路由信号判断
    return { kind: 'none', liveTextPresent: false };
  }
}

/** 提交事实：判定 S1~S7 的最小输入集（导出便于单测） */
export interface SubmitFacts {
  /** 观察窗口内是否出现新的 xhr/fetch/document 请求 */
  requestSent: boolean;
  /** 最近一次提交请求的 URL/方法/状态 */
  request?: SubmitRequestInfo;
  /** 是否存在可见反馈（live 文本或观察器捕获的可见变化） */
  visibleFeedback: boolean;
  feedback: SubmitFeedback;
}

export interface SubmitClassification {
  outcome: SubmitOutcome;
  /** 命中矩阵编号，便于证据与排查定位 */
  rule: 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6' | 'S7';
  title: string;
}

/**
 * S1~S7 分类（设计 §5 判定矩阵）。
 * 口径说明：非 2xx 且存在可见反馈但未命中错误关键词时按 S4（error-shown）处理——
 * 用户已看到提示，报“失败且无提示”属误报，取更保守（不误报）的一侧。
 */
export function classifySubmit(facts: SubmitFacts): SubmitClassification {
  if (facts.request?.failure) {
    return { outcome: 'request-failed', rule: 'S7', title: '提交请求失败' };
  }
  if (!facts.requestSent) {
    return { outcome: 'no-request', rule: 'S1', title: '提交未发出请求' };
  }
  const status = facts.request?.status;
  if (status === undefined) {
    return { outcome: 'no-response', rule: 'S2', title: '提交请求无响应' };
  }
  const hasFeedback = facts.visibleFeedback || facts.feedback.kind !== 'none';
  if (status >= 200 && status < 300) {
    return hasFeedback
      ? { outcome: 'ok', rule: 'S6', title: '提交成功并有反馈' }
      : { outcome: 'no-feedback', rule: 'S3', title: '提交后无成功反馈' };
  }
  return hasFeedback
    ? { outcome: 'error-shown', rule: 'S4', title: '提交失败并有错误提示' }
    : { outcome: 'error-no-feedback', rule: 'S5', title: '提交失败且无提示' };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 从新产生的网络日志里挑选“提交请求”：写方法优先，其次 GET；同优先级取最新 */
function pickSubmitRequest(entries: readonly NetworkEntry[]): SubmitRequestInfo | undefined {
  const candidates = entries.filter(isApiEntry);
  if (candidates.length === 0) return undefined;

  const failures = candidates.filter((entry) => entry.failure);
  if (failures.length > 0) {
    const failed = failures[failures.length - 1];
    return { url: failed.url.slice(0, 500), method: failed.method, failure: failed.failure?.slice(0, 120) };
  }

  const responded = candidates.filter((entry) => typeof entry.status === 'number');
  if (responded.length === 0) {
    // 已发出但无响应：保留 URL/方法用于证据（状态留空由 S2 判定）
    const pending = candidates[candidates.length - 1];
    return { url: pending.url.slice(0, 500), method: pending.method };
  }
  const best = responded.reduce((acc, entry) => {
    const accRank = METHOD_PRIORITY[acc.method ?? ''] ?? 9;
    const curRank = METHOD_PRIORITY[entry.method ?? ''] ?? 9;
    if (curRank < accRank) return entry;
    if (curRank === accRank) return entry; // 同优先级取更晚的一条
    return acc;
  });
  return {
    url: best.url.slice(0, 500),
    method: best.method,
    status: best.status,
    ...(best.durationMs !== undefined ? { durationMs: best.durationMs } : {}),
  };
}

/**
 * 执行一个提交步骤：点击 → 在窗口内采集请求/响应/反馈 → 输出 S1~S7 结论。
 * 返回可直接写入 interaction_log 的步骤记录；异常只降级为 skipped/probe_error。
 */
export async function executeSubmitStep(input: SubmitStepInput): Promise<InteractionStepLog> {
  const { page, step, stepIndex } = input;
  const windowMs = Math.max(500, Math.min(input.windowMs ?? SUBMIT_WINDOW_MS, 30_000));
  const base: InteractionStepLog = {
    stepIndex,
    type: 'submit',
    label: step.label,
    selector: step.selector,
    routePath: step.routePath,
    outcome: 'skipped',
    submitEnabled: true,
    submitWindowMs: windowMs,
    ...(input.bbox ? { bbox: input.bbox } : {}),
    ...(input.elementText ? { elementText: input.elementText } : {}),
  };

  const logLengthBefore = input.networkLog.length;
  const requestsBefore = input.getRequestCount();
  const startedAt = Date.now();

  try {
    await page
      .locator(step.selector)
      .first()
      .click({ timeout: Math.min(step.timeoutMs ?? CLICK_TIMEOUT_CAP_MS, CLICK_TIMEOUT_CAP_MS) });
  } catch (err) {
    logger.warn(
      { err, selector: step.selector, routePath: step.routePath, message: (err as Error).message.split('\n')[0] },
      '提交按钮点击失败，已跳过',
    );
    return { ...base, outcome: 'skipped', reason: 'click_failed' };
  }

  const deadline = startedAt + windowMs;
  let request: SubmitRequestInfo | undefined;
  let feedback: FeedbackSample = { kind: 'none', liveTextPresent: false };
  let signals: InteractionSignals = { domChanged: false, networkSent: false, routeChanged: false, visibleFeedback: false };
  let requestSent = false;

  while (Date.now() < deadline) {
    const fresh = input.networkLog.slice(logLengthBefore);
    request = pickSubmitRequest(fresh) ?? request;
    requestSent = requestSent || input.getRequestCount() > requestsBefore || fresh.some(isApiEntry);

    signals = await input.readSignals();
    feedback = await readFeedback(page);

    if (request?.failure) break; // S7：请求失败可立即定性
    if (signals.routeChanged) {
      // 整页导航（document 提交）不在 S1~S7 覆盖范围：停止观察，按已观测事实归类
      break;
    }
    if (request?.status !== undefined && (feedback.kind !== 'none' || signals.visibleFeedback)) {
      break; // 已有响应与可见反馈，无需跑满窗口
    }
    await sleep(Math.min(SUBMIT_POLL_INTERVAL_MS, Math.max(0, deadline - Date.now())));
  }

  if (feedback.kind === 'none') feedback = await readFeedback(page);

  const classification = classifySubmit({
    requestSent: requestSent || signals.networkSent,
    request,
    visibleFeedback: signals.visibleFeedback || feedback.liveTextPresent,
    feedback,
  });

  const durationMs = Date.now() - startedAt;
  return {
    ...base,
    outcome: classification.outcome,
    signals,
    durationMs,
    ...(request ? { request } : {}),
    feedback: { kind: feedback.kind, ...(feedback.explicitError !== undefined ? { explicitError: feedback.explicitError } : {}), ...(feedback.text ? { text: feedback.text } : {}) },
    elementText: input.elementText,
  };
}
