import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config, ensureDirs } from '../config.js';
import { logger } from '../lib/logger.js';

let instance: Database.Database | null = null;

/** 当前数据库结构版本；提升时在 runMigrations 中补对应步骤 */
const SCHEMA_VERSION = 5;

/**
 * 存量库补列清单：schema.sql 的 CREATE TABLE IF NOT EXISTS 不给已存在的表加列，
 * 因此每次启动按 PRAGMA table_info 判断后补列，重复执行无副作用。
 */
const COLUMN_MIGRATIONS: { table: string; columns: Record<string, string> }[] = [
  {
    table: 'projects',
    columns: {
      interaction_config: 'TEXT',
      api_expectations: 'TEXT',
      visual_config: 'TEXT',
      active_plan_id: 'TEXT',
    },
  },
  {
    table: 'page_results',
    columns: {
      interaction_log: 'TEXT',
      visual_diff: 'TEXT',
      viewport_width: 'INTEGER',
      viewport_height: 'INTEGER',
      capture_source: 'TEXT',
    },
  },
  {
    table: 'inspections',
    columns: {
      kind: "TEXT NOT NULL DEFAULT 'full'",
      session_source: 'TEXT',
      plan_id: 'TEXT',
      plan_version: 'INTEGER',
    },
  },
];

function existingColumns(db: Database.Database, table: string): Set<string> {
  const rows = db.pragma(`table_info(${table})`) as { name: string }[];
  return new Set(rows.map((row) => row.name));
}

/** 只加不删：补齐缺失列，返回本次新增的列（供启动日志） */
function addMissingColumns(db: Database.Database): string[] {
  const added: string[] = [];
  for (const { table, columns } of COLUMN_MIGRATIONS) {
    const existing = existingColumns(db, table);
    for (const [column, type] of Object.entries(columns)) {
      if (existing.has(column)) continue;
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      added.push(`${table}.${column}`);
    }
  }
  return added;
}

/** 幂等建表 + 补列：schema.sql 全部使用 CREATE ... IF NOT EXISTS */
function runMigrations(db: Database.Database): void {
  const schemaPath = path.join(import.meta.dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(sql);

  const added = addMissingColumns(db);
  const version = db.pragma('user_version', { simple: true }) as number;
  if (version < SCHEMA_VERSION) db.pragma(`user_version = ${SCHEMA_VERSION}`);
  if (added.length > 0) {
    logger.info({ added, fromVersion: version, toVersion: SCHEMA_VERSION }, '数据库结构迁移完成');
  }
}

export function getDb(): Database.Database {
  if (instance) return instance;
  ensureDirs();
  const db = new Database(config.dbFile);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  runMigrations(db);
  instance = db;
  logger.info({ file: config.dbFile }, 'SQLite 已连接并完成建表');
  return db;
}

export function closeDb(): void {
  if (instance) {
    instance.close();
    instance = null;
  }
}

/** 供 /api/health 使用 */
export function pingDb(): boolean {
  try {
    getDb().prepare('SELECT 1 AS ok').get();
    return true;
  } catch (err) {
    logger.error({ err }, '数据库健康检查失败');
    return false;
  }
}
