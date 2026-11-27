import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { InteractionStepSchema, PlanStateSchema, StorageStateSchema } from '@uiai/shared';
import { badRequest, notFound } from '../lib/errors.js';
import { ok } from '../lib/http.js';
import { parseId, parseWith } from '../lib/validate.js';
import { getProjectOrThrow } from '../repositories/projects.js';
import {
  activatePlan,
  applyInteractionConfig,
  archiveDrafts,
  createPlan,
  dedupeDraftPlan,
  ensureActivePlan,
  ensureDraftPlan,
  getPlan,
  listPlans,
  replaceDraftPlanPages,
  updateDraftPlan,
} from '../repositories/plans.js';
import { discoverProjectPages } from '../modules/plan/discover.js';
import { listPageElements } from '../modules/plan/elements.js';
import { discoverInteractions } from '../modules/plan/interactionDiscover.js';

const DiscoverBodySchema = z.object({
  storageState: StorageStateSchema.optional(),
});

const DiscoverInteractionsBodySchema = DiscoverBodySchema.extend({
  /** 只发现指定页面的交互（页面卡片上的「发现交互」） */
  path: z.string().trim().min(1).max(500).optional(),
});

const ReplacePagesBodySchema = z.object({
  pages: z
    .array(
      z.object({
        id: z.string().min(1).max(64).optional(),
        name: z.string().trim().min(1).max(60),
        path: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .refine((value) => value.startsWith('/') || /^https?:\/\//i.test(value), '页面路径需以 / 开头或为完整 URL'),
        enabled: z.boolean(),
        steps: z.array(InteractionStepSchema).max(5).optional(),
        states: z.array(PlanStateSchema).max(40).optional(),
      }),
    )
    .min(1, '至少保留一个巡检页面')
    .max(100),
  submitEnabled: z.boolean().optional(),
});

const ElementCandidatesBodySchema = z.object({
  path: z.string().trim().min(1).max(500),
});

const UpdatePlanBodySchema = z.object({
  submitEnabled: z.boolean().optional(),
  pages: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().trim().min(1).max(60),
        enabled: z.boolean(),
        steps: z.array(InteractionStepSchema).max(5).optional(),
        states: z.array(PlanStateSchema).max(10).optional(),
      }),
    )
    .max(100),
});

