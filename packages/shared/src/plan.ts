import { z } from 'zod';
import { InteractionStepSchema } from './enhancement.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX_RE = /^[0-9a-f]{16,}$/i;

function canonicalSegment(segment: string): string {
  if (UUID_RE.test(segment) || /^\d+$/.test(segment) || HEX_RE.test(segment)) return ':id';
  return segment;
}

/**
 * 页面身份归一：去掉查询串，把 UUID/数字/长十六进制段替换为 :id，保留 hash 路由。
 * 例：/orders/123?tab=1 → /orders/:id；/login#/workpanel → /login#/workpanel
 */
export function canonicalizePath(input: string): string {
  let url: URL;
  try {
    url = new URL(input, 'http://plan.local');
  } catch {
    return input;
  }

  const pathname = url.pathname.split('/').map(canonicalSegment).join('/') || '/';
  if (!url.hash) return pathname;

  const hashPath = url.hash
    .slice(1)
    .split('?')[0]
    .split('/')
    .map(canonicalSegment)
    .join('/');
  return `${pathname}#${hashPath}`;
}

export const PlanStateSchema = z.object({
  /** 同页状态 ID；与页面 path 一起定位一个视觉/交互状态 */
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(60),
  enabled: z.boolean().default(true),
  /** AI 给出的巡检理由，仅供人工确认 */
  reason: z.string().trim().max(200).optional(),
  /** 交互类型，用于 UI 标记与后续分页校验 */
  kind: z.enum(['query', 'tab', 'favorite', 'pagination', 'write', 'other']).optional(),
  /** 关注/收藏等会写后端的交互 */
  sideEffect: z.boolean().optional(),
  /** 从页面加载后到达该状态的步骤 */
  steps: z.array(InteractionStepSchema).min(1).max(5),
});
export type PlanState = z.infer<typeof PlanStateSchema>;

export const PlanPageSchema = z.object({
  /** 稳定 ID：canonical 的哈希前缀；同 canonical 只保留一页 */
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(60),
  /** 实际访问路径，保留查询串 */
  path: z.string().trim().min(1).max(500),
  canonical: z.string().trim().min(1).max(500),
  enabled: z.boolean().default(true),
  /** 该页的交互步骤；routePath 恒等于 path */
  steps: z.array(InteractionStepSchema).max(5).default([]),
  /** 同一 path 下的交互状态（弹窗/Tab/查询结果等），执行时各生成一条页面结果 */
  states: z.array(PlanStateSchema).max(40).default([]),
});
export type PlanPage = z.infer<typeof PlanPageSchema>;

export const InspectionPlanSchema = z.object({
  version: z.literal(1),
  /** 表单提交开关，随方案冻结 */
  submitEnabled: z.boolean().default(false),
  pages: z.array(PlanPageSchema).max(100),
  notes: z.string().max(2000).optional(),
});
export type InspectionPlan = z.infer<typeof InspectionPlanSchema>;

export const PLAN_STATUSES = ['draft', 'active', 'archived'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const InspectionPlanDtoSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  revision: z.number().int().positive(),
  status: z.enum(PLAN_STATUSES),
  plan: InspectionPlanSchema,
  createdBy: z.enum(['human', 'agent']),
  source: z.enum(['manual', 'discovery']).nullable().optional(),
  createdAt: z.string(),
  activatedAt: z.string().nullable(),
});
export type InspectionPlanDto = z.infer<typeof InspectionPlanDtoSchema>;
