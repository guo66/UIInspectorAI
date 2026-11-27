import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { z } from 'zod';
import type {
  ApiExpectation,
  InteractionConfig,
  ProjectCreateSchema,
  ProjectDto,
  ProjectUpdateSchema,
  VisualConfig,
} from '@uiai/shared';
import {
  createEnhancementConfigSchema,
  normalizeApiExpectations,
  normalizeInteractionConfig,
  normalizeVisualConfig,
} from '@uiai/shared';
import { getDb } from '../db/index.js';
import { encryptSecret, decryptSecret } from '../lib/crypto.js';
import { notFound } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { assertUrlAllowed, resolveRouteUrl } from '../lib/security.js';
import { absoluteFromRelative } from '../lib/storage.js';
import { parseWith } from '../lib/validate.js';
import { syncPlanFromRoutes } from './plans.js';

type CreateInput = z.infer<typeof ProjectCreateSchema>;
type UpdateInput = z.infer<typeof ProjectUpdateSchema>;

interface ProjectRow {
  id: string;
  name: string;
  base_url: string;
  login_url: string | null;
  username: string | null;
  password_enc: string | null;
  login_type: string;
  login_config: string | null;
  routes: string;
  ai_enabled: number;
  interaction_config: string | null;
  api_expectations: string | null;
  visual_config: string | null;
  created_at: string;
  updated_at: string;
  last_inspection_status?: string | null;
  last_inspection_at?: string | null;
}