export const plansRoutes: FastifyPluginAsync = async (app) => {
  app.get('/projects/:id/plans', async (request) => {
    const { id } = request.params as { id: string };
    const project = getProjectOrThrow(parseId(id));
    return ok(listPlans(project.id));
  });

  /** 当前执行方案；项目还没有方案时按 routes 生成并激活 */
  app.get('/projects/:id/plans/active', async (request) => {
    const { id } = request.params as { id: string };
    const project = getProjectOrThrow(parseId(id));
    return ok(ensureActivePlan(project.id, project.routes, project.interactionConfig));
  });

  /** 编辑入口：返回可编辑草稿，没有草稿时从当前执行方案复制一份 */
  app.post('/projects/:id/plans/draft', async (request) => {
    const { id } = request.params as { id: string };
    const project = getProjectOrThrow(parseId(id));
    return ok(ensureDraftPlan(project.id, project.routes, project.interactionConfig));
  });

  /** 页面发现：同步登录/扫首页链接，生成草稿（不自动激活） */
  app.post('/projects/:id/plans/discover', { bodyLimit: 4 * 1024 * 1024 }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = getProjectOrThrow(parseId(id));
    const body = parseWith(DiscoverBodySchema, request.body ?? {});
    const discovered = await discoverProjectPages({ project, storageState: body.storageState });
    if (discovered.pages.length === 0) throw badRequest('未发现可巡检页面');

    let pages = applyInteractionConfig(discovered.pages, project.interactionConfig);
    let jumpsAdded = 0;
    let jumpControls = 0;
    try {
      // 页面发现同时补“点击后 URL 变化”的页面；同 URL 状态留给发现交互
      const jumps = await discoverInteractions({
        project,
        basePages: pages,
        storageState: body.storageState,
        collectStates: false,
        useAi: false,
      });
      pages = jumps.pages;
      jumpsAdded = jumps.added;
      jumpControls = jumps.controls;
    } catch (err) {
      request.log.warn({ err }, '页面发现中的跳转页扫描失败，保留基础页面');
    }

    archiveDrafts(project.id);
    const plan = createPlan(project.id, pages, {
      createdBy: 'human',
      source: 'discovery',
      submitEnabled: project.interactionConfig.submitEnabled,
    });
    return reply.code(201).send(
      ok({
        plan,
        scanned: discovered.scanned,
        menuClicks: discovered.menuClicks,
        jumpsAdded,
        jumpControls,
      }),
    );
  });

  /** A1 交互发现：点安全按钮，只把“URL 变化”的目标页加入草稿 */
  app.post('/projects/:id/plans/discover-interactions', { bodyLimit: 4 * 1024 * 1024 }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = getProjectOrThrow(parseId(id));
    const body = parseWith(DiscoverInteractionsBodySchema, request.body ?? {});
    // 优先在现有草稿上继续补页面，避免覆盖“发现页面”的成果；没有草稿才用当前执行方案
    const draft = listPlans(project.id).find((plan) => plan.status === 'draft') ?? null;
    const basePlan = draft ?? ensureActivePlan(project.id, project.routes, project.interactionConfig);
    const discovered = await discoverInteractions({
      project,
      basePages: basePlan.plan.pages,
      storageState: body.storageState,
      onlyPath: body.path,
    });

    let plan = null;
    if (discovered.added > 0 || discovered.statesAdded > 0) {
      archiveDrafts(project.id);
      plan = createPlan(project.id, discovered.pages, {
        createdBy: 'human',
        source: 'discovery',
        submitEnabled: basePlan.plan.submitEnabled,
      });
    }
    return reply.code(plan ? 201 : 200).send(
      ok({
        plan,
        controls: discovered.controls,
        attempted: discovered.attempted,
        urlChanged: discovered.urlChanged,
        duplicates: discovered.duplicates,
        added: discovered.added,
        statesAdded: discovered.statesAdded,
        aiUsed: discovered.aiUsed,
        aiSelected: discovered.aiSelected,
        aiError: discovered.aiError,
      }),
    );
  });

  /** 手动添加交互：返回页面可见可点击元素，业务用户按名称选择 */
  app.post('/projects/:id/element-candidates', async (request) => {
    const { id } = request.params as { id: string };
    const project = getProjectOrThrow(parseId(id));
    const body = parseWith(ElementCandidatesBodySchema, request.body ?? {});
    return ok(await listPageElements({ project, path: body.path }));
  });

  /** 编辑草稿：仅改名与启停，页面身份与 path 不变 */
  app.put('/projects/:id/plans/:planId', async (request) => {
    const { id, planId } = request.params as { id: string; planId: string };
    const project = getProjectOrThrow(parseId(id));
    const body = parseWith(UpdatePlanBodySchema, request.body);
    return ok(updateDraftPlan(project.id, parseId(planId), body.pages, body.submitEnabled));
  });

  /** 整表保存草稿页面：支持手动新增、删除与改路径 */
  app.put('/projects/:id/plans/:planId/pages', async (request) => {
    const { id, planId } = request.params as { id: string; planId: string };
    const project = getProjectOrThrow(parseId(id));
    const body = parseWith(ReplacePagesBodySchema, request.body);
    return ok(replaceDraftPlanPages(project.id, parseId(planId), body.pages, body.submitEnabled));
  });

  /** 清理草稿重复状态：同步骤签名只留一条，入口状态被子步骤覆盖时删除 */
  app.post('/projects/:id/plans/:planId/dedupe', async (request) => {
    const { id, planId } = request.params as { id: string; planId: string };
    const project = getProjectOrThrow(parseId(id));
    return ok(dedupeDraftPlan(project.id, parseId(planId)));
  });

  app.post('/projects/:id/plans/:planId/activate', async (request) => {
    const { id, planId } = request.params as { id: string; planId: string };
    const project = getProjectOrThrow(parseId(id));
    const plan = getPlan(project.id, parseId(planId));
    if (!plan) throw notFound('巡检方案不存在');
    return ok(activatePlan(project.id, plan.id));
  });
};
