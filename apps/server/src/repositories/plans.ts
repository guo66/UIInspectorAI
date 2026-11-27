import { createHash, randomUUID } from 'node:crypto';
import {
  canonicalizePath,
  InspectionPlanSchema,
  type InspectionPlanDto,
  type InteractionConfig,
  type InteractionStep,
  type PlanPage,
  type RouteConfig,
} from '@uiai/shared';
import { getDb } from '../db/index.js';
import { badRequest, notFound } from '../lib/errors.js';

interface PlanRow {
  id: string;
  project_id: string;
  revision: number;
  status: string;
  plan_json: string;
  created_by: string;
  source: string | null;
  created_at: string;
  activated_at: string | null;
}

function parsePlan(raw: string): InspectionPlanDto['plan'] {
  try {
    return InspectionPlanSchema.parse(JSON.parse(raw));
  } catch {
    return { version: 1, submitEnabled: false, pages: [] };
  }
}

function toDto(row: PlanRow): InspectionPlanDto {
  return {
    id: row.id,
    projectId: row.project_id,
    revision: row.revision,
    status: row.status as InspectionPlanDto['status'],
    plan: parsePlan(row.plan_json),
    createdBy: row.created_by === 'agent' ? 'agent' : 'human',
    source: row.source === 'discovery' ? 'discovery' : row.source === 'manual' ? 'manual' : null,
    createdAt: row.created_at,
    activatedAt: row.activated_at,
  };
}

/** 把项目交互步骤挂到已有方案页上（发现草稿用） */
export function applyInteractionConfig(
  pages: PlanPage[],
  interactionConfig?: InteractionConfig | null,
): PlanPage[] {
  const stepsByPath = new Map<string, InteractionStep[]>();
  for (const step of interactionConfig?.steps ?? []) {
    const list = stepsByPath.get(step.routePath) ?? [];
    if (list.length < 5) list.push(step);
    stepsByPath.set(step.routePath, list);
  }
  return pages.map((page) => ({ ...page, steps: stepsByPath.get(page.path) ?? [] }));
}

/** 路由 → 方案页面：按 canonical 去重，同 canonical 只保留首个可访问路径 */
export function buildPlanPages(
  routes: readonly RouteConfig[],
  interactionConfig?: InteractionConfig | null,
): PlanPage[] {
  const usedIds = new Set<string>();
  const usedCanonical = new Set<string>();
  const pages: PlanPage[] = [];
  const stepsByPath = new Map<string, InteractionStep[]>();
  for (const step of interactionConfig?.steps ?? []) {
    const list = stepsByPath.get(step.routePath) ?? [];
    if (list.length < 5) list.push(step);
    stepsByPath.set(step.routePath, list);
  }

  for (const route of routes) {
    const canonical = canonicalizePath(route.path);
    if (usedCanonical.has(canonical)) continue;
    usedCanonical.add(canonical);

    const base = createHash('sha1').update(canonical).digest('hex').slice(0, 10);
    let id = base;
    let suffix = 1;
    while (usedIds.has(id)) id = `${base}-${suffix++}`;
    usedIds.add(id);

    pages.push({
      id,
      name: route.name,
      path: route.path,
      canonical,
      enabled: true,
      steps: stepsByPath.get(route.path) ?? [],
      states: [],
    });
    if (pages.length >= 100) break;
  }
  return pages;
}

function clonePage(page: PlanPage): PlanPage {
  return {
    ...page,
    steps: page.steps.map((step) => ({ ...step })),
    states: page.states.map((state) => ({ ...state, steps: state.steps.map((step) => ({ ...step })) })),
  };
}

function rewriteSteps(steps: InteractionStep[] | undefined, routePath: string): InteractionStep[] {
  return (steps ?? []).slice(0, 5).map((step) => ({ ...step, routePath }));
}

function rewriteStates(states: PlanPage['states'] | undefined, routePath: string): PlanPage['states'] {
  return (states ?? []).slice(0, 40).map((state) => ({ ...state, steps: rewriteSteps(state.steps, routePath) }));
}

