import type { BrowserContext } from 'playwright';
import type { VisualDiffSummary } from '@uiai/shared';
import { toRelativeStoragePath, writeStorageFile } from '../../lib/storage.js';
import { logger } from '../../lib/logger.js';
import { readPngSize } from '../../repositories/baselines.js';

/** 差异网格边长（px）：差异像素投影到该尺寸的网格后做连通分量聚类 */
const CELL_SIZE = 8;
/** 最多返回的聚类数量 */
const MAX_CLUSTERS = 5;
/** 最多落盘的裁剪图数量 */
const MAX_CROPS = 3;
/** 裁剪图四周留白（px） */
const CROP_PADDING = 8;
/** 单页比对超时：超时放弃比对，巡检继续 */
const COMPARE_TIMEOUT_MS = 5000;

type BBox = { x: number; y: number; width: number; height: number };
type Cluster = VisualDiffSummary['clusters'][number];

interface RemoteCluster {
  bbox: BBox;
  pixels: number;
  cropIndex?: number;
}

interface RemoteCrop {
  index: number;
  dataUrl: string;
}

interface RemoteResult {
  ok: boolean;
  reason?: string;
  diffPixels?: number;
  clusters?: RemoteCluster[];
  crops?: RemoteCrop[];
}

/**
 * 空白页内执行的比对脚本。
 * 必须用字符串 IIFE 传递：tsx/esbuild 的 keepNames 会向被序列化的函数体注入 `__name()`
 * 调用，浏览器端不存在该辅助函数（见 collector.ts 同类说明）；同时字符串形式不传实参，
 * 输入通过 `window.__uiaiVisualPayload` 注入。
 */
