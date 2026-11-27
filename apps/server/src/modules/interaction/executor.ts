import type { Page } from 'playwright';
import type {
  InteractionConfig,
  InteractionSignals,
  InteractionSkipReason,
  InteractionStep,
  InteractionStepLog,
  NetworkEntry,
} from '@uiai/shared';
import { logger } from '../../lib/logger.js';
import { decideStep, isDangerousElement } from './guard.js';
import { executeSubmitStep } from './submit.js';

/**
 * 交互执行器：按项目配置点击低风险元素，采集四类响应信号。
 * 只产出步骤结果，不做缺陷判定（判定在 rules/clickNoResponse.ts）。
 *
 * 约束：
 * - 所有页面内脚本必须是字符串（tsx/esbuild 的 keepNames 会往函数体注入 __name()，浏览器端不存在）；
 * - 观察器注入失败时不点击，避免在无观测能力时给出不可信结论；
 * - 任一步骤异常只降级该步骤，不使页面结果失败。
 */

export interface RunInteractionInput {
  page: Page;
  pageUrl: string;
  /** 当前页面的路由路径（project.routes[].path） */
  routePath: string;
  /** 项目当前生效的路由集合 */
  projectRoutePaths: readonly string[];
  interactionConfig: InteractionConfig;
  interactionEnabled: boolean;
  /** 运行期单页步数上限 */
  maxStepsPerPage: number;
  /** 供网络信号判定：点击前后接口请求数差值 */
  getRequestCount: () => number;
  /** 采集器网络日志（提交步骤据此定位请求方法/状态/失败原因） */
  networkLog: readonly NetworkEntry[];
  /** 仅首屏记录“所属页面已被删除”的存量步骤，避免每页重复 */
  includeUnmatchedSteps?: boolean;
}

export interface RunInteractionResult {
  log: InteractionStepLog[];
  /** 是否因点击导致路由变化（后续步骤已跳过） */
  navigated: boolean;
}

/** 单次轮询间隔（设计 §4：100ms） */
const POLL_INTERVAL_MS = 1000 / 10;
/** 点击动作自身的超时上限，避免元素不可交互时长时间阻塞 */
const CLICK_TIMEOUT_CAP_MS = 3000;

interface ProbeResult {
  ok: boolean;
  reason?: InteractionSkipReason;
  bbox?: { x: number; y: number; width: number; height: number };
  elementText?: string;
  ariaLabel?: string;
  title?: string;
  value?: string;
  message?: string;
}

/**
 * 元素检查 + 观察器注入（同一脚本内完成，减少往返与竞态）。
 * 返回 ok=true 时 window.__uiai 已就绪，可以点击；否则给出跳过原因。
 */
