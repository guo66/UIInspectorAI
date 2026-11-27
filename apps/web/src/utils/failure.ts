/** 页面失败类型：按采集错误文案归类，供巡检结果页展示 */
export interface FailureKind {
  type: 'login' | 'timeout' | 'network' | 'blocked' | 'browser' | 'unknown';
  label: string;
}

interface FailureRule extends FailureKind {
  pattern: RegExp;
}

// 顺序即优先级：登录失败文案里常同时包含 Timeout，先按登录问题归类
const FAILURE_RULES: FailureRule[] = [
  { type: 'login', label: '登录失效/失败', pattern: /(SESSION_(EXPIRED|INVALID)|自动登录失败|登录过程|未登录)/ },
  { type: 'timeout', label: '加载超时', pattern: /(Timeout \d+ms exceeded|timed out|timeout)/i },
  { type: 'network', label: '网络错误', pattern: /(net::ERR_|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|SSL|CERT_)/ },
  { type: 'blocked', label: '地址被拒绝', pattern: /(不在白名单|白名单内|协议不受支持|ALLOWED_HOSTS)/ },
  { type: 'browser', label: '页面崩溃/关闭', pattern: /(Target (page|closed)|browser has been closed|Page crashed|Protocol error|Browser closed)/i },
];

/** 归类失败原因；空文案归为「其他错误」 */
export function classifyFailure(error?: string | null): FailureKind {
  const text = (error ?? '').trim();
  const rule = FAILURE_RULES.find((item) => item.pattern.test(text));
  return rule ? { type: rule.type, label: rule.label } : { type: 'unknown', label: '其他错误' };
}
