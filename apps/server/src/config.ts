import path from 'node:path';
import fs from 'node:fs';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import { AI_PROVIDERS } from '@uiai/shared';

/** 仓库根目录：apps/server/src -> ../../../ */
export const repoRoot = path.resolve(import.meta.dirname, '../../..');

loadDotenv({ path: path.join(repoRoot, '.env') });

/**
 * 布尔环境变量：接受 '1'/'true'/'yes'/'on'，空或未设置时回落到默认值。
 * 注意用 preprocess 而非 string().default()，后者会把 boolean 默认值送进 string 管道。
 */
const boolish = (fallback: boolean) =>
  z.preprocess((v) => {
    if (v === undefined || v === null || v === '') return fallback;
    if (typeof v === 'boolean') return v;
    return ['1', 'true', 'yes', 'on'].includes(String(v).trim().toLowerCase());
  }, z.boolean());

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().min(1).default('127.0.0.1'),
  DATA_DIR: z.string().default('./data'),
  STORAGE_DIR: z.string().default('./storage'),
  CONFIG_SECRET: z.string().min(8).default('dev-insecure-secret-change-me'),
  ALLOWED_HOSTS: z.string().default('127.0.0.1,localhost'),
  AI_ENABLED: boolish(true),
  AI_PROVIDER: z.enum(AI_PROVIDERS).default('mock'),
  AI_BASE_URL: z.string().url().default('https://api.deepseek.com/v1'),
  AI_MODEL: z.string().default('deepseek-chat'),
  AI_API_KEY: z.string().optional().default(''),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(180000).default(30000),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(1),
  AI_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  BROWSER_CHANNEL: z.string().default('msedge'),
  HEADLESS: boolish(true),
  NAV_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  PAGE_SETTLE_MS: z.coerce.number().int().min(0).max(10000).default(800),
  /** req#1：全局交互开关，false 时所有交互步骤跳过并记录 globally_disabled */
  INTERACTION_ENABLED: boolish(true),
  /** req#1：全局视觉比对开关，false 时不比对、不建基线 */
  VISUAL_COMPARE_ENABLED: boolish(true),
  /** req#1：运行期单页交互步骤硬上限，取配置与环境的较小值 */
  INTERACTION_MAX_STEPS_PER_PAGE: z.coerce.number().int().min(1).max(25).default(5),
  /** 浏览器插件通道：关闭后 /api/extension/* 不注册 */
  EXTENSION_ENABLED: boolish(true),
  /** 插件 token；为空时首次启动自动生成并写入 data/extension-token */
  EXTENSION_TOKEN: z.string().optional().default(''),
  /** 插件登录态在队列中的最长等待时间，超时按会话过期处理 */
  EXTENSION_SESSION_TTL_MS: z.coerce.number().int().min(60_000).max(3_600_000).default(600_000),
  /** AI 交互发现：只影响“发现交互”，与巡检/诊断的 AI_ENABLED 独立 */
  DISCOVERY_AI_ENABLED: boolish(true),
  /** 测试环境写操作：允许新增/保存并保留 UITEST_ 数据；删除仍禁止 */
  ALLOW_WRITE_INTERACTIONS: boolish(false),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  // 环境变量非法属于启动级错误，直接退出并给出可读提示
  console.error(`[config] 环境变量校验失败：\n${issues}`);
  process.exit(1);
}

const raw = parsed.data;

/** 白名单主机名（小写、去端口） */
const allowedHosts = raw.ALLOWED_HOSTS.split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

export const config = {
  env: raw.NODE_ENV,
  isDev: raw.NODE_ENV !== 'production',
  port: raw.PORT,
  host: raw.HOST,
  repoRoot,
  dataDir: path.resolve(repoRoot, raw.DATA_DIR),
  storageDir: path.resolve(repoRoot, raw.STORAGE_DIR),
  dbFile: path.join(path.resolve(repoRoot, raw.DATA_DIR), 'inspector.db'),
  secret: raw.CONFIG_SECRET,
  allowedHosts,
  ai: {
    enabled: raw.AI_ENABLED,
    provider: raw.AI_PROVIDER,
    baseUrl: raw.AI_BASE_URL,
    model: raw.AI_MODEL,
    apiKey: raw.AI_API_KEY ?? '',
    timeoutMs: raw.AI_TIMEOUT_MS,
    maxRetries: raw.AI_MAX_RETRIES,
    concurrency: raw.AI_CONCURRENCY,
  },
  browser: {
    channel: raw.BROWSER_CHANNEL,
    headless: raw.HEADLESS,
    navTimeoutMs: raw.NAV_TIMEOUT_MS,
    settleMs: raw.PAGE_SETTLE_MS,
  },
  enhancement: {
    interactionEnabled: raw.INTERACTION_ENABLED,
    visualCompareEnabled: raw.VISUAL_COMPARE_ENABLED,
    maxStepsPerPage: raw.INTERACTION_MAX_STEPS_PER_PAGE,
  },
  extension: {
    enabled: raw.EXTENSION_ENABLED,
    token: raw.EXTENSION_TOKEN.trim(),
    sessionTtlMs: raw.EXTENSION_SESSION_TTL_MS,
  },
  discoveryAi: {
    enabled: raw.DISCOVERY_AI_ENABLED,
    writeEnabled: raw.ALLOW_WRITE_INTERACTIONS,
  },
} as const;

export type AppConfig = typeof config;

/** 启动时确保运行期目录存在 */
export function ensureDirs(): void {
  for (const dir of [config.dataDir, config.storageDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  for (const sub of ['screenshots', 'snapshots', 'reports', 'visual-baselines', 'visual-diffs']) {
    fs.mkdirSync(path.join(config.storageDir, sub), { recursive: true });
  }
}

export function assertStartupSafety(log: { warn: (o: object, m: string) => void }): void {
  if (config.env === 'production' && config.secret.startsWith('dev-insecure')) {
    throw new Error('生产环境必须设置 CONFIG_SECRET 环境变量（不得使用默认开发密钥）');
  }
  if (config.secret.startsWith('dev-insecure')) {
    log.warn({}, 'CONFIG_SECRET 使用默认开发密钥，仅在本地开发使用');
  }
  if (allowedHosts.length === 0) {
    throw new Error('ALLOWED_HOSTS 不能为空：必须显式配置允许巡检的域名');
  }
  if (config.ai.enabled && config.ai.provider !== 'mock' && !config.ai.apiKey) {
    log.warn(
      { provider: config.ai.provider },
      'AI 已启用但未配置 AI_API_KEY，诊断将降级为 failed（不影响巡检）',
    );
  }
}