/** 方案级约束：步骤总量上限 + 提交步骤必须显式开启写操作 */
function assertPlanLimits(pages: PlanPage[], submitEnabled: boolean): void {
  const totalSteps = pages.reduce(
    (sum, page) => sum + page.steps.length + page.states.reduce((count, state) => count + state.steps.length, 0),
    0,
  );
  if (totalSteps > 80) throw badRequest('交互步骤总数不能超过 80');
  const hasSubmit = pages.some((page) =>
    [...page.steps, ...page.states.flatMap((state) => state.steps)].some((step) => step.type === 'submit'),
  );
  if (!submitEnabled && hasSubmit) throw badRequest('存在提交步骤时必须开启允许提交');
}

/** 页面 ID 冲突时追加序号，保证同一方案内唯一 */
function uniquePageId(base: string, used: Set<string>): string {
  let id = base;
  let suffix = 1;
  while (used.has(id)) id = `${base}-${suffix++}`;
  return id;
}

export function listPlans(projectId: string): InspectionPlanDto[] {
  const rows = getDb()
    .prepare('SELECT * FROM inspection_plans WHERE project_id = ? ORDER BY revision DESC')
    .all(projectId) as PlanRow[];
  return rows.map(toDto);
}

export function getPlan(projectId: string, planId: string): InspectionPlanDto | null {
  const row = getDb()
    .prepare('SELECT * FROM inspection_plans WHERE project_id = ? AND id = ?')
    .get(projectId, planId) as PlanRow | undefined;
  return row ? toDto(row) : null;
}

export function getActivePlan(projectId: string): InspectionPlanDto | null {
  const row = getDb()
    .prepare(
      `SELECT pl.* FROM inspection_plans pl
       JOIN projects p ON p.active_plan_id = pl.id
       WHERE p.id = ?`,
    )
    .get(projectId) as PlanRow | undefined;
  return row ? toDto(row) : null;
}

/** 编辑入口：返回可编辑草稿；没有草稿时从当前执行方案复制一份 */
export function ensureDraftPlan(
  projectId: string,
  routes: readonly RouteConfig[],
  interactionConfig?: InteractionConfig | null,
): InspectionPlanDto {
  const draft = listPlans(projectId).find((plan) => plan.status === 'draft');
  if (draft) return draft;
  const active = ensureActivePlan(projectId, routes, interactionConfig);
  return createPlan(projectId, active.plan.pages.map(clonePage), {
    createdBy: 'human',
    source: 'manual',
    submitEnabled: active.plan.submitEnabled,
  });
}

export function createPlan(
  projectId: string,
  pages: PlanPage[],
  options: {
    createdBy?: 'human' | 'agent';
    source?: 'manual' | 'discovery';
    submitEnabled?: boolean;
  } = {},
): InspectionPlanDto {
  const db = getDb();
  const row = db
    .prepare('SELECT COALESCE(MAX(revision), 0) AS revision FROM inspection_plans WHERE project_id = ?')
    .get(projectId) as { revision: number };
  const plan = { version: 1 as const, submitEnabled: options.submitEnabled ?? false, pages };
  const id = randomUUID();
  db.prepare(
    `INSERT INTO inspection_plans
      (id, project_id, revision, status, plan_json, created_by, source, created_at, activated_at)
     VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, NULL)`,
  ).run(
    id,
    projectId,
    row.revision + 1,
    JSON.stringify(plan),
    options.createdBy ?? 'human',
    options.source ?? 'manual',
    new Date().toISOString(),
  );
  return getPlan(projectId, id) as InspectionPlanDto;
}

export function activatePlan(projectId: string, planId: string): InspectionPlanDto {
  const plan = getPlan(projectId, planId);
  if (!plan) throw notFound('巡检方案不存在');
  const db = getDb();
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(
      "UPDATE inspection_plans SET status = 'archived' WHERE project_id = ? AND status = 'active'",
    ).run(projectId);
    db.prepare(
      "UPDATE inspection_plans SET status = 'active', activated_at = ? WHERE project_id = ? AND id = ?",
    ).run(now, projectId, planId);
    // 方案成为执行来源：项目 routes 与交互配置跟随方案，避免下次保存项目时用旧配置覆盖方案
    const routes = plan.plan.pages.map((page) => ({ name: page.name, path: page.path }));
    const interactionConfig = {
      version: 1,
      submitEnabled: plan.plan.submitEnabled,
      steps: plan.plan.pages.flatMap((page) => page.steps).slice(0, 25),
    };
    db.prepare(
      'UPDATE projects SET active_plan_id = ?, routes = ?, interaction_config = ?, updated_at = ? WHERE id = ?',
    ).run(planId, JSON.stringify(routes), JSON.stringify(interactionConfig), now, projectId);
  })();
  return getPlan(projectId, planId) as InspectionPlanDto;
}

