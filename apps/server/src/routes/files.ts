import fs from 'node:fs';
import type { FastifyPluginAsync } from 'fastify';
import { badRequest, notFound } from '../lib/errors.js';
import { absoluteFromRelative } from '../lib/storage.js';
import { parseId } from '../lib/validate.js';
import { getBaselineScreenshot } from '../repositories/baselines.js';
import { getPageResultPaths, getVisualDiffCropPath } from '../repositories/inspections.js';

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

  // req#1：视觉差异区域裁剪图（index 0~2，对应 R9 证据中的 cropIndex）
  app.get('/files/visual-diff/:pageResultId/:index', async (request, reply) => {
    const { pageResultId, index } = request.params as { pageResultId: string; index: string };
    const cropIndex = Number(index);
    if (!Number.isInteger(cropIndex) || cropIndex < 0 || cropIndex > 2) {
      throw badRequest('裁剪图序号必须为 0~2 的整数');
    }
    const relPath = getVisualDiffCropPath(parseId(pageResultId), cropIndex);
    if (!relPath) throw notFound('该页面没有对应的视觉差异裁剪图');
    const abs = absoluteFromRelative(relPath);
    if (!fs.existsSync(abs)) throw notFound('裁剪图文件不存在');
    // 裁剪图内容对应一次具体比对结果，缺失时立即失效，不做长缓存
    return reply.header('cache-control', 'private, no-cache').type('image/png').send(fs.createReadStream(abs));
  });
};
