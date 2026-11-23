/** 时间显示统一按浏览器本地时区格式化，避免列表中出现 UTC 造成的日期错位 */
const pad = (value: number) => String(value).padStart(2, '0');

/** 列表与卡片使用的短时间：MM-DD HH:mm */
export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 完整时间：YYYY-MM-DD HH:mm（详情、抽屉摘要使用） */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
