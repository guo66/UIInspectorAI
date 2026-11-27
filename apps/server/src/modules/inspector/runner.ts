import { randomUUID } from 'node:crypto';
import type { PlanPage, StorageState } from '@uiai/shared';
import { writeStorageFile } from '../../lib/storage.js';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { noInspectionTarget } from '../../lib/errors.js';
import { resolveRouteUrl, assertUrlAllowed } from '../../lib/security.js';
import { getProjectCredential, getProjectOrThrow } from '../../repositories/projects.js';
import { ensureActivePlan } from '../../repositories/plans.js';
import {
  createInspection,
  createPageResult,
  finishInspection,
  getInspectionOrThrow,
  listPageResults,
  markRunning,
  refreshIssueCounters,
  setCurrentPage,
} from '../../repositories/inspections.js';
import { closeBrowser, createContext } from './browser.js';
import { applyCookies, login, type LoginInput } from './login.js';
import { attachCollectors, captureArtifacts, collectDomSummary, probeOverlaps } from './collector.js';
import { applyVisualSuppression, runRules } from '../rules/index.js';
import { runVisualCompare } from '../visual/baseline.js';
import { runInteractionSteps } from '../interaction/executor.js';
import { INTERACTION_MAX_STEPS_PER_PAGE, type InteractionStepLog } from '@uiai/shared';
import { createIssues, listIssues } from '../../repositories/issues.js';
import { diagnoseIssueById } from '../ai/service.js';
import { isAiUsable } from '../ai/diagnose.js';
import { runWithConcurrency } from '../../lib/concurrency.js';

/**
 * 巡检任务队列：进程内串行执行（MVP 不做分布式调度）。
 * 单进程同时只跑一个巡检，页面之间也串行，保证采集稳定性。
 */
interface InspectionTarget {
  path: string;
  name: string;
  steps: PlanPage['steps'];
  stateId?: string;
  stateName?: string;
}

interface InspectionJob {
  id: string;
  /** 任务开始时冻结的方案目标；一个页面状态也是一条目标 */
  pages: InspectionTarget[];
  submitEnabled: boolean;
  /** 插件导入的登录态；只在内存中，任务结束或超时即丢弃 */
  storageState?: StorageState;
  queuedAt: number;
}

function buildTargets(pages: PlanPage[]): InspectionTarget[] {
  return pages
    .filter((page) => page.enabled)
    .flatMap((page) => [
      { path: page.path, name: page.name, steps: page.steps },
      ...page.states
        .filter((state) => state.enabled)
        .map((state) => ({
          path: page.path,
          name: page.name,
          steps: state.steps,
          stateId: state.id,
          stateName: state.name,
        })),
    ]);
}

const queue: InspectionJob[] = [];
let draining = false;

export function startInspection(projectId: string): string {
  const project = getProjectOrThrow(projectId);
  const plan = ensureActivePlan(project.id, project.routes, project.interactionConfig);
  const pages = buildTargets(plan.plan.pages);
  if (pages.length === 0) throw noInspectionTarget();

  const inspection = createInspection({
    projectId: project.id,
    totalPages: pages.length,
    aiEnabled: project.aiEnabled,
    planId: plan.id,
    planVersion: plan.revision,
  });
  queue.push({ id: inspection.id, pages, submitEnabled: plan.plan.submitEnabled, queuedAt: Date.now() });
  void drain();
  return inspection.id;
}

/** 用插件导出的登录态发起全量巡检：跳过表单登录，直接注入 storageState */
export function startInspectionWithSession(projectId: string, storageState: StorageState): string {
  const project = getProjectOrThrow(projectId);
  const plan = ensureActivePlan(project.id, project.routes, project.interactionConfig);
  const pages = buildTargets(plan.plan.pages);
  if (pages.length === 0) throw noInspectionTarget();

  const inspection = createInspection({
    projectId: project.id,
    totalPages: pages.length,
    aiEnabled: project.aiEnabled,
    sessionSource: 'extension',
    planId: plan.id,
    planVersion: plan.revision,
  });
  queue.push({
    id: inspection.id,
    pages,
    submitEnabled: plan.plan.submitEnabled,
    storageState,
    queuedAt: Date.now(),
  });
  void drain();
  return inspection.id;
}

async function drain(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (queue.length > 0) {
      const job = queue.shift();
      if (!job) break;
      try {
        const expired =
          job.storageState !== undefined && Date.now() - job.queuedAt > config.extension.sessionTtlMs;
        if (expired) {
          finishInspection(job.id, {
            status: 'failed',
            passed: 0,
            failed: 0,
            error: 'SESSION_EXPIRED：登录态在队列中等待过久，请重新导入',
          });
          logger.warn({ inspectionId: job.id }, '插件登录态已过期，跳过任务');
          continue;
        }
        await runInspection(job);
      } catch (err) {
        logger.error({ err, inspectionId: job.id }, '巡检任务执行异常');
        try {
          finishInspection(job.id, { status: 'failed', passed: 0, failed: 0, error: (err as Error).message });
        } catch {
          /* 数据库也可能不可用，忽略 */
        }
      }
    }
  } finally {
    draining = false;
  }
}

