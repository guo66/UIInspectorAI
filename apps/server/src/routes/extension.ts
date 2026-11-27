import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  AdhocCaptureSchema,
  FullInspectionRequestSchema,
  HttpUrlSchema,
  type SiteContext,
  type StorageState,
} from '@uiai/shared';
import { config } from '../config.js';
import { noInspectionTarget, sessionInvalid } from '../lib/errors.js';
import { ok } from '../lib/http.js';
import { parseWith } from '../lib/validate.js';
import { assertExtensionAuth } from '../lib/extensionAuth.js';
import { assertUrlAllowed } from '../lib/security.js';
import { getProjectOrThrow } from '../repositories/projects.js';
import { listInspections } from '../repositories/inspections.js';
import { ensureActivePlan } from '../repositories/plans.js';
import { runAdhocInspection } from '../modules/extension/adhoc.js';
import { startInspectionWithSession } from '../modules/inspector/runner.js';
import { findProjectByOrigin } from '../modules/extension/projects.js';

const SiteContextQuerySchema = z.object({ url: HttpUrlSchema });

/** 登录态是否覆盖项目站点：有同源 localStorage，或 Cookie 域匹配该主机 */
function coversOrigin(state: StorageState, origin: string): boolean {
  if (state.origins.some((item) => item.origin === origin)) return true;
  const host = new URL(origin).hostname.toLowerCase();
  return state.cookies.some((cookie) => {
    const domain = cookie.domain.replace(/^\./, '').toLowerCase();
    return host === domain || host.endsWith(`.${domain}`);
  });
}

/** 浏览器插件通道：只监听本机，全部接口要求 X-UIAI-EXT-TOKEN */
export const extensionRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (request) => {
    assertExtensionAuth(request.headers['x-uiai-ext-token']);
  });

  app.get('/ping', async () =>
    ok({
      service: 'ui-inspector-ai',
      apiVersion: 1,
      aiEnabled: config.ai.enabled,
      allowedHosts: config.allowedHosts,
    }),
  );

  app.get('/site-context', async (request) => {
    const { url } = parseWith(SiteContextQuerySchema, request.query);
    assertUrlAllowed(url, '当前页面');
    const project = findProjectByOrigin(url);
    if (!project) {
      const empty: SiteContext = { project: null, plan: null, lastFullInspection: null };
      return ok(empty);
    }
    const plan = ensureActivePlan(project.id, project.routes, project.interactionConfig);
    const lastFullInspection = listInspections({ projectId: project.id, kind: 'full', limit: 1 })[0] ?? null;
    const context: SiteContext = {
      project: {
        id: project.id,
        name: project.name,
        baseUrl: project.baseUrl,
        loginUrl: project.loginUrl,
        routes: project.routes,
      },
      plan,
      lastFullInspection,
    };
    return ok(context);
  });

  // 单页上报含截图，单独放宽请求体上限；全局仍保持 2MB
  app.post('/adhoc-inspections', { bodyLimit: 8 * 1024 * 1024 }, async (request, reply) => {
    const capture = parseWith(AdhocCaptureSchema, request.body);
    const result = runAdhocInspection(capture);
    return reply.code(201).send(ok(result));
  });

  // 插件导出登录态后发起全量巡检；storageState 只驻留任务内存，不落库
  app.post('/full-inspections', { bodyLimit: 4 * 1024 * 1024 }, async (request, reply) => {
    const body = parseWith(FullInspectionRequestSchema, request.body);
    const project = getProjectOrThrow(body.projectId);
    if (project.routes.length === 0) throw noInspectionTarget();
    assertUrlAllowed(project.baseUrl, '项目访问地址');

    const origin = new URL(project.baseUrl).origin;
    if (!coversOrigin(body.storageState, origin)) {
      throw sessionInvalid('登录态与项目站点不匹配，请在目标页面重新导入');
    }

    const inspectionId = startInspectionWithSession(project.id, body.storageState);
    return reply.code(202).send(ok({ inspectionId }));
  });
};