/** 新一轮发现前归档旧草稿，避免草稿堆积 */
export function archiveDrafts(projectId: string): void {
  getDb()
    .prepare("UPDATE inspection_plans SET status = 'archived' WHERE project_id = ? AND status = 'draft'")
    .run(projectId);
}

export interface DraftPageInput {
  id: string;
  name: string;
  enabled: boolean;
  steps?: InteractionStep[];
  states?: PlanPage['states'];
}

export interface ReplacePageInput {
  id?: string;
  name: string;
  path: string;
  enabled: boolean;
  steps?: InteractionStep[];
  states?: PlanPage['states'];
}

/** 只允许编辑草稿：页面身份/path 不变，可改名、启停、编辑步骤与状态 */
export function updateDraftPlan(
  projectId: string,
  planId: string,
  pages: DraftPageInput[],
  submitEnabled?: boolean,
): InspectionPlanDto {
  const plan = getPlan(projectId, planId);
  if (!plan) throw notFound('巡检方案不存在');
  if (plan.status !== 'draft') throw badRequest('只能编辑草稿方案');

  const byId = new Map(pages.map((page) => [page.id, page]));
  const merged = plan.plan.pages.map((page) => {
    const input = byId.get(page.id);
    if (!input) return page;
    return {
      ...page,
      name: input.name,
      enabled: input.enabled,
      steps: input.steps === undefined ? page.steps : rewriteSteps(input.steps, page.path),
      states: input.states === undefined ? page.states : rewriteStates(input.states, page.path),
    };
  });

  const nextSubmit = submitEnabled ?? plan.plan.submitEnabled;
  assertPlanLimits(merged, nextSubmit);

  getDb()
    .prepare('UPDATE inspection_plans SET plan_json = ? WHERE project_id = ? AND id = ?')
    .run(JSON.stringify({ ...plan.plan, submitEnabled: nextSubmit, pages: merged }), projectId, planId);
  return getPlan(projectId, planId) as InspectionPlanDto;
}

/**
 * 整表保存草稿页面：支持手动新增/删除页面。
 * 旧页面按 id（其次 canonical）匹配以保留已发现的交互，路径变化时同步改写步骤的 routePath。
 */
export function replaceDraftPlanPages(
  projectId: string,
  planId: string,
  pages: ReplacePageInput[],
  submitEnabled?: boolean,
): InspectionPlanDto {
  const plan = getPlan(projectId, planId);
  if (!plan) throw notFound('巡检方案不存在');
  if (plan.status !== 'draft') throw badRequest('只能编辑草稿方案');

  const previousById = new Map(plan.plan.pages.map((page) => [page.id, page]));
  const previousByCanonical = new Map(plan.plan.pages.map((page) => [page.canonical, page]));
  const usedCanonical = new Set<string>();
  const usedIds = new Set<string>();
  const next: PlanPage[] = [];

  for (const input of pages.slice(0, 100)) {
    const canonical = canonicalizePath(input.path);
    if (usedCanonical.has(canonical)) continue;
    usedCanonical.add(canonical);

    const previous = input.id ? previousById.get(input.id) : previousByCanonical.get(canonical);
    const base = buildPlanPages([{ name: input.name, path: input.path }])[0];
    if (!base) continue;
    const id = uniquePageId(previous?.id ?? base.id, usedIds);
    usedIds.add(id);

    next.push({
      id,
      name: input.name,
      path: input.path,
      canonical,
      enabled: input.enabled,
      steps: input.steps === undefined ? rewriteSteps(previous?.steps, input.path) : rewriteSteps(input.steps, input.path),
      states:
        input.states === undefined ? rewriteStates(previous?.states, input.path) : rewriteStates(input.states, input.path),
    });
  }

  if (next.length === 0) throw badRequest('至少保留一个巡检页面');

  const nextSubmit = submitEnabled ?? plan.plan.submitEnabled;
  assertPlanLimits(next, nextSubmit);

  getDb()
    .prepare('UPDATE inspection_plans SET plan_json = ? WHERE project_id = ? AND id = ?')
    .run(JSON.stringify({ ...plan.plan, submitEnabled: nextSubmit, pages: next }), projectId, planId);
  return getPlan(projectId, planId) as InspectionPlanDto;
}

