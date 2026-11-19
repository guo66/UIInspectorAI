import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config, ensureDirs } from '../config.js';
import { logger } from '../lib/logger.js';

let instance: Database.Database | null = null;

/** 幂等建表：schema.sql 全部使用 CREATE ... IF NOT EXISTS */
function runMigrations(db: Database.Database): void {
  const schemaPath = path.join(import.meta.dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(sql);
  const version = db.pragma('user_version', { simple: true }) as number;
  if (version < 1) db.pragma('user_version = 1');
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
