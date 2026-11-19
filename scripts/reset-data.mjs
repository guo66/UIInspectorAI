// 清理巡检数据（演示前重置用）
// 用法：
//   node scripts/reset-data.mjs            # 只清巡检记录、异常、诊断与产物，保留项目配置
//   node scripts/reset-data.mjs --all      # 连项目一起清空
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const requireFromServer = createRequire(new URL('../apps/server/package.json', import.meta.url));
const Database = requireFromServer('better-sqlite3');

const root = path.resolve(import.meta.dirname, '..');
const dbFile = path.join(root, 'data', 'inspector.db');
const storageDir = path.join(root, 'storage');
const wipeAll = process.argv.includes('--all');

if (!fs.existsSync(dbFile)) {
  console.log('数据库不存在，无需清理：', dbFile);
  process.exit(0);
}

const db = new Database(dbFile);
const count = (table) => db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get().c;

const before = {
  diagnoses: count('diagnoses'),
  issues: count('issues'),
  page_results: count('page_results'),
  inspections: count('inspections'),
  projects: count('projects'),
};

db.exec('BEGIN');
try {
  db.exec('DELETE FROM diagnoses');
  db.exec('DELETE FROM issues');
  db.exec('DELETE FROM page_results');
  db.exec('DELETE FROM inspections');
  if (wipeAll) db.exec('DELETE FROM projects');
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  console.error('清理失败：', err.message);
  process.exit(1);
}
db.close();

// 清理截图 / 快照 / 报告文件
let removedFiles = 0;
for (const bucket of ['screenshots', 'snapshots', 'reports']) {
  const dir = path.join(storageDir, bucket);
  if (!fs.existsSync(dir)) continue;
  for (const entry of fs.readdirSync(dir)) {
    const target = path.join(dir, entry);
    fs.rmSync(target, { recursive: true, force: true });
    removedFiles += 1;
  }
}

console.log('已清理：');
console.log(`  诊断 ${before.diagnoses} / 异常 ${before.issues} / 页面结果 ${before.page_results} / 巡检 ${before.inspections}`);
if (wipeAll) console.log(`  项目 ${before.projects}`);
console.log(`  产物目录条目 ${removedFiles} 个`);
console.log(wipeAll ? '提示：项目已被清空，演示前需重新创建。' : '提示：项目配置已保留。');
