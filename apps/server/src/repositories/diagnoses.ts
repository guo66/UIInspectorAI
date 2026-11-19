import { randomUUID } from 'node:crypto';
import type { AiStatus, DiagnosisOutput } from '@uiai/shared';
import { getDb } from '../db/index.js';

export interface DiagnosisMeta {
  model: string;
  latencyMs: number;
  raw?: string;
}

/** 每次诊断都追加一条记录（保留历史），异常详情取最新一条 */
export function saveDiagnosis(issueId: string, output: DiagnosisOutput, meta: DiagnosisMeta): string {
  const id = randomUUID();
  getDb()
    .prepare(
      `INSERT INTO diagnoses
        (id, issue_id, is_issue, severity, category, title, description, root_cause, suggestion,
         confidence, model, latency_ms, raw, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      issueId,
      output.isIssue ? 1 : 0,
      output.severity,
      output.category,
      output.title,
      output.description,
      output.rootCause,
      output.suggestion,
      output.confidence,
      meta.model,
      meta.latencyMs,
      meta.raw ?? null,
      new Date().toISOString(),
    );
  return id;
}

export function setIssueAiStatus(issueId: string, status: AiStatus): void {
  getDb().prepare('UPDATE issues SET ai_status = ? WHERE id = ?').run(status, issueId);
}

export function countDiagnoses(issueId: string): number {
  const row = getDb().prepare('SELECT COUNT(*) AS c FROM diagnoses WHERE issue_id = ?').get(issueId) as { c: number };
  return row.c;
}
