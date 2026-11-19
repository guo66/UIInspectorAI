/**
 * 敏感信息脱敏：任何送往 AI 或写入日志的文本都要经过这里。
 * 目标是最小化误伤（尽量保留结构），同时覆盖常见凭据与个人信息。
 */

const RULES: { pattern: RegExp; replace: string }[] = [
  // 认证头 / token 字段
  { pattern: /(authorization\s*[:=]\s*)(bearer\s+)?[A-Za-z0-9._\-+/=]{12,}/gi, replace: '$1$2***' },
  { pattern: /((?:access|refresh|id)?_?token\s*[:=]\s*["']?)[A-Za-z0-9._\-+/=]{12,}/gi, replace: '$1***' },
  { pattern: /((?:password|passwd|pwd|secret)\s*[:=]\s*["']?)[^"'\s,&}]{3,}/gi, replace: '$1***' },
  // URL 查询参数中的敏感值
  { pattern: /([?&](?:token|access_token|key|secret|password|signature|sig)=)[^&\s#]+/gi, replace: '$1***' },
  // 邮箱
  { pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, replace: '***@***' },
  // 中国大陆手机号
  { pattern: /(?<!\d)1[3-9]\d{9}(?!\d)/g, replace: '1**********' },
  // 身份证号（18 位，末位可为 X）
  { pattern: /(?<!\d)\d{17}[\dXx](?!\d)/g, replace: '******************' },
  // 银行卡号（16~19 位连续数字）
  { pattern: /(?<!\d)\d{16,19}(?!\d)/g, replace: '****' },
  // 长十六进制 / base64 串（疑似密钥、session id）
  { pattern: /\b[A-Fa-f0-9]{32,}\b/g, replace: '***' },
];

export function redactText(input: string): string {
  let output = input;
  for (const rule of RULES) {
    output = output.replace(rule.pattern, rule.replace);
  }
  return output;
}

/** 递归脱敏对象中的字符串值（用于证据 JSON） */
export function redactDeep<T>(value: T): T {
  if (typeof value === 'string') return redactText(value) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => redactDeep(item)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = /password|token|secret|authorization|credential/i.test(key) ? '***' : redactDeep(val);
    }
    return out as unknown as T;
  }
  return value;
}
