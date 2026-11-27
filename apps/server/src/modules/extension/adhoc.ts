import { randomUUID } from 'node:crypto';
import type { AdhocCapture, AdhocInspectionResult, IssueDto, VisualDiffSummary } from '@uiai/shared';
import { config } from '../../config.js';
import { badRequest, conflict } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { assertUrlAllowed } from '../../lib/security.js';
import { toRelativeStoragePath, writeStorageFile } from '../../lib/storage.js';
import { createProject, getProjectOrThrow } from '../../repositories/projects.js';
import {
  createAdhocInspection,
  createPageResult,
  finishInspection,
  refreshIssueCounters,
} from '../../repositories/inspections.js';
import { createIssues, listIssues } from '../../repositories/issues.js';
import { runRules } from '../rules/index.js';
import { findProjectByOrigin } from './projects.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_SCREENSHOT_BYTES = 6 * 1024 * 1024;

function decodeScreenshot(dataUrl: string): Buffer {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0 || !buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw badRequest('截图不是合法的 PNG');
  }
  if (buffer.length > MAX_SCREENSHOT_BYTES) throw badRequest('截图超过 6MB 上限');
  return buffer;
}

function routePathOf(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

function visualSkipped(
  visualConfig: { threshold: number; pixelTolerance: number },
  capture: AdhocCapture,
): VisualDiffSummary {
  return {
    status: 'skipped',
    reason: 'adhoc_not_compared',
    width: capture.viewport.width,
    height: capture.viewport.height,
    diffPixels: 0,
    ratio: 0,
    clusters: [],
    threshold: visualConfig.threshold,
    pixelTolerance: visualConfig.pixelTolerance,
  };
}

/**
 * 按 origin 匹配项目；没有则用当前页自动建一个（routes 仅占位，后续由巡检方案接管）。
 * 自动建项目让开发/测试首次点插件就能出结果，不必先到管理平台配置。
 */
function resolveProject(capture: AdhocCapture): { projectId: string; created: boolean } {
  const origin = new URL(capture.url).origin;
  const path = routePathOf(capture.url);
  const name = capture.title || capture.routeHint || path;

  if (capture.projectId) {
    const project = getProjectOrThrow(capture.projectId);
    if (new URL(project.baseUrl).origin !== origin) {
      throw conflict('项目访问地址与当前页面不同源，无法归入该项目');
    }
    return { projectId: project.id, created: false };
  }

  const matched = findProjectByOrigin(capture.url);
  if (matched) return { projectId: matched.id, created: false };

  const project = createProject({
    name: new URL(origin).hostname,
    baseUrl: origin,
    loginType: 'none',
    routes: [{ name: name.slice(0, 60), path: path.slice(0, 500) }],
    aiEnabled: config.ai.enabled,
  });
  return { projectId: project.id, created: true };
}

interface ArtifactInput {
  inspectionId: string;
  pageResultId: string;
  capture: AdhocCapture;
  screenshot: Buffer;
}

function storeArtifacts(input: ArtifactInput): { screenshotPath: string; snapshotPath: string | null } {
  const screenshotPath = toRelativeStoragePath('screenshots', input.inspectionId, `${input.pageResultId}.png`);
  writeStorageFile(screenshotPath, input.screenshot);

  if (!input.capture.htmlSnapshot) return { screenshotPath, snapshotPath: null };

  const snapshotPath = toRelativeStoragePath('snapshots', input.inspectionId, `${input.pageResultId}.html`);
  writeStorageFile(snapshotPath, input.capture.htmlSnapshot);
  return { screenshotPath, snapshotPath };
}

interface ResultInput {
  inspectionId: string;
  pageResultId: string;
  project: { id: string; name: string };
  issues: IssueDto[];
  projectCreated: boolean;
}

function buildResult(input: ResultInput): AdhocInspectionResult {
  return {
    inspectionId: input.inspectionId,
    pageResultId: input.pageResultId,
    projectId: input.project.id,
    projectName: input.project.name,
    issues: input.issues,
    issueCount: input.issues.length,
    highCount: input.issues.filter((issue) => issue.severity === 'high').length,
    screenshotUrl: `/api/files/screenshot/${input.pageResultId}`,
    visualStatus: 'skipped',
    projectCreated: input.projectCreated,
  };
}

/** 单页巡检：校验 → 落盘证据 → 跑规则 → 落库 → 返回结果，全程同步 */
export function runAdhocInspection(capture: AdhocCapture): AdhocInspectionResult {
  assertUrlAllowed(capture.url, '巡检页面');
  const screenshot = decodeScreenshot(capture.screenshotDataUrl);
  const { projectId, created } = resolveProject(capture);
  const project = getProjectOrThrow(projectId);
  const inspection = createAdhocInspection(projectId, project.aiEnabled);
  const pageResultId = randomUUID();
  const routeName = (capture.title || capture.routeHint || routePathOf(capture.url)).slice(0, 200);

  try {
    const { screenshotPath, snapshotPath } = storeArtifacts({
      inspectionId: inspection.id,
      pageResultId,
      capture,
      screenshot,
    });
    const visualDiff = visualSkipped(project.visualConfig, capture);
    const issues = runRules({
      url: capture.url,
      routeName,
      viewport: { width: capture.viewport.width, height: capture.viewport.height },
      loadMs: 0,
      domSummary: capture.domSummary,
      consoleLog: capture.consoleLog,
      networkLog: capture.networkLog,
      overlaps: capture.overlaps,
      visualDiff: null,
      visualConfig: project.visualConfig,
      apiResponses: capture.apiResponses ?? [],
      apiExpectations: project.apiExpectations,
      interactions: [],
    });

    createPageResult({
      id: pageResultId,
      inspectionId: inspection.id,
      url: capture.url,
      routeName,
      status: 'success',
      httpStatus: null,
      loadMs: 0,
      screenshot: screenshotPath,
      snapshot: snapshotPath,
      consoleLog: capture.consoleLog,
      networkLog: capture.networkLog,
      domSummary: capture.domSummary,
      visualDiff,
      interactionLog: [],
      viewport: { width: capture.viewport.width, height: capture.viewport.height },
      captureSource: 'extension',
      error: null,
      seq: 0,
    });

    if (issues.length > 0) {
      createIssues(
        issues.map((issue) => ({
          inspectionId: inspection.id,
          pageResultId,
          projectId,
          url: capture.url,
          issue,
        })),
      );
    }
    refreshIssueCounters(inspection.id);
    finishInspection(inspection.id, { status: 'success', passed: 1, failed: 0 });

    const fresh = listIssues({ inspectionId: inspection.id, limit: 200 });
    logger.info(
      { inspectionId: inspection.id, projectId, issues: fresh.length, viewport: capture.viewport },
      '插件单页巡检完成',
    );
    return buildResult({
      inspectionId: inspection.id,
      pageResultId,
      project,
      issues: fresh,
      projectCreated: created,
    });
  } catch (err) {
    const message = (err as Error).message.slice(0, 500);
    finishInspection(inspection.id, { status: 'failed', passed: 0, failed: 1, error: message });
    logger.warn({ err, inspectionId: inspection.id }, '插件单页巡检失败');
    throw err;
  }
}
