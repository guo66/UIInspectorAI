/**
 * 概览页 KPI 派生计算（纯函数）
 * 数据来源：GET /api/inspections 列表中的 startedAt、issueCount、highCount。
 * 约定：按浏览器本地时区日期分组；前 7 天没有数据时不返回对比值，避免展示编造的百分比。
 */

/** 派生所需的巡检最小字段集合 */
export interface KpiInspection {
  startedAt?: string | null;
  issueCount?: number | null;
  highCount?: number | null;
}

export interface KpiDayBucket {
  /** 本地日期键，格式 YYYY-MM-DD */
  date: string;
  /** 当日巡检次数 */
  count: number;
  issueCount: number;
  highCount: number;
}

export interface KpiTotals {
  count: number;
  issueCount: number;
  highCount: number;
}

export interface SevenDaySummary {
  /** 近 7 天，按日期升序，最后一项为今天 */
  days: KpiDayBucket[];
  current: KpiTotals;
  /** 前 7 天（今天减 13 天到今天减 7 天） */
  previous: KpiTotals;
}

const DAY_COUNT = 7;

function startOfLocalDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function toDateKey(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** ISO 时间串转本地日期键；非法值返回 null */
export function toLocalDateKey(input: string | null | undefined): string | null {
  if (!input) return null;
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) return null;
  return toDateKey(parsed);
}

function dayOffset(base: Date, offset: number): Date {
  const next = new Date(base);
  next.setDate(base.getDate() + offset);
  return next;
}

function emptyTotals(): KpiTotals {
  return { count: 0, issueCount: 0, highCount: 0 };
}

/** 近 7 天与前 7 天的巡检次数、异常数、高危数汇总 */
export function buildSevenDaySummary(inspections: KpiInspection[], now: Date = new Date()): SevenDaySummary {
  const today = startOfLocalDay(now);
  const days: KpiDayBucket[] = [];
  const bucketIndex = new Map<string, number>();

  for (let offset = -(DAY_COUNT - 1); offset <= 0; offset += 1) {
    const date = toDateKey(dayOffset(today, offset));
    bucketIndex.set(date, days.length);
    days.push({ date, count: 0, issueCount: 0, highCount: 0 });
  }

  const previousStart = toDateKey(dayOffset(today, -2 * DAY_COUNT + 1));
  const previousEnd = toDateKey(dayOffset(today, -DAY_COUNT));
  const current = emptyTotals();
  const previous = emptyTotals();

  for (const inspection of inspections) {
    const key = toLocalDateKey(inspection.startedAt);
    if (!key) continue;
    const issues = Math.max(0, inspection.issueCount ?? 0);
    const highs = Math.max(0, inspection.highCount ?? 0);

    const index = bucketIndex.get(key);
    if (index !== undefined) {
      const bucket = days[index];
      bucket.count += 1;
      bucket.issueCount += issues;
      bucket.highCount += highs;
      current.count += 1;
      current.issueCount += issues;
      current.highCount += highs;
      continue;
    }

    if (key >= previousStart && key <= previousEnd) {
      previous.count += 1;
      previous.issueCount += issues;
      previous.highCount += highs;
    }
  }

  return { days, current, previous };
}

/** 环比：前值为 0 或非法时返回 null，由调用方决定不显示 */
export function compareWithPrevious(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** 占比（取整）：分母为 0 或非法时返回 null，调用方显示占位符 */
export function shareOfTotal(part: number, total: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(total)) return null;
  if (total <= 0) return null;
  return Math.round((part / total) * 100);
}