/** 清理草稿重复状态：同一组步骤只留一条；被“入口 → 内部动作”覆盖的入口状态删除 */
export function dedupeDraftPlan(projectId: string, planId: string): InspectionPlanDto {
  const plan = getPlan(projectId, planId);
  if (!plan) throw notFound('巡检方案不存在');
  if (plan.status !== 'draft') throw badRequest('只能清理草稿方案');

  const pages = plan.plan.pages.map((page) => {
    const kept: PlanPage['states'] = [];
    const stepKeys = new Set<string>();
    const names = new Set<string>();
    const coveredNames = new Set(
      page.states
        .filter((state) => state.name.includes(' → '))
        .map((state) => state.name.split(' → ')[0]),
    );
    for (const state of page.states) {
      // 只点了“新增”但没有保存步骤的写状态不可执行，直接丢弃
      if (state.kind === 'write' && state.steps.length < 2) continue;
      if (coveredNames.has(state.name) && !state.name.includes(' → ')) continue;
      const normalizedName = state.name.replace(/^打开/, '').replace(/或/g, '');
      if (names.has(normalizedName)) continue;
      const stepKey = state.steps
        .map((step) => `${step.type}|${step.selector}|${step.value ?? ''}`)
        .join('>');
      if (stepKeys.has(stepKey)) continue;
      names.add(normalizedName);
      stepKeys.add(stepKey);
      kept.push(state);
    }
    return { ...page, states: kept };
  });

  getDb()
    .prepare('UPDATE inspection_plans SET plan_json = ? WHERE project_id = ? AND id = ?')
    .run(JSON.stringify({ ...plan.plan, pages }), projectId, planId);
  return getPlan(projectId, planId) as InspectionPlanDto;
}

function samePages(
  plan: InspectionPlanDto,
  routes: readonly RouteConfig[],
  interactionConfig?: InteractionConfig | null,
): boolean {
  const pages = buildPlanPages(routes, interactionConfig);
  if (plan.plan.submitEnabled !== (interactionConfig?.submitEnabled ?? false)) return false;
  if (pages.length !== plan.plan.pages.length) return false;
  return pages.every((page, index) => {
    const current = plan.plan.pages[index];
    return (
      page.path === current.path &&
      page.name === current.name &&
      page.canonical === current.canonical &&
      JSON.stringify(page.steps) === JSON.stringify(current.steps)
    );
  });
}

/** 项目页面/交互配置变更时同步出新版本；未变则保留当前方案（含手工禁用状态） */
export function syncPlanFromRoutes(
  projectId: string,
  routes: readonly RouteConfig[],
  interactionConfig?: InteractionConfig | null,
): InspectionPlanDto {
  const active = getActivePlan(projectId);
  if (active && samePages(active, routes, interactionConfig)) return active;
  archiveDrafts(projectId);
  // 仅步骤/配置变化时保留原方案的启停状态；页面结构变化则回到默认启用
  const pages = buildPlanPages(routes, interactionConfig).map((page) => {
    const previous = active?.plan.pages.find((item) => item.canonical === page.canonical);
    return previous ? { ...page, enabled: previous.enabled, states: previous.states } : page;
  });
  const plan = createPlan(projectId, pages, {
    createdBy: 'human',
    source: 'manual',
    submitEnabled: interactionConfig?.submitEnabled ?? false,
  });
  return activatePlan(projectId, plan.id);
}

export function ensureActivePlan(
  projectId: string,
  routes: readonly RouteConfig[],
  interactionConfig?: InteractionConfig | null,
): InspectionPlanDto {
  const active = getActivePlan(projectId);
  // 存量方案可能没有步骤字段：与当前项目配置不一致时自动生成新版本
  if (active && samePages(active, routes, interactionConfig)) return active;
  return syncPlanFromRoutes(projectId, routes, interactionConfig);
}