const PROBE_SCRIPT = (selector: string): string => `(() => {
  var selector = ${JSON.stringify(selector)};
  try {
    var el = document.querySelector(selector);
    if (!el) return { ok: false, reason: 'element_not_found' };
    var rect = el.getBoundingClientRect();
    var style = window.getComputedStyle(el);
    var opacity = Number(style.opacity);
    var visible = rect.width > 0 && rect.height > 0
      && style.visibility !== 'hidden' && style.display !== 'none'
      && (isNaN(opacity) || opacity > 0.01);
    var meta = {
      bbox: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      elementText: (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120),
      ariaLabel: (el.getAttribute('aria-label') || '').slice(0, 120),
      title: (el.getAttribute('title') || '').slice(0, 120),
      value: el.value === undefined || el.value === null ? '' : String(el.value).slice(0, 120)
    };
    if (!visible) return Object.assign({ ok: false, reason: 'not_visible' }, meta);
    var ariaDisabled = el.getAttribute('aria-disabled') === 'true';
    if (el.disabled === true || ariaDisabled) return Object.assign({ ok: false, reason: 'disabled' }, meta);
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    var topEl = document.elementFromPoint(cx, cy);
    if (topEl && topEl !== el && !el.contains(topEl) && !topEl.contains(el)) {
      return Object.assign({ ok: false, reason: 'covered_by_overlay' }, meta);
    }

    // ---- 观察器：DOM 变化 / 可见反馈 / 路由变化 ----
    var state = { domChanged: false, visibleFeedback: false, routeChanged: false, mutations: 0 };
    var nearTarget = function (node) {
      var cur = node;
      var depth = 0;
      while (cur && depth <= 3) {
        if (cur === el) return true;
        cur = cur.parentElement;
        depth += 1;
      }
      return false;
    };
    var isStateOnly = function (m) {
      if (m.type !== 'attributes') return false;
      var name = m.attributeName;
      if (name !== 'class' && name !== 'style' && name !== 'aria-pressed') return false;
      // 过滤点击元素自身及 3 层内祖先的样式/激活态变化（点击波纹、hover、focus 等）
      return nearTarget(m.target);
    };
    /**
     * live 区判定：节点自身或 ≤4 层祖先带 role=alert/status 或 aria-live。
     * 用于把 role=status 容器的 textContent 写入识别为可见反馈（设计 §4 裁定 e286f17）。
     */
    var isLiveRegion = function (node) {
      var cur = node;
      var depth = 0;
      while (cur && depth <= 4) {
        if (cur.getAttribute) {
          var role = cur.getAttribute('role');
          if (role === 'alert' || role === 'status') return true;
          if (cur.hasAttribute && cur.hasAttribute('aria-live')) return true;
        }
        cur = cur.parentElement;
        depth += 1;
      }
      return false;
    };
    var isVisibleElement = function (el) {
      if (!el || !el.getBoundingClientRect) return false;
      var box = el.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return false;
      var st = window.getComputedStyle(el);
      return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.01;
    };
    /**
     * 新增节点（元素新增 / textContent 写入新增文本节点）是否构成可见反馈：
     * live 区、点击目标附近、或新增可见元素。
     */
    var feedbackFromAdded = function (node) {
      if (!node) return false;
      var target = node.nodeType === 3 ? node.parentElement : node.nodeType === 1 ? node : null;
      if (!target) return false;
      // ①②③ 均要求可见：live 区与 nearTarget 也要按父元素判可见性（设计 §4 裁定 9013ec7）
      if (!isVisibleElement(target)) return false;
      if (isLiveRegion(target)) return true; // ① live 区文本变化
      if (nearTarget(target)) return true; // ② 点击目标附近
      // ③ 新增可见元素（文本节点无盒子，不计）；避免时钟/轮播等既有区域文本替换造成假响应
      return node.nodeType === 1;
    };
    /**
     * characterData：只认 live 区或点击目标附近的文本变化（不要求父元素可见即计入），
     * 避免页面角落普通文本刷新把“点死按钮”误判为 responded。
     */
    var feedbackFromTextChange = function (parent) {
      if (!parent || !isVisibleElement(parent)) return false;
      return isLiveRegion(parent) || nearTarget(parent);
    };
    var observer = new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i += 1) {
        var m = list[i];
        if (isStateOnly(m)) continue;
        state.domChanged = true;
        state.mutations += 1;
        var added = m.addedNodes ? Array.prototype.slice.call(m.addedNodes) : [];
        for (var j = 0; j < added.length; j += 1) {
          if (feedbackFromAdded(added[j])) state.visibleFeedback = true;
        }
        if (m.type === 'characterData' && feedbackFromTextChange(m.target.parentElement)) {
          state.visibleFeedback = true;
        }
      }
    });
    observer.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true
    });

    var startHref = location.href;
    var historyHits = 0;
    var historyWrappers = [];
    ['pushState', 'replaceState'].forEach(function (name) {
      var original = history[name];
      if (typeof original !== 'function') return;
      var wrapper = function () {
        try {
          return original.apply(this, arguments);
        } finally {
          historyHits += 1;
        }
      };
      history[name] = wrapper;
      historyWrappers.push({ name: name, wrapper: wrapper, original: original });
    });
    var onRouteEvent = function () { historyHits += 1; };
    window.addEventListener('hashchange', onRouteEvent);
    window.addEventListener('popstate', onRouteEvent);

    window.__uiai = {
      read: function () {
        return {
          domChanged: state.domChanged,
          visibleFeedback: state.visibleFeedback,
          routeChanged: location.href !== startHref || historyHits > 0,
          mutations: state.mutations
        };
      },
      stop: function () {
        try { observer.disconnect(); } catch (e) { /* 页面已卸载 */ }
        window.removeEventListener('hashchange', onRouteEvent);
        window.removeEventListener('popstate', onRouteEvent);
        // 还原 history 包装，避免同页多步嵌套累积（设计 §4 裁定 9013ec7）
        for (var w = historyWrappers.length - 1; w >= 0; w -= 1) {
          var rec = historyWrappers[w];
          if (history[rec.name] === rec.wrapper) history[rec.name] = rec.original;
        }
        historyWrappers.length = 0;
      }
    };

    return Object.assign({ ok: true }, meta);
  } catch (err) {
    return { ok: false, reason: 'probe_error', message: String((err && err.message) || err).slice(0, 200) };
  }
})()`;

const READ_SCRIPT = 'window.__uiai && window.__uiai.read ? window.__uiai.read() : null';
const STOP_SCRIPT =
  'try { window.__uiai && window.__uiai.stop && window.__uiai.stop(); } catch (e) { /* 已卸载 */ }';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function entryOf(step: InteractionStep, stepIndex: number): InteractionStepLog {
  return {
    stepIndex,
    type: step.type,
    label: step.label,
    selector: step.selector,
    routePath: step.routePath,
    outcome: 'skipped',
  };
}

