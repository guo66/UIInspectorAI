import type { BrowserContext } from 'playwright';
import type { VisualConfig, VisualDiffSummary } from '@uiai/shared';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { readStorageFile } from '../../lib/storage.js';
import {
  createAutoBaselineIfAbsent,
  getBaselineByRoute,
  readPngSize,
} from '../../repositories/baselines.js';
import { compareScreenshots } from './diff.js';

export interface VisualCompareInput {
  /** 巡检上下文：比对复用同一浏览器上下文，但使用独立空白页 */
  context: Pick<BrowserContext, 'newPage'>;
  projectId: string;
  routePath: string;
  routeName: string | null;
  inspectionId: string;
  pageResultId: string;
  /** page_results.screenshot 的 storage 相对路径 */
  screenshotRelPath: string;
  visualConfig: VisualConfig;
}

const skipped = (
  reason: string,
  extra: { width?: number; height?: number; threshold: number; pixelTolerance: number },
): VisualDiffSummary => ({
  status: 'skipped',
  reason,
  width: extra.width ?? 0,
  height: extra.height ?? 0,
  diffPixels: 0,
  ratio: 0,
  clusters: [],
  threshold: extra.threshold,
  pixelTolerance: extra.pixelTolerance,
});

/**
 * 单页视觉比对：按基线生命周期决定“建立基线 / 比对 / 跳过”，只输出测量结果。
 * 任何失败都降级为 skipped，不使页面结果失败、不中断巡检。
 */
export async function runVisualCompare(input: VisualCompareInput): Promise<VisualDiffSummary> {
  const base = { threshold: input.visualConfig.threshold, pixelTolerance: input.visualConfig.pixelTolerance };

  if (!config.enhancement.visualCompareEnabled) return skipped('disabled', base);
  if (!input.visualConfig.enabled) return skipped('disabled', base);

  try {
    const currentPng = readStorageFile(input.screenshotRelPath);
    if (!currentPng) return skipped('decode_error', base);
    const currentSize = readPngSize(currentPng);
    if (!currentSize) return skipped('decode_error', base);

    const sizes = { ...base, width: currentSize.width, height: currentSize.height };

    let baseline = getBaselineByRoute(input.projectId, input.routePath);
    if (!baseline) {
      const created = createAutoBaselineIfAbsent({
        projectId: input.projectId,
        routePath: input.routePath,
        routeName: input.routeName,
        inspectionId: input.inspectionId,
        data: currentPng,
        width: currentSize.width,
        height: currentSize.height,
      });
      if (created) {
        logger.info(
          { pageResultId: input.pageResultId, route: input.routeName, baselineId: created.id },
          '视觉基线已建立',
        );
        return {
          status: 'baseline_created',
          width: currentSize.width,
          height: currentSize.height,
          diffPixels: 0,
          ratio: 0,
          clusters: [],
          threshold: input.visualConfig.threshold,
          pixelTolerance: input.visualConfig.pixelTolerance,
          baselineId: created.id,
        };
      }
      // 并发建立或人工覆盖抢先落库：按已有基线继续比对
      baseline = getBaselineByRoute(input.projectId, input.routePath);
      if (!baseline) return skipped('baseline_unreadable', sizes);
    }

    const baselinePng = readStorageFile(baseline.screenshot);
    if (!baselinePng) {
      logger.warn({ pageResultId: input.pageResultId, baselineId: baseline.id }, '基线截图文件缺失，建议删除后重建');
      return { ...skipped('baseline_unreadable', sizes), baselineId: baseline.id };
    }

    return await compareScreenshots({
      context: input.context,
      inspectionId: input.inspectionId,
      pageResultId: input.pageResultId,
      baselineId: baseline.id,
      baselinePng,
      currentPng,
      threshold: input.visualConfig.threshold,
      pixelTolerance: input.visualConfig.pixelTolerance,
    });
  } catch (err) {
    logger.warn({ err, pageResultId: input.pageResultId }, '视觉基线处理失败，已降级为 skipped');
    return skipped('probe_error', base);
  }
}
