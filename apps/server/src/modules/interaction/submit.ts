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
 * 表单提交执行与事实采集（设计 §5、§9-7、§9-8）。
 * 只采集“是否发出请求 / 响应状态 / 可见反馈变化 / 错误提示”这些事实并归类为 S1~S7，
 * 不做业务数据校验；是否算缺陷由 rules/formSubmit.ts 按 severity 映射判定。
 *
 * 零误报约束（T6 审查 B1/B2 + 架构师裁定 §9-7/§9-8）：
 * - S7 只认与本次提交对应的请求：点击后同源、且是窗口内首个写方法（POST/PUT/PATCH/DELETE）请求；
 *   窗口内无关的失败请求（跨域探测、其他组件）不得抢占 S7，也不得提前结束观察；
 * - S3/S5 的可见反馈必须基于“提交前后变化”，页面静态存在的 live 文案不算成功反馈；
 * - 整页表单提交（document 请求，或 URL 变化且无 xhr 提交）记为 unobservable，不判 S1/S7、不产生缺陷。
 *
 * 其他约束：只在项目显式启用提交时被调用（安全门在 executor 内先执行）；不读响应体；
 * 观察窗口内失败只影响该步骤结论，不抛出到 runner。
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

/** 写方法：视为提交类请求；GET 仅在无写请求时兜底 */
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const API_TYPES = new Set(['xhr', 'fetch']);

/** 是否为接口请求（xhr/fetch）；失败请求的 resourceType 可能缺失 */
const isApiEntry = (entry: NetworkEntry): boolean =>
  Boolean(entry.resourceType && API_TYPES.has(entry.resourceType));

/** 同源判定：解析失败按不同源处理，避免把无关请求当提交请求 */
export function isSameOrigin(url: string, origin: string): boolean {
  try {
    return Boolean(origin) && new URL(url).origin === origin;
  } catch {
    return false;
  }
}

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

/**
 * 读取 live 区域文本快照：role=status/alert 或 aria-live≠off 的可见元素。
 * 只取文本并折叠空白；用于提交前后差分（静态文案本身不算反馈）。
 */
const LIVE_TEXT_SCRIPT = `(() => {
  var texts = [];
  var nodes = document.querySelectorAll('[role="status"],[role="alert"],[aria-live]');
  for (var i = 0; i < nodes.length && texts.length < 5; i += 1) {
    var el = nodes[i];
    var role = el.getAttribute('role');
    var live = el.getAttribute('aria-live');
    // aria-live="off" 表示不播报，不作为反馈区域（审查 P2）
    if (live && live.toLowerCase() === 'off' && role !== 'alert' && role !== 'status') continue;
    if (!el.getBoundingClientRect) continue;
    var box = el.getBoundingClientRect();
    var style = window.getComputedStyle(el);
    var visible = box.width > 0 && box.height > 0
      && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.01;
    if (!visible) continue;
    var text = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
    if (text) texts.push(text);
  }
  return texts.join(' ').slice(0, ${FEEDBACK_TEXT_MAX});
})()`;

async function readLiveText(page: Page): Promise<string> {
  try {
    return String((await page.evaluate(LIVE_TEXT_SCRIPT)) ?? '');
  } catch {
    // 页面已导航/上下文销毁：返回空快照，导航本身由 isNavigationFacts 判定
    return '';
  }
}

export interface FeedbackDiff extends SubmitFeedback {
  /** 提交前后 live 区域文本是否发生变化 */
  changed: boolean;
}

/**
 * 提交前后 live 文本差分（设计 §9-8 ②）：只有文本新增或变化才计入反馈，
 * 静态存在的“上次保存成功”等文案不得判为成功反馈。
 */
export function diffLiveText(before: string, after: string): FeedbackDiff {
  const normalizedBefore = String(before ?? '').trim();
  const normalizedAfter = String(after ?? '').trim();
  if (!normalizedAfter || normalizedAfter === normalizedBefore) {
    return { kind: 'none', changed: false };
  }
  const explicit = EXPLICIT_ERROR_PATTERN.test(normalizedAfter);
  return {
    kind: explicit ? 'error' : 'success',
    explicitError: explicit,
    text: normalizedAfter.slice(0, FEEDBACK_TEXT_MAX),
    changed: true,
  };
}

