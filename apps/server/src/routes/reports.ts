import type { FastifyPluginAsync } from 'fastify';
import { getInspectionOrThrow, listPageResults } from '../repositories/inspections.js';
import { countIssuesByType, listIssues } from '../repositories/issues.js';
import { ok } from '../lib/http.js';
import { parseId } from '../lib/validate.js';

export const reportsRoutes: FastifyPluginAsync = async (app) => {
  /** 巡检报告聚合：概览 + 页面结果 + 异常（含严重度/类型/页面维度统计） */
  app.get('/inspections/:id/report', async (request) => {
    const { id } = request.params as { id: string };
    const inspectionId = parseId(id);
    const inspection = getInspectionOrThrow(inspectionId);
    const pages = listPageResults(inspectionId);
    const issues = listIssues({ inspectionId, limit: 500 });

    const severityOrder = ['high', 'medium', 'low'] as const;
    const bySeverity = severityOrder.map((severity) => ({
      severity,
      count: issues.filter((issue) => issue.severity === severity).length,
    }));

    const byPageMap = new Map<string, { routeName: string | null; url: string; count: number }>();
    for (const issue of issues) {
      const key = issue.pageResultId;
      const page = pages.find((p) => p.id === key);
      const entry = byPageMap.get(key) ?? { routeName: page?.routeName ?? null, url: issue.url, count: 0 };
      entry.count += 1;
      byPageMap.set(key, entry);
    }

    return ok({
      inspection,
      pages,
      issues,
      summary: {
        totalIssues: issues.length,
        bySeverity,
        byType: countIssuesByType(inspectionId),
        byPage: [...byPageMap.values()].sort((a, b) => b.count - a.count),
        diagnosedCount: issues.filter((i) => i.aiStatus === 'done').length,
        aiFailedCount: issues.filter((i) => i.aiStatus === 'failed').length,
      },
      generatedAt: new Date().toISOString(),
    });
  });

  /** 导出报告 JSON 文件 */
  app.get('/inspections/:id/report/export', async (request, reply) => {
    const { id } = request.params as { id: string };
    const inspectionId = parseId(id);
    const inspection = getInspectionOrThrow(inspectionId);
    const pages = listPageResults(inspectionId);
    const issues = listIssues({ inspectionId, limit: 500 });

    const payload = {
      meta: {
        platform: 'UI Inspector AI',
        version: '0.1.0',
        exportedAt: new Date().toISOString(),
      },
      inspection,
      pages,
      issues,
    };

    return reply
      .header('content-disposition', `attachment; filename="inspection-${inspectionId.slice(0, 8)}.json"`)
      .type('application/json; charset=utf-8')
      .send(JSON.stringify(payload, null, 2));
  });
};
