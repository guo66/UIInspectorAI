import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { IssueTypeSchema, SeveritySchema } from '@uiai/shared';
import { ok } from '../lib/http.js';
import { parseId, parseWith } from '../lib/validate.js';
import { getIssueOrThrow, listIssues } from '../repositories/issues.js';
import { diagnoseIssueById } from '../modules/ai/service.js';

const IssueQuerySchema = z.object({
  inspectionId: z.string().min(1).max(64).optional(),
  projectId: z.string().min(1).max(64).optional(),
  severity: SeveritySchema.optional(),
  type: IssueTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

export const issuesRoutes: FastifyPluginAsync = async (app) => {
  app.get('/issues', async (request) => {
    const query = parseWith(IssueQuerySchema, request.query);
    return ok(listIssues(query));
  });

  app.get('/issues/:id', async (request) => {
    const { id } = request.params as { id: string };
    return ok(getIssueOrThrow(parseId(id)));
  });

  /** 手动触发/重跑 AI 诊断（单条异常同步返回结果） */
  app.post('/issues/:id/diagnose', async (request) => {
    const { id } = request.params as { id: string };
    const issueId = parseId(id);
    const outcome = await diagnoseIssueById(issueId);
    return ok({ outcome, issue: getIssueOrThrow(issueId) });
  });
};