function skipped(
  step: InteractionStep,
  stepIndex: number,
  reason: InteractionSkipReason,
  extra: Partial<InteractionStepLog> = {},
): InteractionStepLog {
  return { ...entryOf(step, stepIndex), outcome: reason === 'dangerous_selector' ? 'refused' : 'skipped', reason, ...extra };
}

/**
 * 是否构成响应：路由变化优先于 expect 类型（设计 §4 裁定 e286f17）——
 * 跳转本身就是最明确的响应，任何 expect 下都判 responded；未跳转时按 expect 选择信号。
 */
export function expected(signals: InteractionSignals, expect: InteractionStep['expect']): boolean {
  if (signals.routeChanged) return true;
  switch (expect ?? 'any') {
    case 'network':
      return signals.networkSent;
    case 'dom':
      return signals.domChanged;
    case 'route':
      return signals.routeChanged;
    case 'visible':
      return signals.visibleFeedback;
    default:
      return signals.domChanged || signals.networkSent || signals.routeChanged || signals.visibleFeedback;
  }
}

/** 读取四类信号；页面跳转导致上下文销毁时按“路由已变化”处理 */
async function readSignals(
  page: Page,
  urlBefore: string,
  requestsBefore: number,
  getRequestCount: () => number,
): Promise<InteractionSignals> {
  let domChanged = false;
  let visibleFeedback = false;
  let observerRoute = false;
  try {
    const remote = (await page.evaluate(READ_SCRIPT)) as
      | { domChanged?: boolean; visibleFeedback?: boolean; routeChanged?: boolean }
      | null;
    domChanged = Boolean(remote?.domChanged);
    visibleFeedback = Boolean(remote?.visibleFeedback);
    observerRoute = Boolean(remote?.routeChanged);
  } catch {
    // 页面跳转后执行上下文销毁：观察器读不到，按 URL 变化兜底
  }
  let pageRoute = false;
  try {
    pageRoute = page.url() !== urlBefore;
  } catch {
    pageRoute = true;
  }
  return {
    domChanged,
    networkSent: getRequestCount() > requestsBefore,
    routeChanged: observerRoute || pageRoute,
    visibleFeedback,
  };
}

/**
 * 执行本页面的全部交互步骤。
 * 页面内任一异常只降级该步骤或停止本页后续步骤，不抛出到 runner。
 */
