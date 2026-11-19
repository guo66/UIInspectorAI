import type { AiStatus, DiagnosisOutput, RawIssue } from '@uiai/shared';
import { logger } from '../../lib/logger.js';
import { getIssue, getIssueOrThrow } from '../../repositories/issues.js';
import { getPageResultRaw } from '../../repositories/inspections.js';
import { saveDiagnosis, setIssueAiStatus } from '../../repositories/diagnoses.js';
import { diagnoseIssue, isAiUsable } from './diagnose.js';

export interface DiagnoseOutcome {
  issueId: string;
  status: AiStatus;
  reason?: string;
}

/** 把库里的异常还原成规则层的 RawIssue，供 Prompt 使用 */
function toRawIssue(detail: NonNullable<ReturnType<typeof getIssue>>): RawIssue {
  return {
    ruleId: detail.ruleId,
    type: detail.type,
    severity: detail.severity,
    title: detail.title,
    description: detail.description,
    selector: detail.selector ?? undefined,
    elementTag: detail.elementTag ?? undefined,
    elementText: detail.elementText ?? undefined,
    bbox: detail.bbox ?? undefined,
    evidence: detail.evidence,
  };
}

/**
 * 诊断单个异常并持久化。
 * 任何失败只把 ai_status 置为 failed/skipped，绝不抛出，保证巡检与展示不受影响。
 */
export async function diagnoseIssueById(issueId: string): Promise<DiagnoseOutcome> {
  const detail = getIssue(issueId);
  if (!detail) return { issueId, status: 'failed', reason: '异常不存在' };

  if (!isAiUsable()) {
    setIssueAiStatus(issueId, 'skipped');
    return { issueId, status: 'skipped', reason: 'AI 不可用（已关闭或缺少 API Key）' };
  }

  const page = getPageResultRaw(detail.pageResultId);
  setIssueAiStatus(issueId, 'pending');

  const result = await diagnoseIssue({
    issue: toRawIssue(detail),
    context: {
      url: detail.url,
      routeName: page?.routeName ?? null,
      domSummary: page?.domSummary ?? null,
      consoleLog: page?.consoleLog ?? [],
      networkLog: page?.networkLog ?? [],
    },
  });

  if (!result.ok) {
    setIssueAiStatus(issueId, 'failed');
    logger.warn({ issueId, reason: result.reason }, 'AI 诊断未产出有效结果');
    return { issueId, status: 'failed', reason: result.reason };
  }

  saveDiagnosis(issueId, result.output, {
    model: result.model,
    latencyMs: result.latencyMs,
    raw: JSON.stringify(result.output),
  });
  setIssueAiStatus(issueId, 'done');
  return { issueId, status: 'done' };
}

export function saveManualDiagnosis(issueId: string, output: DiagnosisOutput, model: string, latencyMs: number): void {
  saveDiagnosis(issueId, output, { model, latencyMs, raw: JSON.stringify(output) });
  setIssueAiStatus(issueId, 'done');
}

export { getIssueOrThrow };
