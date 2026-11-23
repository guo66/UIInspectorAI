import fs from 'node:fs';
import type { FastifyPluginAsync } from 'fastify';
import { notFound } from '../lib/errors.js';
import { absoluteFromRelative } from '../lib/storage.js';
import { parseId } from '../lib/validate.js';
import { getBaselineScreenshot } from '../repositories/baselines.js';
import { getPageResultPaths } from '../repositories/inspections.js';

export const filesRoutes: FastifyPluginAsync = async (app) => {
  app.get('/files/screenshot/:pageResultId', async (request, reply) => {
    const { pageResultId } = request.params as { pageResultId: string };
    const paths = getPageResultPaths(parseId(pageResultId));
    if (!paths?.screenshot) throw notFound('该页面没有截图');
    const abs = absoluteFromRelative(paths.screenshot);
    if (!fs.existsSync(abs)) throw notFound('截图文件不存在');
    return reply
      .header('cache-control', 'private, max-age=3600')
      .type('image/png')
      .send(fs.createReadStream(abs));
  });

  app.get('/files/snapshot/:pageResultId', async (request, reply) => {
    const { pageResultId } = request.params as { pageResultId: string };
    const paths = getPageResultPaths(parseId(pageResultId));
    if (!paths?.snapshot) throw notFound('该页面没有 DOM 快照');
    const abs = absoluteFromRelative(paths.snapshot);
    if (!fs.existsSync(abs)) throw notFound('快照文件不存在');
    return reply.header('cache-control', 'private, max-age=3600').type('text/plain; charset=utf-8').send(fs.readFileSync(abs));
  });

  // req#1：视觉基线截图（基线列表返回的 imageUrl 指向这里）
  app.get('/files/baseline/:baselineId', async (request, reply) => {
    const { baselineId } = request.params as { baselineId: string };
    const found = getBaselineScreenshot(parseId(baselineId));
    if (!found) throw notFound('基线不存在');
    if (!fs.existsSync(found.absPath)) throw notFound('基线截图文件不存在');
    return reply
      .header('cache-control', 'private, max-age=3600')
      .type('image/png')
      .send(fs.createReadStream(found.absPath));
  });
};