export async function runInteractionSteps(input: RunInteractionInput): Promise<RunInteractionResult> {
  const {
    page,
    routePath,
    projectRoutePaths,
    interactionConfig,
    interactionEnabled,
    maxStepsPerPage,
    getRequestCount,
  } = input;
  const log: InteractionStepLog[] = [];
  const steps = interactionConfig.steps;

  // 存量配置引用已被删除的页面：不点击、不报缺陷，仅记录原因（仅首屏记录一次）
  if (input.includeUnmatchedSteps) {
    steps.forEach((step, index) => {
      if (!projectRoutePaths.includes(step.routePath)) {
        log.push(skipped(step, index, 'route_unmatched'));
      }
    });
  }

  const pageSteps = steps
    .map((step, index) => ({ step, index }))
    .filter((item) => item.step.routePath === routePath);

  let navigated = false;
  for (let order = 0; order < pageSteps.length; order += 1) {
    const { step, index } = pageSteps[order];
    if (navigated) {
      log.push(skipped(step, index, 'previous_step_navigated'));
      continue;
    }

    const decision = decideStep({
      step,
      pageRoutePath: routePath,
      projectRoutePaths,
      interactionEnabled,
      submitEnabled: interactionConfig.submitEnabled,
      maxStepsPerPage,
      pageStepIndex: order,
    });
    if (decision.action === 'skip') {
      log.push(skipped(step, index, decision.reason));
      continue;
    }

    if (page.isClosed()) {
      log.push(skipped(step, index, 'page_closed'));
      navigated = true;
      continue;
    }

    const timeoutMs = step.timeoutMs ?? 3000;
    let probe: ProbeResult;
    try {
      probe = (await page.evaluate(PROBE_SCRIPT(step.selector))) as ProbeResult;
    } catch (err) {
      log.push(
        skipped(step, index, 'probe_error', {
          elementText: undefined,
        }),
      );
      logger.warn({ err, selector: step.selector, routePath }, '交互观察器注入失败，已跳过该步骤');
      continue;
    }

    // 元素级危险动作复查：选择器中性但可见文本/aria-label/title/value 命中危险词时拒绝执行。
    // 必须在点击之前判定，且不依赖元素检查是否通过（可见且可点的危险按钮同样要拒绝）。
    if (isDangerousElement(probe)) {
      if (probe.ok) await page.evaluate(STOP_SCRIPT).catch(() => undefined);
      log.push(skipped(step, index, 'dangerous_selector', { elementText: probe.elementText, bbox: probe.bbox }));
      logger.warn({ selector: step.selector, routePath, elementText: probe.elementText }, '交互步骤命中危险动作，已拒绝执行');
      continue;
    }

    if (!probe.ok) {
      const reason = probe.reason ?? 'probe_error';
      log.push(
        skipped(step, index, reason, {
          elementText: probe.elementText,
          bbox: probe.bbox,
        }),
      );
      if (reason === 'probe_error') {
        logger.warn({ message: probe.message, selector: step.selector, routePath }, '交互观察器注入失败，未执行点击');
      }
      continue;
    }

    const bbox = probe.bbox;
    const elementText = probe.elementText;
    const requestsBefore = getRequestCount();
    const urlBefore = page.url();
    const startedAt = Date.now();

    // 填写步骤：写入固定测试值，不点击；后续步骤（如查询）在同一页面继续执行
    if (step.type === 'fill') {
      try {
        await page.locator(step.selector).first().fill(step.value ?? '', {
          timeout: Math.min(timeoutMs, CLICK_TIMEOUT_CAP_MS),
        });
      } catch (err) {
        await page.evaluate(STOP_SCRIPT).catch(() => undefined);
        log.push(skipped(step, index, 'click_failed', { bbox, elementText }));
        logger.warn({ err, selector: step.selector, routePath }, '交互步骤填写失败，已跳过');
        continue;
      }
      const signals = await readSignals(page, urlBefore, requestsBefore, getRequestCount);
      await page.evaluate(STOP_SCRIPT).catch(() => undefined);
      log.push({
        ...entryOf(step, index),
        outcome: expected(signals, step.expect) ? 'responded' : 'no-response',
        signals,
        durationMs: Date.now() - startedAt,
        bbox,
        elementText,
        expect: step.expect ?? 'any',
        timeoutMs,
      });
      if (signals.routeChanged) {
        navigated = true;
        break;
      }
      continue;
    }

    // 提交类步骤：复用同一套安全门与观察器，点击后在窗口内采集请求/响应/反馈。
    // 判定（S1~S7 → 缺陷）在 rules/formSubmit.ts，本处只产出事实与结论。
    if (step.type === 'submit') {
      const submitLog = await executeSubmitStep({
        page,
        step,
        stepIndex: index,
        bbox,
        elementText,
        networkLog: input.networkLog,
        getRequestCount,
        readSignals: () => readSignals(page, urlBefore, requestsBefore, getRequestCount),
      });
      await page.evaluate(STOP_SCRIPT).catch(() => undefined);
      log.push(submitLog);
      if (submitLog.signals?.routeChanged || submitLog.outcome === 'unobservable') {
        navigated = true;
        logger.info({ routePath, selector: step.selector }, '提交后页面导航（或整页提交），本页后续步骤停止');
      }
      continue;
    }

    try {
      await page.locator(step.selector).first().click({ timeout: Math.min(timeoutMs, CLICK_TIMEOUT_CAP_MS) });
    } catch (err) {
      await page.evaluate(STOP_SCRIPT).catch(() => undefined);
      log.push(skipped(step, index, 'click_failed', { bbox, elementText }));
      logger.warn(
        { err, selector: step.selector, routePath, message: (err as Error).message.split('\n')[0] },
        '交互步骤点击失败，已跳过',
      );
      continue;
    }

    // 100ms 轮询：命中期望信号或超时即结束，不跑满超时
    let signals = await readSignals(page, urlBefore, requestsBefore, getRequestCount);
    const deadline = startedAt + timeoutMs;
    while (!expected(signals, step.expect) && Date.now() < deadline) {
      await sleep(Math.max(0, Math.min(POLL_INTERVAL_MS, deadline - Date.now())));
      signals = await readSignals(page, urlBefore, requestsBefore, getRequestCount);
    }
    const durationMs = Date.now() - startedAt;
    await page.evaluate(STOP_SCRIPT).catch(() => undefined);

    log.push({
      ...entryOf(step, index),
      outcome: expected(signals, step.expect) ? 'responded' : 'no-response',
      signals,
      durationMs,
      bbox,
      elementText,
      expect: step.expect ?? 'any',
      timeoutMs,
    });

    if (signals.routeChanged) {
      navigated = true;
      logger.info({ routePath, selector: step.selector }, '交互导致路由变化，本页后续步骤停止');
    }
  }

  return { log, navigated };
}
