import type { FastifyPluginAsync } from 'fastify';
import { VisualBaselineCreateSchema } from '@uiai/shared';
import { badRequest } from '../lib/errors.js';
import { ok } from '../lib/http.js';
import { parseId, parseWith } from '../lib/validate.js';
import {
  deleteBaseline,
  listBaselines,
  upsertManualBaseline,
} from '../repositories/baselines.js';
import { getProjectOrThrow } from '../repositories/projects.js';

export const baselinesRoutes: FastifyPluginAsync = async (app) => {
  app.get('/projects/:id/baselines', async (request) => {
    const { id } = request.params as { id: string };
    const project = getProjectOrThrow(parseId(id));
    return ok(listBaselines(project.id));
  });

  app.post('/projects/:id/baselines', async (request) => {
    const { id } = request.params as { id: string };
    const project = getProjectOrThrow(parseId(id));
    const body = parseWith(VisualBaselineCreateSchema, request.body);
    const route = project.routes.find((item) => item.path === body.routePath);
    if (!route) {
      // 基线键必须与项目路由一致，否则下次巡检永远匹配不到该基线
      throw badRequest('页面路径不存在于项目巡检页面配置', [
        { path: 'routePath', message: '页面路径不存在于项目巡检页面配置' },
      ]);
    }
    const baseline = upsertManualBaseline({
      project,
      routePath: route.path,
      routeName: route.name,
      pageResultId: body.pageResultId,
    });
    // 覆盖写语义：新建与重复覆盖均返回 200，便于调用方幂等重试
    return ok(baseline);
  });

  app.delete('/projects/:id/baselines/:baselineId', async (request, reply) => {
    const { id, baselineId } = request.params as { id: string; baselineId: string };
    const project = getProjectOrThrow(parseId(id));
    deleteBaseline(project.id, parseId(baselineId));
    return reply.code(204).send();
  });
};
