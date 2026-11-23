import { randomUUID } from 'node:crypto';
import type {
  ConsoleEntry,
  DomSummary,
  InspectionDto,
  InspectionProgress,
  InteractionLog,
  NetworkEntry,
  PageResultDto,
  VisualDiffSummary,
} from '@uiai/shared';
import { normalizeInteractionLog } from '@uiai/shared';
import { getDb } from '../db/index.js';
import { notFound } from '../lib/errors.js';

interface InspectionRow {
  id: string;
  project_id: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  total_pages: number;
  passed_pages: number;
  failed_pages: number;
  done_pages: number;
  issue_count: number;
  high_count: number;
  current_page: string | null;
  error: string | null;
  ai_enabled: number;
  project_name?: string;
}

interface PageResultRow {
  id: string;
  inspection_id: string;
  url: string;
  route_name: string | null;
  status: string;
  http_status: number | null;
  load_ms: number | null;
  screenshot: string | null;
  snapshot: string | null;
  console_log: string | null;
  network_log: string | null;
  dom_summary: string | null;
  visual_diff: string | null;
  interaction_log: string | null;
  error: string | null;
  seq: number;
  issue_count?: number;
}

function toDto(row: InspectionRow): InspectionDto {
  return {
    id: row.id,
    projectId: row.project_id,
    projectName: row.project_name,
    status: row.status as InspectionDto['status'],
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    totalPages: row.total_pages,
    passedPages: row.passed_pages,
    failedPages: row.failed_pages,
    issueCount: row.issue_count,
    highCount: row.high_count,
    error: row.error,
    aiEnabled: row.ai_enabled === 1,
  };
}

const INSPECTION_SELECT = `
  SELECT i.*, p.name AS project_name
  FROM inspections i
  LEFT JOIN projects p ON p.id = i.project_id
`;

export function createInspection(projectId: string, totalPages: number, aiEnabled: boolean): InspectionDto {
  const id = randomUUID();
  const now = new Date().toISOString();
  getDb()
    .prepare(
      `INSERT INTO inspections (id, project_id, status, started_at, total_pages, ai_enabled)
       VALUES (?, ?, 'pending', ?, ?, ?)`,
    )
    .run(id, projectId, now, totalPages, aiEnabled ? 1 : 0);
  return getInspectionOrThrow(id);
}

export function getInspection(id: string): InspectionDto | null {
  const row = getDb().prepare(`${INSPECTION_SELECT} WHERE i.id = ?`).get(id) as InspectionRow | undefined;
  return row ? toDto(row) : null;
}

export function getInspectionOrThrow(id: string): InspectionDto {
  const found = getInspection(id);
  if (!found) throw notFound('巡检任务不存在');
  return found;
}

export function listInspections(options: { projectId?: string; limit?: number } = {}): InspectionDto[] {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const rows = options.projectId
    ? (getDb()
        .prepare(`${INSPECTION_SELECT} WHERE i.project_id = ? ORDER BY i.started_at DESC LIMIT ?`)
        .all(options.projectId, limit) as InspectionRow[])
    : (getDb()
        .prepare(`${INSPECTION_SELECT} ORDER BY i.started_at DESC LIMIT ?`)
        .all(limit) as InspectionRow[]);
  return rows.map(toDto);
}

export function getProgress(id: string): InspectionProgress {
  const row = getDb()
    .prepare('SELECT * FROM inspections WHERE id = ?')
    .get(id) as InspectionRow | undefined;
  if (!row) throw notFound('巡检任务不存在');
  return {
    id: row.id,
    status: row.status as InspectionProgress['status'],
    totalPages: row.total_pages,
    donePages: row.done_pages,
    currentPage: row.current_page,
    issueCount: row.issue_count,
    highCount: row.high_count,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export function markRunning(id: string): void {
  getDb()
    .prepare("UPDATE inspections SET status = 'running', started_at = COALESCE(started_at, ?) WHERE id = ?")
    .run(new Date().toISOString(), id);
}

export function setCurrentPage(id: string, pageName: string, donePages: number): void {
  getDb()
    .prepare('UPDATE inspections SET current_page = ?, done_pages = ? WHERE id = ?')
    .run(pageName, donePages, id);
}

export function finishInspection(
  id: string,
  input: { status: 'success' | 'partial' | 'failed'; passed: number; failed: number; error?: string | null },
): void {
  getDb()
    .prepare(
      `UPDATE inspections
       SET status = ?, finished_at = ?, passed_pages = ?, failed_pages = ?, current_page = NULL, error = ?
       WHERE id = ?`,
    )
    .run(input.status, new Date().toISOString(), input.passed, input.failed, input.error ?? null, id);
}

export function refreshIssueCounters(inspectionId: string): void {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN severity = 'high' THEN 1 ELSE 0 END), 0) AS high
       FROM issues WHERE inspection_id = ?`,
    )
    .get(inspectionId) as { total: number; high: number };
  getDb()
    .prepare('UPDATE inspections SET issue_count = ?, high_count = ? WHERE id = ?')
    .run(row.total, row.high, inspectionId);
}

/* ------------------------------ 页面结果 ------------------------------ */

export interface PageResultInput {
  /** 预先生成，便于采集阶段就用它命名截图文件 */
  id: string;
  inspectionId: string;
  url: string;
  routeName: string | null;
  status: 'success' | 'failed';
  httpStatus: number | null;
  loadMs: number | null;
  screenshot: string | null;
  snapshot: string | null;
  consoleLog: ConsoleEntry[];
  networkLog: NetworkEntry[];
  domSummary: DomSummary | null;
  /** 视觉比对结果摘要；未比对（含全局关闭）为 null */
  visualDiff?: VisualDiffSummary | null;
  /** 交互步骤执行记录；未执行交互（含全局关闭/未配置）为空数组 */
  interactionLog?: InteractionLog | null;
  error: string | null;
  seq: number;
}

export function createPageResult(input: PageResultInput): string {
  const id = input.id;
  getDb()
    .prepare(
      `INSERT INTO page_results
        (id, inspection_id, url, route_name, status, http_status, load_ms, screenshot, snapshot,
         console_log, network_log, dom_summary, visual_diff, interaction_log, error, seq)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.inspectionId,
      input.url,
      input.routeName,
      input.status,
      input.httpStatus,
      input.loadMs,
      input.screenshot,
      input.snapshot,
      JSON.stringify(input.consoleLog),
      JSON.stringify(input.networkLog),
      input.domSummary ? JSON.stringify(input.domSummary) : null,
      input.visualDiff ? JSON.stringify(input.visualDiff) : null,
      input.interactionLog && input.interactionLog.length > 0 ? JSON.stringify(input.interactionLog) : null,
      input.error,
      input.seq,
    );
  return id;
}

