import { randomUUID } from 'node:crypto';
import type { AiStatus, IssueDto, RawIssue } from '@uiai/shared';
import { getDb } from '../db/index.js';
import { notFound } from '../lib/errors.js';

interface IssueRow {
  id: string;
  inspection_id: string;
  page_result_id: string;
  project_id: string;
  url: string;
  rule_id: string;
  type: string;
  severity: string;
  title: string;
  description: string;
  selector: string | null;
  element_tag: string | null;
  element_text: string | null;
  bbox: string | null;
  evidence: string | null;
  ai_status: string;
  created_at: string;
  project_name?: string;
  route_name?: string | null;
  screenshot?: string | null;
}

function toDto(row: IssueRow): IssueDto {
  return {
    id: row.id,
    inspectionId: row.inspection_id,
    pageResultId: row.page_result_id,
    projectId: row.project_id,
    projectName: row.project_name,
    url: row.url,
    ruleId: row.rule_id,
    type: row.type as IssueDto['type'],
    severity: row.severity as IssueDto['severity'],
    title: row.title,
    description: row.description,
    selector: row.selector,
    bbox: row.bbox ? JSON.parse(row.bbox) : null,
    aiStatus: row.ai_status as AiStatus,
    createdAt: row.created_at,
  };
}

const ISSUE_SELECT = `
  SELECT i.*, p.name AS project_name, pr.route_name
  FROM issues i
  LEFT JOIN projects p ON p.id = i.project_id
  LEFT JOIN page_results pr ON pr.id = i.page_result_id
`;

export interface CreateIssueInput {
  inspectionId: string;
  pageResultId: string;
  projectId: string;
  url: string;
  issue: RawIssue;
}

export function createIssues(inputs: CreateIssueInput[]): string[] {
  if (inputs.length === 0) return [];
  const db = getDb();
  const stmt = db.prepare(
    `INSERT INTO issues
      (id, inspection_id, page_result_id, project_id, url, rule_id, type, severity, title, description,
       selector, element_tag, element_text, bbox, evidence, ai_status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'none', ?)`,
  );
  const now = new Date().toISOString();
  const ids: string[] = [];

  const insertAll = db.transaction((items: CreateIssueInput[]) => {
    for (const item of items) {
      const id = randomUUID();
      stmt.run(
        id,
        item.inspectionId,
        item.pageResultId,
        item.projectId,
        item.url,
        item.issue.ruleId,
        item.issue.type,
        item.issue.severity,
        item.issue.title,
        item.issue.description,
        item.issue.selector ?? null,
        item.issue.elementTag ?? null,
        item.issue.elementText ?? null,
        item.issue.bbox ? JSON.stringify(item.issue.bbox) : null,
        JSON.stringify(item.issue.evidence ?? {}),
        now,
      );
      ids.push(id);
    }
  });

  insertAll(inputs);
  return ids;
}

export interface IssueFilter {
  inspectionId?: string;
  projectId?: string;
  severity?: string;
  type?: string;
  limit?: number;
}

export function listIssues(filter: IssueFilter = {}): IssueDto[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.inspectionId) {
    where.push('i.inspection_id = ?');
    params.push(filter.inspectionId);
  }
  if (filter.projectId) {
    where.push('i.project_id = ?');
    params.push(filter.projectId);
  }
  if (filter.severity) {
    where.push('i.severity = ?');
    params.push(filter.severity);
  }
  if (filter.type) {
    where.push('i.type = ?');
    params.push(filter.type);
  }
  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 500);
  const sql = `${ISSUE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY CASE i.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, i.created_at DESC
    LIMIT ?`;
  const rows = getDb().prepare(sql).all(...params, limit) as IssueRow[];
  return rows.map(toDto);
}

export interface IssueDetail extends IssueDto {
  ruleId: string;
  elementTag: string | null;
  elementText: string | null;
  evidence: Record<string, unknown>;
  screenshotUrl: string | null;
  routeName: string | null;
  hasSnapshot: boolean;
  diagnosis: {
    id: string;
    isIssue: boolean;
    severity: string;
    category: string;
    title: string;
    description: string;
    rootCause: string | null;
    suggestion: string | null;
    confidence: number | null;
    model: string | null;
    latencyMs: number | null;
    createdAt: string;
  } | null;
}

export function getIssue(id: string): IssueDetail | null {
  const row = getDb().prepare(`${ISSUE_SELECT} WHERE i.id = ?`).get(id) as
    | (IssueRow & { screenshot: string | null; snapshot: string | null })
    | undefined;
  if (!row) return null;

  const pageRow = getDb()
    .prepare('SELECT screenshot, snapshot FROM page_results WHERE id = ?')
    .get(row.page_result_id) as { screenshot: string | null; snapshot: string | null } | undefined;

  const diagRow = getDb()
    .prepare('SELECT * FROM diagnoses WHERE issue_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(id) as
    | {
        id: string;
        is_issue: number;
        severity: string;
        category: string;
        title: string;
        description: string;
        root_cause: string | null;
        suggestion: string | null;
        confidence: number | null;
        model: string | null;
        latency_ms: number | null;
        created_at: string;
      }
    | undefined;

  return {
    ...toDto(row),
    elementTag: row.element_tag,
    elementText: row.element_text,
    evidence: row.evidence ? (JSON.parse(row.evidence) as Record<string, unknown>) : {},
    screenshotUrl: pageRow?.screenshot ? `/api/files/screenshot/${row.page_result_id}` : null,
    routeName: row.route_name ?? null,
    hasSnapshot: Boolean(pageRow?.snapshot),
    diagnosis: diagRow
      ? {
          id: diagRow.id,
          isIssue: diagRow.is_issue === 1,
          severity: diagRow.severity,
          category: diagRow.category,
          title: diagRow.title,
          description: diagRow.description,
          rootCause: diagRow.root_cause,
          suggestion: diagRow.suggestion,
          confidence: diagRow.confidence,
          model: diagRow.model,
          latencyMs: diagRow.latency_ms,
          createdAt: diagRow.created_at,
        }
      : null,
  };
}

export function getIssueOrThrow(id: string): IssueDetail {
  const issue = getIssue(id);
  if (!issue) throw notFound('异常不存在');
  return issue;
}

export function countIssuesByType(inspectionId: string): { type: string; count: number }[] {
  return getDb()
    .prepare('SELECT type, COUNT(*) AS count FROM issues WHERE inspection_id = ? GROUP BY type ORDER BY count DESC')
    .all(inspectionId) as { type: string; count: number }[];
}
