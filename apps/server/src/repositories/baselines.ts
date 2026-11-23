import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { BaselineSource, ProjectDto, VisualBaselineDto } from '@uiai/shared';
import { getDb } from '../db/index.js';
import { baselineSourceInvalid, notFound } from '../lib/errors.js';
import { resolveRouteUrl } from '../lib/security.js';
import { absoluteFromRelative, bucketDir } from '../lib/storage.js';

interface BaselineRow {
  id: string;
  project_id: string;
  route_path: string;
  route_name: string | null;
  screenshot: string;
  width: number;
  height: number;
  source: string;
  inspection_id: string | null;
  created_at: string;
  updated_at: string;
}

interface PageResultSourceRow {
  id: string;
  project_id: string;
  url: string;
  status: string;
  screenshot: string | null;
}

/** 基线文件相对路径：visual-baselines/{projectId}/{sha1(routePath).slice(0,16)}.png */
export function baselineRelativePath(projectId: string, routePath: string): string {
  const hash = createHash('sha1').update(routePath).digest('hex').slice(0, 16);
  return `visual-baselines/${projectId}/${hash}.png`;
}

/** 从 PNG 头读取宽高（IHDR 固定位于签名之后的第一个块），无法识别时返回 null */
export function readPngSize(data: Buffer): { width: number; height: number } | null {
  const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (data.length < 24 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  if (data.toString('ascii', 12, 16) !== 'IHDR') return null;
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

function toDto(row: BaselineRow): VisualBaselineDto {
  return {
    id: row.id,
    routePath: row.route_path,
    routeName: row.route_name,
    width: row.width,
    height: row.height,
    source: row.source as BaselineSource,
    updatedAt: row.updated_at,
    imageUrl: `/api/files/baseline/${row.id}`,
  };
}

export function listBaselines(projectId: string): VisualBaselineDto[] {
  const rows = getDb()
    .prepare('SELECT * FROM visual_baselines WHERE project_id = ? ORDER BY route_path ASC')
    .all(projectId) as BaselineRow[];
  return rows.map(toDto);
}

export function getBaseline(projectId: string, baselineId: string): VisualBaselineDto | null {
  const row = getDb()
    .prepare('SELECT * FROM visual_baselines WHERE id = ? AND project_id = ?')
    .get(baselineId, projectId) as BaselineRow | undefined;
  return row ? toDto(row) : null;
}

/** 供文件路由读取基线截图；不存在返回 null */
export function getBaselineScreenshot(baselineId: string): { relPath: string; absPath: string } | null {
  const row = getDb()
    .prepare('SELECT screenshot FROM visual_baselines WHERE id = ?')
    .get(baselineId) as Pick<BaselineRow, 'screenshot'> | undefined;
  if (!row) return null;
  return { relPath: row.screenshot, absPath: absoluteFromRelative(row.screenshot) };
}

/** 巡检执行器读取基线记录（含相对路径与尺寸） */
export function getBaselineByRoute(
  projectId: string,
  routePath: string,
): { id: string; routePath: string; screenshot: string; width: number; height: number; source: BaselineSource } | null {
  const row = getDb()
    .prepare('SELECT * FROM visual_baselines WHERE project_id = ? AND route_path = ?')
    .get(projectId, routePath) as BaselineRow | undefined;
  if (!row) return null;
  return {
    id: row.id,
    routePath: row.route_path,
    screenshot: row.screenshot,
    width: row.width,
    height: row.height,
    source: row.source as BaselineSource,
  };
}

function getPageResultSource(pageResultId: string): PageResultSourceRow | null {
  const row = getDb()
    .prepare(
      `SELECT pr.id, i.project_id, pr.url, pr.status, pr.screenshot
       FROM page_results pr
       JOIN inspections i ON i.id = pr.inspection_id
       WHERE pr.id = ?`,
    )
    .get(pageResultId) as PageResultSourceRow | undefined;
  return row ?? null;
}

/** 路径比较口径：忽略末尾斜杠差异，保留大小写（路径大小写敏感站点） */
function normalizePath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.replace(/\/+$/, '') || '/';
  return pathname;
}

/**
 * 人工覆盖基线的截图来源校验：来源页面 URL 必须与项目该路由解析出的地址同源同路径。
 * 跨页截图会让基线内容与路由不符，后续比对会出现整页伪差异。
 */
export function isSameRouteSource(pageUrl: string, baseUrl: string, routePath: string): boolean {
  try {
    const page = new URL(pageUrl);
    const expected = new URL(resolveRouteUrl(baseUrl, routePath));
    return (
      page.origin === expected.origin && normalizePath(page.pathname) === normalizePath(expected.pathname)
    );
  } catch {
    return false;
  }
}

export interface ManualBaselineInput {
  project: Pick<ProjectDto, 'id' | 'routes' | 'baseUrl'>;
  routePath: string;
  /** 由路由层按项目路由解析；缺失时按路径原样记录 */
  routeName: string | null;
  pageResultId: string;
}

/**
 * 用同项目某次巡检的成功页截图覆盖基线：
 * 复制截图到基线路径（同键复用同一文件），记录 source='manual'，重复覆盖幂等。
 */
export function upsertManualBaseline(input: ManualBaselineInput): VisualBaselineDto {
  const page = getPageResultSource(input.pageResultId);
  if (!page) throw notFound('页面结果不存在');
  if (page.project_id !== input.project.id) {
    throw baselineSourceInvalid('页面结果不属于该项目，不能作为基线来源');
  }
  if (page.status !== 'success') {
    throw baselineSourceInvalid('只有巡检成功的页面才能作为基线来源');
  }
  if (!page.screenshot) {
    throw baselineSourceInvalid('该页面结果没有截图，不能作为基线来源');
  }
  if (!isSameRouteSource(page.url, input.project.baseUrl, input.routePath)) {
    throw baselineSourceInvalid('截图来源页面与目标页面路径不一致，请用该页面自身的截图覆盖基线', [
      { path: 'pageResultId', message: `来源页面 ${page.url} 与 ${resolveRouteUrl(input.project.baseUrl, input.routePath)} 不一致` },
    ]);
  }

  const sourceAbs = absoluteFromRelative(page.screenshot);
  if (!fs.existsSync(sourceAbs)) throw notFound('页面截图文件不存在');
  const data = fs.readFileSync(sourceAbs);
  const size = readPngSize(data);
  if (!size) throw baselineSourceInvalid('页面截图不是可识别的 PNG 图片，不能作为基线来源');

  const relPath = baselineRelativePath(input.project.id, input.routePath);
  const targetAbs = absoluteFromRelative(relPath);
  bucketDir('visual-baselines', input.project.id);
  fs.writeFileSync(targetAbs, data);

  const now = new Date().toISOString();
  const id = randomUUID();
  getDb()
    .prepare(
      `INSERT INTO visual_baselines
        (id, project_id, route_path, route_name, screenshot, width, height, source, inspection_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', NULL, ?, ?)
       ON CONFLICT(project_id, route_path) DO UPDATE SET
         route_name  = excluded.route_name,
         screenshot  = excluded.screenshot,
         width       = excluded.width,
         height      = excluded.height,
         source      = 'manual',
         inspection_id = NULL,
         updated_at  = excluded.updated_at`,
    )
    .run(id, input.project.id, input.routePath, input.routeName, relPath, size.width, size.height, now, now);

  const saved = getDb()
    .prepare('SELECT * FROM visual_baselines WHERE project_id = ? AND route_path = ?')
    .get(input.project.id, input.routePath) as BaselineRow | undefined;
  if (!saved) throw notFound('基线记录保存失败');
  return toDto(saved);
}

export interface AutoBaselineInput {
  projectId: string;
  routePath: string;
  routeName: string | null;
  inspectionId: string;
  data: Buffer;
  width: number;
  height: number;
}

/**
 * 首次成功页自动建立基线：复制本次截图到基线路径并写库。
 * 已有同键基线时返回 null 且不写文件，保证人工覆盖的基线不会被自动建立覆盖。
 */
export function createAutoBaselineIfAbsent(input: AutoBaselineInput): VisualBaselineDto | null {
  const existing = getDb()
    .prepare('SELECT id FROM visual_baselines WHERE project_id = ? AND route_path = ?')
    .get(input.projectId, input.routePath) as { id: string } | undefined;
  if (existing) return null;

  const relPath = baselineRelativePath(input.projectId, input.routePath);
  bucketDir('visual-baselines', input.projectId);
  fs.writeFileSync(absoluteFromRelative(relPath), input.data);

  const now = new Date().toISOString();
  const id = randomUUID();
  getDb()
    .prepare(
      `INSERT INTO visual_baselines
        (id, project_id, route_path, route_name, screenshot, width, height, source, inspection_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'auto', ?, ?, ?)`,
    )
    .run(
      id,
      input.projectId,
      input.routePath,
      input.routeName,
      relPath,
      input.width,
      input.height,
      input.inspectionId,
      now,
      now,
    );

  const saved = getDb()
    .prepare('SELECT * FROM visual_baselines WHERE project_id = ? AND route_path = ?')
    .get(input.projectId, input.routePath) as BaselineRow | undefined;
  if (!saved) throw notFound('基线记录保存失败');
  return toDto(saved);
}

/** 删除基线记录与截图文件；下次巡检自动重建 */
export function deleteBaseline(projectId: string, baselineId: string): void {
  const row = getDb()
    .prepare('SELECT * FROM visual_baselines WHERE id = ? AND project_id = ?')
    .get(baselineId, projectId) as BaselineRow | undefined;
  if (!row) throw notFound('基线不存在');
  getDb().prepare('DELETE FROM visual_baselines WHERE id = ?').run(baselineId);
  try {
    fs.rmSync(absoluteFromRelative(row.screenshot), { force: true });
  } catch {
    // 文件已缺失或路径异常时只跳过删除：数据库记录已清理，下次巡检会重建基线
  }
}
