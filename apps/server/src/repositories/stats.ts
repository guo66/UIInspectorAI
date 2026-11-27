import type { OverviewStats } from '@uiai/shared';
import { getDb } from '../db/index.js';
import { listInspections } from './inspections.js';

/** 首页概览：四项指标 + 最近巡检 + 严重度分布 */
export function getOverviewStats(): OverviewStats {
  const db = getDb();
  const one = <T>(sql: string): T => db.prepare(sql).get() as T;

  const projectCount = one<{ c: number }>('SELECT COUNT(*) AS c FROM projects').c;
  // 单页巡检（adhoc）是临时抽查，不计入趋势与健康度
  const inspectionCount = one<{ c: number }>("SELECT COUNT(*) AS c FROM inspections WHERE kind = 'full'").c;
  const issueCount = one<{ c: number }>(
    "SELECT COUNT(*) AS c FROM issues WHERE inspection_id IN (SELECT id FROM inspections WHERE kind = 'full')",
  ).c;
  const highIssueCount = one<{ c: number }>(
    "SELECT COUNT(*) AS c FROM issues WHERE severity = 'high' AND inspection_id IN (SELECT id FROM inspections WHERE kind = 'full')",
  ).c;

  const severityRows = db
    .prepare(
      `SELECT severity, COUNT(*) AS count FROM issues
       WHERE inspection_id IN (SELECT id FROM inspections WHERE kind = 'full')
       GROUP BY severity`,
    )
    .all() as { severity: string; count: number }[];

  const severityMap = new Map(severityRows.map((row) => [row.severity, row.count]));

  return {
    projectCount,
    inspectionCount,
    issueCount,
    highIssueCount,
    recentInspections: listInspections({ limit: 5, kind: 'full' }),
    severityDistribution: (['high', 'medium', 'low'] as const).map((severity) => ({
      severity,
      count: severityMap.get(severity) ?? 0,
    })),
  };
}
