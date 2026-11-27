import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { ZodError } from 'zod';
import { config } from './config.js';
import { pingDb } from './db/index.js';
import { AppError } from './lib/errors.js';
import { ok } from './lib/http.js';
import { logger } from './lib/logger.js';
import { projectsRoutes } from './routes/projects.js';
import { baselinesRoutes } from './routes/baselines.js';
import { inspectionsRoutes } from './routes/inspections.js';
import { filesRoutes } from './routes/files.js';
import { issuesRoutes } from './routes/issues.js';
import { statsRoutes } from './routes/stats.js';
import { reportsRoutes } from './routes/reports.js';
import { plansRoutes } from './routes/plans.js';
import { extensionRoutes } from './routes/extension.js';

const startedAt = Date.now();

export async function buildApp() {
  const app = Fastify({
    loggerInstance: logger,
    genReqId: () => randomUUID(),
    disableRequestLogging: false,
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(cors, {
    // 插件从 chrome-extension:// 发起请求且带自定义头；开发态放开，生产仅放行扩展来源
    origin: (origin, callback) => {
      if (!origin || config.isDev || origin.startsWith('chrome-extension://')) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  });

  // 统一错误处理：任何异常都转换为 { ok:false, error:{...} }，绝不泄漏堆栈
  app.setErrorHandler((error, request, reply) => {
    // Fastify 的 error 参数类型受 logger 泛型影响，这里显式归一化
    const err = error as Error & { statusCode?: number };
    if (err instanceof AppError) {
      request.log.warn({ code: err.code, path: request.url }, err.message);
      return reply.code(err.statusCode).send({
        ok: false,
        error: { code: err.code, message: err.message, details: err.details },
      });
    }
    if (err instanceof ZodError) {
      return reply.code(400).send({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: '参数校验失败',
          details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      });
    }
    const statusCode = err.statusCode ?? 500;
    if (statusCode < 500) {
      return reply.code(statusCode).send({
        ok: false,
        error: { code: 'BAD_REQUEST', message: err.message },
      });
    }
    request.log.error({ err }, '未处理的服务端异常');
    return reply.code(500).send({
      ok: false,
      error: { code: 'INTERNAL', message: '服务内部错误' },
    });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({
      ok: false,
      error: { code: 'NOT_FOUND', message: `接口不存在: ${request.method} ${request.url}` },
    }),
  );

  app.get('/api/health', async (_request, reply) => {
    const dbOk = pingDb();
    const payload = {
      status: dbOk ? 'ok' : 'degraded',
      version: '0.1.0',
      env: config.env,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      db: dbOk,
      ai: {
        enabled: config.ai.enabled,
        provider: config.ai.provider,
        hasApiKey: Boolean(config.ai.apiKey),
      },
      browser: { channel: config.browser.channel, headless: config.browser.headless },
      enhancement: {
        interactionEnabled: config.enhancement.interactionEnabled,
        visualCompareEnabled: config.enhancement.visualCompareEnabled,
        maxStepsPerPage: config.enhancement.maxStepsPerPage,
        discoveryAiEnabled: config.discoveryAi.enabled,
        writeInteractionsEnabled: config.discoveryAi.writeEnabled,
      },
      allowedHosts: config.allowedHosts,
    };
    return reply.code(dbOk ? 200 : 503).send(ok(payload));
  });

  await app.register(
    async (api) => {
      await api.register(projectsRoutes);
      await api.register(baselinesRoutes);
      await api.register(inspectionsRoutes);
      await api.register(filesRoutes);
      await api.register(issuesRoutes);
      await api.register(statsRoutes);
      await api.register(reportsRoutes);
      await api.register(plansRoutes);
      if (config.extension.enabled) {
        await api.register(extensionRoutes, { prefix: '/extension' });
      }
    },
    { prefix: '/api' },
  );

  return app;
}