function parseVisualDiff(raw: string | null): VisualDiffSummary | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as VisualDiffSummary;
  } catch {
    // 历史或损坏的 JSON 不影响页面结果读取
    return null;
  }
}

function parseInteractionLog(raw: string | null): InteractionLog {
  if (!raw) return [];
  try {
    return normalizeInteractionLog(JSON.parse(raw));
  } catch {
    // 历史或损坏的 JSON 不影响页面结果读取
    return [];
  }
}

function toPageDto(row: PageResultRow): PageResultDto {
  return {
    id: row.id,
    inspectionId: row.inspection_id,
    url: row.url,
    routeName: row.route_name,
    status: row.status as PageResultDto['status'],
    httpStatus: row.http_status,
    loadMs: row.load_ms,
    screenshotUrl: row.screenshot ? `/api/files/screenshot/${row.id}` : null,
    hasSnapshot: Boolean(row.snapshot),
    issueCount: row.issue_count ?? 0,
    error: row.error,
    visualDiff: parseVisualDiff(row.visual_diff),
    interactionLog: parseInteractionLog(row.interaction_log),
  };
}

export function listPageResults(inspectionId: string): PageResultDto[] {
  const rows = getDb()
    .prepare(
      `SELECT pr.*, (SELECT COUNT(*) FROM issues i WHERE i.page_result_id = pr.id) AS issue_count
       FROM page_results pr
       WHERE pr.inspection_id = ?
       ORDER BY pr.seq ASC`,
    )
    .all(inspectionId) as PageResultRow[];
  return rows.map(toPageDto);
}

/** 含原始证据的页面详情（供异常详情页与规则复核使用） */
export function getPageResultRaw(id: string): (PageResultDto & {
  consoleLog: ConsoleEntry[];
  networkLog: NetworkEntry[];
  domSummary: DomSummary | null;
}) | null {
  const row = getDb().prepare('SELECT * FROM page_results WHERE id = ?').get(id) as PageResultRow | undefined;
  if (!row) return null;
  return {
    ...toPageDto(row),
    consoleLog: row.console_log ? (JSON.parse(row.console_log) as ConsoleEntry[]) : [],
    networkLog: row.network_log ? (JSON.parse(row.network_log) as NetworkEntry[]) : [],
    domSummary: row.dom_summary ? (JSON.parse(row.dom_summary) as DomSummary) : null,
  };
}

export function getPageResultPaths(id: string): { screenshot: string | null; snapshot: string | null } | null {
  const row = getDb()
    .prepare('SELECT screenshot, snapshot FROM page_results WHERE id = ?')
    .get(id) as { screenshot: string | null; snapshot: string | null } | undefined;
  return row ?? null;
}

/** 视觉差异裁剪图的 storage 相对路径；该页无比对结果或该序号无裁剪图时返回 null */
export function getVisualDiffCropPath(pageResultId: string, index: number): string | null {
  const row = getDb()
    .prepare('SELECT visual_diff FROM page_results WHERE id = ?')
    .get(pageResultId) as Pick<PageResultRow, 'visual_diff'> | undefined;
  if (!row?.visual_diff) return null;
  const diff = parseVisualDiff(row.visual_diff);
  return diff?.cropPaths?.[index] ?? null;
}

export function countInspectionsForProject(projectId: string): number {
  const row = getDb()
    .prepare('SELECT COUNT(*) AS c FROM inspections WHERE project_id = ?')
    .get(projectId) as { c: number };
  return row.c;
}
