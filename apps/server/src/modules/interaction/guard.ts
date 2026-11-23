import type { InteractionSkipReason, InteractionStep } from '@uiai/shared';
import { isDangerousStepText } from '@uiai/shared';

/**
 * 交互步骤安全门：纯函数，只做判定不做浏览器操作，便于单测与审查。
 * 运行期元素级检查（存在/可见/禁用/遮挡）需要浏览器，由 executor 完成后回填原因。
 */

export type GuardDecision = { action: 'execute' } | { action: 'skip'; reason: InteractionSkipReason };

export interface GuardContext {
  step: InteractionStep;
  /** 当前巡检页面的路由路径 */
  pageRoutePath: string;
  /** 项目当前生效的路由集合；可能与配置期不同（路由被删除后存量步骤仍存在） */
  projectRoutePaths: readonly string[];
  /** 全局交互开关（INTERACTION_ENABLED） */
  interactionEnabled: boolean;
  /** 项目是否显式启用表单提交 */
  submitEnabled: boolean;
  /** 运行期单页步数上限（配置上限与环境硬上限取小） */
  maxStepsPerPage: number;
  /** 该步骤在页面步骤序列内的序号（从 0 开始） */
  pageStepIndex: number;
}

/**
 * 判定顺序（设计 §3）：
 * 路由匹配 → 全局开关 → 提交开关 → 步数上限 → 危险选择器 → 元素检查（executor）。
 * route_unmatched 先于 route_mismatch：前者表示步骤所属页面已从项目移除，后者表示步骤不属于当前页。
 */
export function decideStep(ctx: GuardContext): GuardDecision {
  if (!ctx.projectRoutePaths.includes(ctx.step.routePath)) {
    return { action: 'skip', reason: 'route_unmatched' };
  }
  if (ctx.step.routePath !== ctx.pageRoutePath) {
    return { action: 'skip', reason: 'route_mismatch' };
  }
  if (!ctx.interactionEnabled) {
    return { action: 'skip', reason: 'globally_disabled' };
  }
  if (ctx.step.type === 'submit' && !ctx.submitEnabled) {
    return { action: 'skip', reason: 'submit_disabled' };
  }
  if (ctx.pageStepIndex >= ctx.maxStepsPerPage) {
    return { action: 'skip', reason: 'step_limit' };
  }
  if (isDangerousStepText(ctx.step.selector)) {
    return { action: 'skip', reason: 'dangerous_selector' };
  }
  return { action: 'execute' };
}

/** 运行期对元素可见文本/aria-label/title/value 的危险动作复查（选择器本身可能不含危险词） */
export function isDangerousElement(meta: {
  elementText?: string;
  ariaLabel?: string;
  title?: string;
  value?: string;
}): boolean {
  return [meta.elementText, meta.ariaLabel, meta.title, meta.value].some((value) => isDangerousStepText(value));
}