const COMPARE_SCRIPT = `(async () => {
  var payload = window.__uiaiVisualPayload;
  if (!payload) return { ok: false, reason: 'probe_error' };
  var loadImage = function (src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('decode_error')); };
      img.src = src;
    });
  };

  try {
    var images = await Promise.all([
      loadImage(payload.baselineDataUrl),
      loadImage(payload.currentDataUrl)
    ]);
    var baselineImg = images[0];
    var currentImg = images[1];
    var width = payload.width;
    var height = payload.height;

    if (baselineImg.naturalWidth !== width || baselineImg.naturalHeight !== height ||
        currentImg.naturalWidth !== width || currentImg.naturalHeight !== height) {
      return { ok: false, reason: 'decode_error' };
    }

    var canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { ok: false, reason: 'probe_error' };

    var grab = function (img) {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height).data;
    };

    var a = grab(baselineImg);
    var b = grab(currentImg);
    var tolerance = payload.pixelTolerance;
    var total = width * height;
    var mask = new Uint8Array(total);
    var diffPixels = 0;

    // 逐像素：单通道最大差值超过容差即记为差异像素；截图为不透明，忽略 alpha
    for (var i = 0; i < total; i += 1) {
      var p = i * 4;
      var dr = a[p] - b[p];
      var dg = a[p + 1] - b[p + 1];
      var db = a[p + 2] - b[p + 2];
      if (dr < 0) dr = -dr;
      if (dg < 0) dg = -dg;
      if (db < 0) db = -db;
      if (dr > tolerance || dg > tolerance || db > tolerance) {
        mask[i] = 1;
        diffPixels += 1;
      }
    }
    if (diffPixels === 0) return { ok: true, diffPixels: 0, clusters: [], crops: [] };

    var cell = payload.cellSize;
    var gridW = Math.ceil(width / cell);
    var gridH = Math.ceil(height / cell);
    var grid = new Uint8Array(gridW * gridH);
    for (var gy = 0; gy < gridH; gy += 1) {
      var yStart = gy * cell;
      var yEnd = Math.min(yStart + cell, height);
      for (var y = yStart; y < yEnd; y += 1) {
        var rowBase = y * width;
        var rowGrid = gy * gridW;
        for (var x = 0; x < width; x += 1) {
          if (mask[rowBase + x]) grid[rowGrid + ((x / cell) | 0)] = 1;
        }
      }
    }

    // 4 邻域连通分量：每个分量统计实际差异像素数与包围盒
    var visited = new Uint8Array(gridW * gridH);
    var queue = new Int32Array(gridW * gridH);
    var clusters = [];
    for (var start = 0; start < grid.length; start += 1) {
      if (!grid[start] || visited[start]) continue;
      var head = 0;
      var tail = 0;
      var pixels = 0;
      var minX = width;
      var minY = height;
      var maxX = -1;
      var maxY = -1;
      queue[tail] = start;
      tail += 1;
      visited[start] = 1;

      while (head < tail) {
        var idx = queue[head];
        head += 1;
        var cx = idx % gridW;
        var cy = (idx - cx) / gridW;
        var x0 = cx * cell;
        var y0 = cy * cell;
        var x1 = Math.min(x0 + cell, width);
        var y1 = Math.min(y0 + cell, height);
        for (var py = y0; py < y1; py += 1) {
          var base = py * width;
          for (var px = x0; px < x1; px += 1) {
            if (!mask[base + px]) continue;
            pixels += 1;
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
        }
        if (cx > 0) { var n1 = idx - 1; if (grid[n1] && !visited[n1]) { visited[n1] = 1; queue[tail] = n1; tail += 1; } }
        if (cx < gridW - 1) { var n2 = idx + 1; if (grid[n2] && !visited[n2]) { visited[n2] = 1; queue[tail] = n2; tail += 1; } }
        if (cy > 0) { var n3 = idx - gridW; if (grid[n3] && !visited[n3]) { visited[n3] = 1; queue[tail] = n3; tail += 1; } }
        if (cy < gridH - 1) { var n4 = idx + gridW; if (grid[n4] && !visited[n4]) { visited[n4] = 1; queue[tail] = n4; tail += 1; } }
      }

      if (pixels === 0) continue;
      clusters.push({
        bbox: { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 },
        pixels: pixels
      });
    }

    clusters.sort(function (p, q) { return q.pixels - p.pixels; });
    var top = clusters.slice(0, payload.maxClusters);

    var cropCanvas = document.createElement('canvas');
    var cropCtx = cropCanvas.getContext('2d');
    var crops = [];
    var cropCount = Math.min(payload.maxCrops, top.length);
    for (var c = 0; c < cropCount; c += 1) {
      var bb = top[c].bbox;
      var pad = payload.cropPadding;
      var sx = Math.max(0, bb.x - pad);
      var sy = Math.max(0, bb.y - pad);
      var sw = Math.min(width, bb.x + bb.width + pad) - sx;
      var sh = Math.min(height, bb.y + bb.height + pad) - sy;
      cropCanvas.width = sw;
      cropCanvas.height = sh;
      cropCtx.clearRect(0, 0, sw, sh);
      // 裁剪本次截图：报告读者看到的是当前实际渲染结果
      cropCtx.drawImage(currentImg, sx, sy, sw, sh, 0, 0, sw, sh);
      crops.push({ index: c, dataUrl: cropCanvas.toDataURL('image/png') });
      top[c].cropIndex = c;
    }

    return { ok: true, diffPixels: diffPixels, clusters: top, crops: crops };
  } catch (err) {
    return { ok: false, reason: err && err.message === 'decode_error' ? 'decode_error' : 'probe_error' };
  }
})()`;

export interface CompareInput {
  /** 巡检上下文：比对在独立空白页内完成，避免污染被巡检页面与 CSP */
  context: Pick<BrowserContext, 'newPage'>;
  inspectionId: string;
  pageResultId: string;
  baselineId: string;
  baselinePng: Buffer;
  currentPng: Buffer;
  threshold: number;
  pixelTolerance: number;
}

const emptyResult = (
  status: VisualDiffSummary['status'],
  base: { width: number; height: number; threshold: number; pixelTolerance: number },
  reason?: string,
): VisualDiffSummary => ({
  status,
  ...(reason ? { reason } : {}),
  width: base.width,
  height: base.height,
  diffPixels: 0,
  ratio: 0,
  clusters: [],
  threshold: base.threshold,
  pixelTolerance: base.pixelTolerance,
});

/**
 * 比对基线与本次截图，输出差异像素数、差异占比、聚类与裁剪图。
 * 只做测量，不做阈值判定；任何异常都降级为 skipped 并给出原因，不抛给调用方。
 */
