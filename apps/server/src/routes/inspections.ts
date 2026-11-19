import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ok } from '../lib/http.js';
import { parseId, parseWith } from '../lib/validate.js';
import { getProjectOrThrow } from '../repositories/projects.js';
import {
  getInspectionOrThrow,
  getPageResultRaw,
  getProgress,
  listInspections,
  listPageResults,
} from '../repositories/inspections.js';
import { notFound } from '../lib/errors.js';
import { startInspection } from '../modules/inspector/runner.js';

const ListQuerySchema = z.object({
  projectId: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const inspectionsRoutes: FastifyPluginAsync = async (app) => {
  /** 发起巡检：异步执行，立即返回 202 */
  app.post('/projects/:id/inspections', async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = getProjectOrThrow(parseId(id));
    if (project.routes.length === 0) {
      return reply.code(400).send({
        ok: false,
        error: { code: 'BAD_REQUEST', message: '该项目未配置任何巡检页面' },
      });
    }
    const inspectionId = startInspection(project.id);
    return reply.code(202).send(ok({ inspectionId }));
  });

  app.get('/inspections', async (request) => {
    const query = parseWith(ListQuerySchema, request.query);
    return ok(listInspections(query));
  });

  app.get('/inspections/:id', async (request) => {
    const { id } = request.params as { id: string };
    const inspection = getInspectionOrThrow(parseId(id));
    return ok({ inspection, pages: listPageResults(inspection.id) });
  });

  app.get('/inspections/:id/progress', async (request) => {
    const { id } = request.params as { id: string };
    return ok(getProgress(parseId(id)));
  });

  /** 页面级原始采集结果（DOM 摘要 / console / network），供异常详情与规则复核使用 */
  app.get('/pages/:id', async (request) => {
    const { id } = request.params as { id: string };
    const page = getPageResultRaw(parseId(id));
    if (!page) throw notFound('页面结果不存在');
    return ok(page);
  });
};