/** 执行一次完整巡检 */
async function runInspection(job: InspectionJob): Promise<void> {
  const inspectionId = job.id;
  const inspection = getInspectionOrThrow(inspectionId);
  const project = getProjectOrThrow(inspection.projectId);
  const credential = getProjectCredential(project.id);

  const loginInput: LoginInput = {
    loginType: project.loginType,
    loginUrl: project.loginUrl,
    username: credential.username,
    password: credential.password,
    loginConfig: (credential.loginConfig as LoginInput['loginConfig']) ?? null,
  };

  const routes = job.pages;
  markRunning(inspectionId);
  logger.info(
    {
      inspectionId,
      project: project.name,
      pages: routes.length,
      aiEnabled: project.aiEnabled,
      sessionSource: job.storageState ? 'extension' : project.loginType,
      planVersion: inspection.planVersion,
    },
    '巡检开始',
  );

  let passed = 0;
  let failed = 0;
  let context: Awaited<ReturnType<typeof createContext>> | null = null;

  try {
    context = await createContext(job.storageState);
    if (!job.storageState) await applyCookies(context, loginInput);

    let page = await context.newPage();
    page.setDefaultTimeout(config.browser.navTimeoutMs);

    if (job.storageState) {
      // 不做额外登录页判定：部分系统的已登录路由也在 /login#/...，按路径会误杀
      logger.info({ inspectionId }, '插件登录态已注入');
    } else {
      const loginResult = await login(page, loginInput);
      if (!loginResult.ok) {
        const reason = `自动登录失败：${loginResult.reason ?? '未知原因'}`;
        logger.warn({ inspectionId, reason }, '巡检中止');
        finishInspection(inspectionId, { status: 'failed', passed: 0, failed: routes.length, error: reason });
        return;
      }
      logger.info({ inspectionId, loginMs: loginResult.elapsedMs }, '自动登录成功');
    }

    for (let index = 0; index < routes.length; index += 1) {
      const route = routes[index];
      const pageLabel = route.stateName ? `${route.name} · ${route.stateName}` : route.name;
      setCurrentPage(inspectionId, pageLabel, index);
      const url = resolveRouteUrl(project.baseUrl, route.path);

      const collectors = attachCollectors(page);
      const startedAt = Date.now();

      try {
        assertUrlAllowed(url, `页面「${pageLabel}」`);

        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.browser.navTimeoutMs });
        // SPA 常驻请求会阻塞 networkidle，因此只做有限等待
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
        await page.waitForTimeout(config.browser.settleMs);
        // 结算 XHR/fetch 响应体（≤2s）：超时或不可读只标记样本，不影响页面结果
        await collectors.settleApiBodies();

        const executeSteps = async (): Promise<InteractionStepLog[]> => {
          try {
            const interaction = await runInteractionSteps({
              page,
              pageUrl: url,
              routePath: route.path,
              projectRoutePaths: routes.map((item) => item.path),
              interactionConfig: { version: 1, submitEnabled: job.submitEnabled, steps: route.steps },
              interactionEnabled: config.enhancement.interactionEnabled,
              maxStepsPerPage: Math.min(config.enhancement.maxStepsPerPage, INTERACTION_MAX_STEPS_PER_PAGE),
              getRequestCount: collectors.apiRequestCount,
              networkLog: collectors.networkLog,
              // 存量配置引用已删除页面时只在首屏记录一次 route_unmatched，避免每页重复
              includeUnmatchedSteps: index === 0,
            });
            if (interaction.log.length > 0) {
              // 点击可能触发新的 XHR/fetch：再结算一次响应体，让 R8/R11 覆盖交互触发的接口异常
              await collectors.settleApiBodies();
            }
            return interaction.log;
          } catch (err) {
            logger.warn({ err, route: pageLabel }, '交互执行整体失败，已跳过该环节');
            return [];
          }
        };

        // 状态变体先到达目标状态，再采集 DOM/截图；普通页面在采集后执行步骤
        let interactionLog = route.stateId ? await executeSteps() : [];
        if (route.stateId) await page.waitForTimeout(300);

        const loadMs = Date.now() - startedAt;
        const domSummary = await collectDomSummary(page);
        const overlaps = await probeOverlaps(page).catch(() => []);
        const pageResultId = randomUUID();
        const artifacts = await captureArtifacts(page, inspectionId, pageResultId);

        // 状态变体复用同一 path，视觉基线无法区分，先跳过比对
        const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
        let visualDiff = route.stateId
          ? {
              status: 'skipped' as const,
              reason: 'state_variant',
              width: viewport.width,
              height: viewport.height,
              diffPixels: 0,
              ratio: 0,
              clusters: [],
              threshold: project.visualConfig.threshold,
              pixelTolerance: project.visualConfig.pixelTolerance,
            }
          : await runVisualCompare({
              context,
              projectId: project.id,
              routePath: route.path,
              routeName: pageLabel,
              inspectionId,
              pageResultId,
              screenshotRelPath: artifacts.screenshot,
              visualConfig: project.visualConfig,
            });

        if (!route.stateId) interactionLog = await executeSteps();

        // 规则检测：纯函数，不依赖 AI；单条规则抛错已在执行器内隔离
        const rawIssues = runRules({
          url,
          routeName: pageLabel,
          viewport: page.viewportSize() ?? { width: 1440, height: 900 },
          loadMs,
          domSummary,
          consoleLog: collectors.consoleLog,
          networkLog: collectors.networkLog,
          overlaps,
          visualDiff,
          visualConfig: project.visualConfig,
          apiResponses: collectors.apiResponses,
          apiExpectations: project.apiExpectations,
          interactions: interactionLog,
        });
        // 同页已由布局类静态规则报出异常时，视觉结论让位并记录抑制来源
        const suppression = applyVisualSuppression(rawIssues, visualDiff);
        visualDiff = suppression.visualDiff ?? visualDiff;
        const issues = suppression.issues;

        createPageResult({
          id: pageResultId,
          inspectionId,
          url,
          routeName: pageLabel,
          status: 'success',
          httpStatus: collectors.mainStatus(),
          loadMs,
          screenshot: artifacts.screenshot,
          snapshot: artifacts.snapshot,
          consoleLog: collectors.consoleLog,
          networkLog: collectors.networkLog,
          domSummary,
          visualDiff,
          interactionLog,
          viewport: page.viewportSize() ?? undefined,
          captureSource: 'playwright',
          error: null,
          seq: index,
        });
        passed += 1;

        if (issues.length > 0) {
          createIssues(
            issues.map((issue) => ({
              inspectionId,
              pageResultId,
              projectId: project.id,
              url,
              issue,
            })),
          );
          refreshIssueCounters(inspectionId);
        }

        logger.info(
          { inspectionId, route: pageLabel, loadMs, nodes: domSummary.nodeCount, issues: issues.length },
          '页面采集完成',
        );
      } catch (err) {
        failed += 1;
        const message = (err as Error).message.split('\n')[0].slice(0, 500);
        createPageResult({
          id: randomUUID(),
          inspectionId,
          url,
          routeName: pageLabel,
          status: 'failed',
          httpStatus: null,
          loadMs: Date.now() - startedAt,
          screenshot: null,
          snapshot: null,
          consoleLog: collectors.consoleLog,
          networkLog: collectors.networkLog,
          domSummary: null,
          viewport: page.viewportSize() ?? undefined,
          captureSource: 'playwright',
          error: message,
          seq: index,
        });
        logger.warn({ inspectionId, route: pageLabel, message }, '页面采集失败（不中断任务）');

        // 失败后重建页面，避免残留的挂起导航影响后续页面
        await page.close().catch(() => undefined);
        page = await context.newPage();
        page.setDefaultTimeout(config.browser.navTimeoutMs);
      } finally {
        collectors.detach();
        // 完成后立即推进计数：donePages 表示"已处理完的页数"，最终应等于 totalPages
        setCurrentPage(inspectionId, routes[index + 1]?.name ?? '', index + 1);
      }
    }

    // AI 诊断：只针对 high/medium，失败不影响巡检结果
    if (inspection.aiEnabled && isAiUsable()) {
      try {
        const pending = listIssues({ inspectionId, limit: 200 }).filter((issue) => issue.severity !== 'low');
        if (pending.length > 0) {
          logger.info({ inspectionId, count: pending.length }, '开始 AI 诊断');
          await runWithConcurrency(pending, config.ai.concurrency, async (issue) => {
            await diagnoseIssueById(issue.id);
          });
          logger.info({ inspectionId }, 'AI 诊断结束');
        }
      } catch (err) {
        logger.error({ err, inspectionId }, 'AI 诊断整体失败（不影响巡检结果）');
      }
    }

    const status: 'success' | 'partial' | 'failed' =
      failed === 0 ? 'success' : passed > 0 ? 'partial' : 'failed';
    finishInspection(inspectionId, { status, passed, failed });
    refreshIssueCounters(inspectionId);
    writeReport(inspectionId);
    logger.info({ inspectionId, status, passed, failed }, '巡检结束');
  } catch (err) {
    const message = (err as Error).message.slice(0, 500);
    logger.error({ err, inspectionId }, '巡检执行失败');
    finishInspection(inspectionId, { status: 'failed', passed, failed, error: message });
  } finally {
    await context?.close().catch(() => undefined);
  }
}

/** 生成巡检报告 JSON（阶段 5 报告页与导出复用） */
function writeReport(inspectionId: string): void {
  const inspection = getInspectionOrThrow(inspectionId);
  const pages = listPageResults(inspectionId);
  const report = {
    inspection,
    pages,
    generatedAt: new Date().toISOString(),
  };
  writeStorageFile(`reports/${inspectionId}.json`, JSON.stringify(report, null, 2));
}

/** 进程退出时释放浏览器 */
export async function shutdownInspector(): Promise<void> {
  queue.length = 0;
  await closeBrowser();
}
