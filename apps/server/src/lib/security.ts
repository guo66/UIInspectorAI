import { isIP } from 'node:net';
import { config } from '../config.js';
import { forbidden } from './errors.js';

const PRIVATE_V4 = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^0\./,
];

function isPrivateIp(host: string): boolean {
  const family = isIP(host);
  if (family === 4) return PRIVATE_V4.some((re) => re.test(host));
  if (family === 6) {
    const h = host.toLowerCase();
    return h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80');
  }
  return false;
}

export function hostOf(url: string): string {
  return new URL(url).hostname.toLowerCase();
}

/** 白名单校验：所有出站导航都必须经过这里 */
export function isHostAllowed(url: string): boolean {
  let host: string;
  try {
    host = hostOf(url);
  } catch {
    return false;
  }
  if (config.allowedHosts.includes(host)) return true;
  // 白名单里显式包含该主机时才放行私网地址（如本地靶站）
  return false;
}

export function assertUrlAllowed(url: string, label = 'URL'): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw forbidden(`${label} 不是合法的绝对地址`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw forbidden(`${label} 协议不受支持（仅允许 http/https）`);
  }
  if (isPrivateIp(parsed.hostname) && !config.allowedHosts.includes(parsed.hostname.toLowerCase())) {
    throw forbidden(`${label} 指向内网地址且不在白名单内：${parsed.hostname}`);
  }
  if (!isHostAllowed(url)) {
    throw forbidden(`${label} 的主机不在白名单内：${parsed.hostname}（请配置 ALLOWED_HOSTS）`);
  }
}

/** 把相对路由解析为绝对 URL */
export function resolveRouteUrl(baseUrl: string, routePath: string): string {
  if (/^https?:\/\//i.test(routePath)) return routePath;
  const base = new URL(baseUrl);
  return new URL(routePath, base).toString();
}
