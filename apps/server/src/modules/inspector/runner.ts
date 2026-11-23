import { randomUUID } from 'node:crypto';
import { writeStorageFile } from '../../lib/storage.js';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { resolveRouteUrl, assertUrlAllowed } from '../../lib/security.js';
import { getProjectCredential, getProjectOrThrow } from '../../repositories/projects.js';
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
const queue: string[] = [];
let draining = false;

export function startInspection(projectId: string): string {
  const project = getProjectOrThrow(projectId);
  const inspection = createInspection(project.id, project.routes.length, project.aiEnabled);
  queue.push(inspection.id);
  void drain();
  return inspection.id;
}

async function drain(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (queue.length > 0) {
      const id = queue.shift();
      if (!id) break;
      try {
        await runInspection(id);
      } catch (err) {
        logger.error({ err, inspectionId: id }, '巡检任务执行异常');
        try {
          finishInspection(id, { status: 'failed', passed: 0, failed: 0, error: (err as Error).message });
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
async function runInspection(inspectionId: string): Promise<void> {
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

  const routes = project.routes;
  markRunning(inspectionId);
  logger.info(
    { inspectionId, project: project.name, pages: routes.length, aiEnabled: project.aiEnabled },
    '巡检开始',
  );

  let passed = 0;
  let failed = 0;
  let context: Awaited<ReturnType<typeof createContext>> | null = null;

  try {
    context = await createContext();
    await applyCookies(context, loginInput);

    let page = await context.newPage();
    page.setDefaultTimeout(config.browser.navTimeoutMs);

    const loginResult = await login(page, loginInput);
    if (!loginResult.ok) {
      const reason = `自动登录失败：${loginResult.reason ?? '未知原因'}`;
      logger.warn({ inspectionId, reason }, '巡检中止');
      finishInspection(inspectionId, { status: 'failed', passed: 0, failed: routes.length, error: reason });
      return;
    }
    logger.info({ inspectionId, loginMs: loginResult.elapsedMs }, '自动登录成功');

    for (let index = 0; index < routes.length; index += 1) {
      const route = routes[index];
      setCurrentPage(inspectionId, route.name, index);
      const url = resolveRouteUrl(project.baseUrl, route.path);

      const collectors = attachCollectors(page);
      const startedAt = Date.now();

      try {
        assertUrlAllowed(url, `页面「${route.name}」`);

        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.browser.navTimeoutMs });
        // SPA 常驻请求会阻塞 networkidle，因此只做有限等待
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
        await page.waitForTimeout(config.browser.settleMs);
        // 结算 XHR/fetch 响应体（≤2s）：超时或不可读只标记样本，不影响页面结果
        await collectors.settleApiBodies();

        const loadMs = Date.now() - startedAt;
        const domSummary = await collectDomSummary(page);
        const overlaps = await probeOverlaps(page).catch(() => []);
        const pageResultId = randomUUID();
        const artifacts = await captureArtifacts(page, inspectionId, pageResultId);

        // 视觉比对：只测量不归因；任何失败降级为 skipped，不影响页面结果
        let visualDiff = await runVisualCompare({
          context,
          projectId: project.id,
          routePath: route.path,
          routeName: route.name,
          inspectionId,
          pageResultId,
          screenshotRelPath: artifacts.screenshot,
          visualConfig: project.visualConfig,
        });

        // 交互步骤：安全门 → 点击 → 四信号采集；任何失败只降级该环节，不影响页面结果
        let interactionLog: InteractionStepLog[] = [];
        try {
          const interaction = await runInteractionSteps({
            page,
            pageUrl: url,
            routePath: route.path,
            projectRoutePaths: routes.map((item) => item.path),
            interactionConfig: project.interactionConfig,
            interactionEnabled: config.enhancement.interactionEnabled,
            maxStepsPerPage: Math.min(config.enhancement.maxStepsPerPage, INTERACTION_MAX_STEPS_PER_PAGE),
            getRequestCount: collectors.apiRequestCount,
            networkLog: collectors.networkLog,
            // 存量配置引用已删除页面时只在首屏记录一次 route_unmatched，避免每页重复
            includeUnmatchedSteps: index === 0,
          });
          interactionLog = interaction.log;
          if (interaction.log.length > 0) {
            // 点击可能触发新的 XHR/fetch：再结算一次响应体，让 R8/R11 覆盖交互触发的接口异常
            await collectors.settleApiBodies();
          }
        } catch (err) {
          logger.warn({ err, route: route.name }, '交互执行整体失败，已跳过该环节');
        }

        // 规则检测：纯函数，不依赖 AI；单条规则抛错已在执行器内隔离
        const rawIssues = runRules({
          url,
          routeName: route.name,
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
          routeName: route.name,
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
          { inspectionId, route: route.name, loadMs, nodes: domSummary.nodeCount, issues: issues.length },
          '页面采集完成',
        );
      } catch (err) {
        failed += 1;
        const message = (err as Error).message.split('\n')[0].slice(0, 500);
        createPageResult({
          id: randomUUID(),
          inspectionId,
          url,
          routeName: route.name,
          status: 'failed',
          httpStatus: null,
          loadMs: Date.now() - startedAt,
          screenshot: null,
          snapshot: null,
          consoleLog: collectors.consoleLog,
          networkLog: collectors.networkLog,
          domSummary: null,
          error: message,
          seq: index,
        });
        logger.warn({ inspectionId, route: route.name, message }, '页面采集失败（不中断任务）');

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