export async function compareScreenshots(input: CompareInput): Promise<VisualDiffSummary> {
  const currentSize = readPngSize(input.currentPng);
  const sizes = {
    width: currentSize?.width ?? 0,
    height: currentSize?.height ?? 0,
    threshold: input.threshold,
    pixelTolerance: input.pixelTolerance,
  };

  if (!currentSize) {
    logger.warn({ pageResultId: input.pageResultId }, '视觉比对跳过：本次截图无法解析尺寸');
    return { ...emptyResult('skipped', sizes, 'decode_error'), baselineId: input.baselineId };
  }

  const baselineSize = readPngSize(input.baselinePng);
  if (!baselineSize) {
    return { ...emptyResult('skipped', sizes, 'decode_error'), baselineId: input.baselineId };
  }
  if (baselineSize.width !== currentSize.width || baselineSize.height !== currentSize.height) {
    // 尺寸不同不做缩放比对：缩放会引入整图伪差异
    return {
      ...emptyResult('skipped', sizes, 'dimension_mismatch'),
      baselineId: input.baselineId,
      width: currentSize.width,
      height: currentSize.height,
    };
  }

  const payload = {
    baselineDataUrl: `data:image/png;base64,${input.baselinePng.toString('base64')}`,
    currentDataUrl: `data:image/png;base64,${input.currentPng.toString('base64')}`,
    width: currentSize.width,
    height: currentSize.height,
    pixelTolerance: input.pixelTolerance,
    cellSize: CELL_SIZE,
    maxClusters: MAX_CLUSTERS,
    maxCrops: MAX_CROPS,
    cropPadding: CROP_PADDING,
  };

  let page: Awaited<ReturnType<BrowserContext['newPage']>> | null = null;
  let timer: NodeJS.Timeout | undefined;
  try {
    page = await input.context.newPage();
    page.setDefaultTimeout(COMPARE_TIMEOUT_MS);

    // 输入通过 window 注入：字符串脚本形式不支持传实参（见 COMPARE_SCRIPT 说明）
    await page.evaluate(`window.__uiaiVisualPayload = ${JSON.stringify(payload)};`);

    const evaluatePromise = page.evaluate(COMPARE_SCRIPT) as unknown as Promise<RemoteResult>;
    // 超时后页面被关闭会让该 Promise 拒绝，先挂空 catch 避免未处理拒绝
    evaluatePromise.catch(() => undefined);
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), COMPARE_TIMEOUT_MS);
    });

    const remote = await Promise.race([evaluatePromise, timeoutPromise]);

    if (!remote.ok) {
      return {
        ...emptyResult('skipped', sizes, remote.reason ?? 'probe_error'),
        baselineId: input.baselineId,
      };
    }

    const diffPixels = remote.diffPixels ?? 0;
    const total = currentSize.width * currentSize.height;
    const crops = remote.crops ?? [];

    // 裁剪图落盘：storage/visual-diffs/{inspectionId}/{pageResultId}-c{index}.png
    const cropPaths: string[] = [];
    for (const crop of crops) {
      const relPath = toRelativeStoragePath(
        'visual-diffs',
        input.inspectionId,
        `${input.pageResultId}-c${crop.index}.png`,
      );
      const base64 = crop.dataUrl.replace(/^data:image\/png;base64,/, '');
      const png = Buffer.from(base64, 'base64');
      if (png.length === 0) continue;
      writeStorageFile(relPath, png);
      cropPaths[crop.index] = relPath;
    }

    return {
      status: 'compared',
      width: currentSize.width,
      height: currentSize.height,
      diffPixels,
      ratio: total > 0 ? diffPixels / total : 0,
      clusters: (remote.clusters ?? []) as Cluster[],
      threshold: input.threshold,
      pixelTolerance: input.pixelTolerance,
      baselineId: input.baselineId,
      ...(cropPaths.filter(Boolean).length > 0 ? { cropPaths: cropPaths.filter(Boolean) } : {}),
    };
  } catch (err) {
    const reason = (err as Error).message === 'timeout' ? 'timeout' : 'probe_error';
    logger.warn(
      { err, pageResultId: input.pageResultId, reason },
      '视觉比对失败，已降级为 skipped（不影响页面结果）',
    );
    return { ...emptyResult('skipped', sizes, reason), baselineId: input.baselineId };
  } finally {
    if (timer) clearTimeout(timer);
    await page?.close().catch(() => undefined);
  }
}
