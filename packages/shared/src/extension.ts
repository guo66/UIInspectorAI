import { z } from 'zod';
import {
  ApiResponseSampleSchema,
  ConsoleEntrySchema,
  DomSummarySchema,
  HttpUrlSchema,
  NetworkEntrySchema,
  OverlapCandidateSchema,
} from './schema.js';
import type { InspectionDto, IssueDto, RouteConfig } from './types.js';
import type { InspectionPlanDto } from './plan.js';

/** 插件单页上报的截图上限（base64 字符数，约 4.5MB PNG） */
export const ADHOC_SCREENSHOT_MAX_CHARS = 6_000_000;
/** 插件单页上报的 DOM 快照上限 */
export const ADHOC_HTML_MAX_CHARS = 2_000_000;

export const AdhocViewportSchema = z.object({
  width: z.number().int().positive().max(10000),
  height: z.number().int().positive().max(10000),
  devicePixelRatio: z.number().positive().max(8).default(1),
});
export type AdhocViewport = z.infer<typeof AdhocViewportSchema>;

const PngDataUrlSchema = z
  .string()
  .max(ADHOC_SCREENSHOT_MAX_CHARS, '截图过大')
  .refine((value) => value.startsWith('data:image/png;base64,'), '截图必须是 PNG dataURL');

/**
 * 插件采集后上报的单页数据。
 * 服务端不按 url 发起任何访问，只把它作为身份与证据字段（避免 SSRF）。
 */
export const AdhocCaptureSchema = z.object({
  url: HttpUrlSchema,
  title: z.string().trim().max(200).default(''),
  capturedAt: z.string().max(40).optional(),
  viewport: AdhocViewportSchema,
  screenshotDataUrl: PngDataUrlSchema,
  domSummary: DomSummarySchema,
  overlaps: z.array(OverlapCandidateSchema).max(50).default([]),
  consoleLog: z.array(ConsoleEntrySchema).max(200).default([]),
  networkLog: z.array(NetworkEntrySchema).max(200).default([]),
  apiResponses: z.array(ApiResponseSampleSchema).max(50).optional(),
  htmlSnapshot: z.string().max(ADHOC_HTML_MAX_CHARS).optional(),
  projectId: z.string().min(1).max(64).optional(),
  routeHint: z.string().trim().max(500).optional(),
});
export type AdhocCapture = z.infer<typeof AdhocCaptureSchema>;

export interface AdhocInspectionResult {
  inspectionId: string;
  pageResultId: string;
  projectId: string;
  projectName: string;
  issues: IssueDto[];
  issueCount: number;
  highCount: number;
  screenshotUrl: string | null;
  visualStatus: 'skipped' | 'compared' | 'baseline_created';
  /** 本次请求自动创建了项目（按 origin 匹配不到时） */
  projectCreated: boolean;
}

/* ---------------------------- 登录态与全量巡检 ---------------------------- */

/** 与 Playwright storageState 对齐的 Cookie；expires 为秒级时间戳 */
export const StorageStateCookieSchema = z.object({
  name: z.string().min(1).max(200),
  value: z.string().max(100_000),
  domain: z.string().min(1).max(255),
  path: z.string().min(1).max(200).default('/'),
  expires: z.number().optional(),
  httpOnly: z.boolean().optional(),
  secure: z.boolean().optional(),
  sameSite: z.enum(['Strict', 'Lax', 'None']).optional(),
});

export const StorageStateOriginSchema = z.object({
  origin: z.string().url().max(2048),
  localStorage: z
    .array(z.object({ name: z.string().min(1).max(500), value: z.string().max(200_000) }))
    .max(500)
    .default([]),
});

/** 插件导出的登录态：只在任务内存中使用，不落库 */
export const StorageStateSchema = z.object({
  cookies: z.array(StorageStateCookieSchema).max(300).default([]),
  origins: z.array(StorageStateOriginSchema).max(20).default([]),
});
export type StorageState = z.infer<typeof StorageStateSchema>;

export const FullInspectionRequestSchema = z.object({
  projectId: z.string().min(1).max(64),
  storageState: StorageStateSchema,
});
export type FullInspectionRequest = z.infer<typeof FullInspectionRequestSchema>;

export interface SiteContext {
  project: {
    id: string;
    name: string;
    baseUrl: string;
    loginUrl: string | null;
    routes: RouteConfig[];
  } | null;
  /** 当前执行方案；无方案时为 null */
  plan: InspectionPlanDto | null;
  lastFullInspection: InspectionDto | null;
}