function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** 行 -> 对外 DTO：密码只回传 hasPassword */
function toDto(row: ProjectRow): ProjectDto {
  return {
    id: row.id,
    name: row.name,
    baseUrl: row.base_url,
    loginUrl: row.login_url,
    loginType: row.login_type as ProjectDto['loginType'],
    username: row.username,
    hasPassword: Boolean(row.password_enc),
    loginConfig: parseJson(row.login_config, null),
    routes: parseJson(row.routes, []),
    aiEnabled: row.ai_enabled === 1,
    interactionConfig: normalizeInteractionConfig(parseJson(row.interaction_config, null)),
    apiExpectations: normalizeApiExpectations(parseJson(row.api_expectations, null)),
    visualConfig: normalizeVisualConfig(parseJson(row.visual_config, null)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastInspectionStatus: (row.last_inspection_status ?? null) as ProjectDto['lastInspectionStatus'],
    lastInspectionAt: row.last_inspection_at ?? null,
  };
}

const SELECT_BASE = `
  SELECT p.*,
    (SELECT i.status    FROM inspections i WHERE i.project_id = p.id AND i.kind = 'full' ORDER BY i.started_at DESC LIMIT 1) AS last_inspection_status,
    (SELECT i.started_at FROM inspections i WHERE i.project_id = p.id AND i.kind = 'full' ORDER BY i.started_at DESC LIMIT 1) AS last_inspection_at
  FROM projects p
`;

/** 创建/更新前统一校验目标地址白名单 */
function assertProjectUrls(input: { baseUrl?: string; loginUrl?: string | null; routes?: { path: string }[] }) {
  if (input.baseUrl) assertUrlAllowed(input.baseUrl, '项目访问地址');
  if (input.loginUrl) assertUrlAllowed(input.loginUrl, '登录地址');
  for (const route of input.routes ?? []) {
    if (!input.baseUrl) continue;
    const abs = resolveRouteUrl(input.baseUrl, route.path);
    assertUrlAllowed(abs, `页面路径 ${route.path}`);
  }
}

interface EnhancementInput {
  interactionConfig?: unknown;
  apiExpectations?: unknown;
  visualConfig?: unknown;
}

interface NormalizedEnhancement {
  interactionConfig?: InteractionConfig;
  apiExpectations?: ApiExpectation[];
  visualConfig?: VisualConfig;
}

/**
 * 三个增强配置字段的结构校验，并交叉校验交互步骤的 routePath 是否命中项目路由。
 * 未传的字段保持 undefined（更新时表示不修改，创建时落 NULL 由读取端给默认值）。
 */
function normalizeEnhancement(
  input: EnhancementInput,
  routes: readonly { path: string }[],
): NormalizedEnhancement {
  const parsed = parseWith(createEnhancementConfigSchema(routes), {
    interactionConfig: input.interactionConfig,
    apiExpectations: input.apiExpectations,
    visualConfig: input.visualConfig,
  });
  return {
    interactionConfig: input.interactionConfig === undefined ? undefined : parsed.interactionConfig,
    apiExpectations: input.apiExpectations === undefined ? undefined : parsed.apiExpectations,
    visualConfig: input.visualConfig === undefined ? undefined : parsed.visualConfig,
  };
}

export function listProjects(): ProjectDto[] {
  const rows = getDb().prepare(`${SELECT_BASE} ORDER BY p.created_at DESC`).all() as ProjectRow[];
  return rows.map(toDto);
}

export function getProject(id: string): ProjectDto | null {
  const row = getDb().prepare(`${SELECT_BASE} WHERE p.id = ?`).get(id) as ProjectRow | undefined;
  return row ? toDto(row) : null;
}

export function getProjectOrThrow(id: string): ProjectDto {
  const project = getProject(id);
  if (!project) throw notFound('项目不存在');
  return project;
}

/** 仅供巡检执行器使用：返回明文密码与原始配置 */
export function getProjectCredential(id: string): {
  username: string | null;
  password: string | null;
  loginConfig: unknown;
} {
  const row = getDb()
    .prepare('SELECT username, password_enc, login_config FROM projects WHERE id = ?')
    .get(id) as Pick<ProjectRow, 'username' | 'password_enc' | 'login_config'> | undefined;
  if (!row) throw notFound('项目不存在');
  return {
    username: row.username,
    password: decryptSecret(row.password_enc),
    loginConfig: parseJson(row.login_config, null),
  };
}

export function createProject(input: CreateInput): ProjectDto {
  assertProjectUrls(input);
  const enhancement = normalizeEnhancement(input, input.routes);
  const id = randomUUID();
  const now = new Date().toISOString();
  getDb()
    .prepare(
      `INSERT INTO projects
        (id, name, base_url, login_url, username, password_enc, login_type, login_config, routes, ai_enabled,
         interaction_config, api_expectations, visual_config, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.name,
      input.baseUrl,
      input.loginUrl ?? null,
      input.username ?? null,
      input.password ? encryptSecret(input.password) : null,
      input.loginType,
      input.loginConfig ? JSON.stringify(input.loginConfig) : null,
      JSON.stringify(input.routes),
      input.aiEnabled ? 1 : 0,
      enhancement.interactionConfig ? JSON.stringify(enhancement.interactionConfig) : null,
      enhancement.apiExpectations ? JSON.stringify(enhancement.apiExpectations) : null,
      enhancement.visualConfig ? JSON.stringify(enhancement.visualConfig) : null,
      now,
      now,
    );
  syncPlanFromRoutes(id, input.routes, input.interactionConfig ?? null);
  return getProjectOrThrow(id);
}

export function updateProject(id: string, input: UpdateInput): ProjectDto {
  const existing = getProjectOrThrow(id);
  assertProjectUrls(input);

  // 步骤 routePath 需要对照更新后的有效路由校验：请求带 routes 时以请求为准
  const enhancement = normalizeEnhancement(input, input.routes ?? existing.routes);

  const fields: string[] = [];
  const values: unknown[] = [];
  const set = (col: string, val: unknown) => {
    fields.push(`${col} = ?`);
    values.push(val);
  };

  if (input.name !== undefined) set('name', input.name);
  if (input.baseUrl !== undefined) set('base_url', input.baseUrl);
  if (input.loginUrl !== undefined) set('login_url', input.loginUrl ?? null);
  if (input.username !== undefined) set('username', input.username ?? null);
  if (input.loginType !== undefined) set('login_type', input.loginType);
  if (input.loginConfig !== undefined) {
    set('login_config', input.loginConfig ? JSON.stringify(input.loginConfig) : null);
  }
  if (input.routes !== undefined) set('routes', JSON.stringify(input.routes));
  if (input.aiEnabled !== undefined) set('ai_enabled', input.aiEnabled ? 1 : 0);
  if (input.interactionConfig !== undefined) {
    set('interaction_config', enhancement.interactionConfig ? JSON.stringify(enhancement.interactionConfig) : null);
  }
  if (input.apiExpectations !== undefined) {
    set('api_expectations', enhancement.apiExpectations ? JSON.stringify(enhancement.apiExpectations) : null);
  }
  if (input.visualConfig !== undefined) {
    set('visual_config', enhancement.visualConfig ? JSON.stringify(enhancement.visualConfig) : null);
  }
  // 密码：传空或未传表示保持不变，传非空表示重置
  if (input.password) set('password_enc', encryptSecret(input.password));

  if (fields.length === 0) return existing;

  set('updated_at', new Date().toISOString());
  values.push(id);
  getDb().prepare(`UPDATE projects SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  if (input.routes !== undefined || input.interactionConfig !== undefined) {
    syncPlanFromRoutes(
      id,
      input.routes ?? existing.routes,
      enhancement.interactionConfig ?? existing.interactionConfig,
    );
  }
  return getProjectOrThrow(id);
}

export function deleteProject(id: string): void {
  const result = getDb().prepare('DELETE FROM projects WHERE id = ?').run(id);
  if (result.changes === 0) throw notFound('项目不存在');
  removeBaselineDir(id);
}

/**
 * 基线截图不在数据库外键管理范围内，删除项目后显式清理目录。
 * 清理失败只记日志：项目记录已删除，残留文件不影响后续巡检，避免把删除回滚成半成品状态。
 */
function removeBaselineDir(projectId: string): void {
  try {
    const abs = absoluteFromRelative(`visual-baselines/${projectId}`);
    fs.rmSync(abs, { recursive: true, force: true });
  } catch (err) {
    logger.warn({ err, projectId }, '清理项目视觉基线目录失败');
  }
}