/** 提交事实：判定 S1~S7 的最小输入集（导出便于单测） */
export interface SubmitFacts {
  /** 观察窗口内是否出现新的 xhr/fetch/document 请求 */
  requestSent: boolean;
  /** 选中的提交请求 URL/方法/状态 */
  request?: SubmitRequestInfo;
  /** 是否存在可见反馈变化 */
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

/**
 * 从新产生的网络日志里挑选“本次提交的请求”（设计 §9-8 ①）：
 * 只看同源 xhr/fetch；以窗口内**首个写方法请求**为准，GET 仅在无写请求时兜底。
 * 失败只对选中的提交请求成立——窗口内其它失败请求（跨域探测、其他组件）不得抢占 S7；
 * 若同窗口已观察到写方法的成功响应，则忽略失败请求（B1 假阳性修法）。
 */
export function pickSubmitRequest(
  entries: readonly NetworkEntry[],
  pageOrigin: string,
): SubmitRequestInfo | undefined {
  const candidates = entries.filter(isApiEntry).filter((entry) => isSameOrigin(entry.url, pageOrigin));
  if (candidates.length === 0) return undefined;

  const toInfo = (entry: NetworkEntry): SubmitRequestInfo => ({
    url: entry.url.slice(0, 500),
    ...(entry.method ? { method: entry.method } : {}),
    ...(entry.status !== undefined ? { status: entry.status } : {}),
    ...(entry.durationMs !== undefined ? { durationMs: entry.durationMs } : {}),
  });

  const writes = candidates.filter((entry) => WRITE_METHODS.has(entry.method ?? ''));
  const primary = writes[0];
  if (primary) {
    if (primary.failure) {
      const okWrite = writes.find(
        (entry) => typeof entry.status === 'number' && entry.status >= 200 && entry.status < 300,
      );
      if (okWrite) return toInfo(okWrite);
      return { ...toInfo(primary), failure: primary.failure.slice(0, 120) };
    }
    return toInfo(primary);
  }

  const getEntry = candidates.find((entry) => (entry.method ?? 'GET') === 'GET');
  if (!getEntry) return undefined;
  if (getEntry.failure) return { ...toInfo(getEntry), failure: getEntry.failure.slice(0, 120) };
  return toInfo(getEntry);
}

export interface NavigationFacts {
  /** 窗口内出现同源 document 请求 */
  documentRequest: boolean;
  /** 页面 URL 相对点击前发生变化（或执行上下文已销毁） */
  urlChanged: boolean;
  /** 是否已观察到 xhr/fetch 提交请求 */
  requestSent: boolean;
}

/**
 * 整页提交判定（设计 §9-7）：document 请求，或 URL 变化且没有 xhr 提交请求
 * （经典 `<form method=post>` 导航）。此情形响应与反馈不可观测，记 unobservable。
 */
export function isNavigationFacts(facts: NavigationFacts): boolean {
  if (facts.documentRequest) return true;
  return facts.urlChanged && !facts.requestSent;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 执行一个提交步骤：点击 → 在窗口内采集请求/响应/反馈变化 → 输出 S1~S7 或 unobservable。
 * 返回可直接写入 interaction_log 的步骤记录；异常只降级为 skipped/click_failed。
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

  let pageOrigin = '';
  let pageUrlBefore = '';
  try {
    pageOrigin = new URL(page.url()).origin;
    pageUrlBefore = page.url();
  } catch {
    // 极端情况下读取失败：同源过滤退化为空，导航判定依赖 document 请求
  }

  const logLengthBefore = input.networkLog.length;
  const requestsBefore = input.getRequestCount();
  // 点击前快照 live 文案：只有变化才算反馈（设计 §9-8 ②）
  const liveTextBefore = await readLiveText(page);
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
  let feedback: FeedbackDiff = { kind: 'none', changed: false };
  let signals: InteractionSignals = { domChanged: false, networkSent: false, routeChanged: false, visibleFeedback: false };
  let requestSent = false;

  const finish = (entry: InteractionStepLog): InteractionStepLog => ({
    ...entry,
    durationMs: Date.now() - startedAt,
    ...(input.elementText ? { elementText: input.elementText } : {}),
  });

  while (Date.now() < deadline) {
    const fresh = input.networkLog.slice(logLengthBefore);
    request = pickSubmitRequest(fresh, pageOrigin) ?? request;
    requestSent = requestSent || input.getRequestCount() > requestsBefore || fresh.some(isApiEntry);
    signals = await input.readSignals();
    feedback = diffLiveText(liveTextBefore, await readLiveText(page));

    const documentEntry = fresh.find(
      (entry) => entry.resourceType === 'document' && isSameOrigin(entry.url, pageOrigin),
    );
    let urlChanged = false;
    try {
      urlChanged = pageUrlBefore !== '' && page.url() !== pageUrlBefore;
    } catch {
      urlChanged = true;
    }
    // 执行上下文销毁（跳转中）时 readSignals 会把 routeChanged 置真；此时若无 xhr 提交请求，同样视为整页导航
    const navigation = isNavigationFacts({
      documentRequest: Boolean(documentEntry),
      urlChanged: urlChanged || (signals.routeChanged && !requestSent),
      requestSent,
    });
    if (navigation) {
      const navInfo: SubmitRequestInfo = documentEntry
        ? {
            url: documentEntry.url.slice(0, 500),
            ...(documentEntry.method ? { method: documentEntry.method } : {}),
            ...(documentEntry.status !== undefined ? { status: documentEntry.status } : {}),
            navigation: true,
          }
        : { navigation: true };
      return finish({
        ...base,
        outcome: 'unobservable',
        reason: 'navigation_after_submit',
        signals,
        request: navInfo,
        feedback: { kind: 'none' },
      });
    }

    if (request?.failure) break; // S7：选中的提交请求失败（无关失败已在 pick 中过滤）
    if (request?.status !== undefined && (feedback.changed || signals.visibleFeedback)) {
      break; // 已有响应与反馈变化，无需跑满窗口
    }
    await sleep(Math.min(SUBMIT_POLL_INTERVAL_MS, Math.max(0, deadline - Date.now())));
  }

  if (!feedback.changed) feedback = diffLiveText(liveTextBefore, await readLiveText(page));

  const classification = classifySubmit({
    requestSent: requestSent || signals.networkSent,
    request,
    visibleFeedback: feedback.changed || signals.visibleFeedback,
    feedback,
  });

  return finish({
    ...base,
    outcome: classification.outcome,
    signals,
    ...(request ? { request } : {}),
    feedback: {
      kind: feedback.kind,
      ...(feedback.explicitError !== undefined ? { explicitError: feedback.explicitError } : {}),
      ...(feedback.text ? { text: feedback.text } : {}),
    },
  });
}
