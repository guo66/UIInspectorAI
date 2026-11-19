import type { ConsoleEntry, DomSummary, NetworkEntry } from '@uiai/shared';
import { redactText } from './redact.js';

/** 上下文预算：避免把整页 DOM 与全部日志塞给模型 */
export const SUMMARY_LIMITS = {
  domChars: 4000,
  consoleEntries: 20,
  networkEntries: 20,
  consoleEntryChars: 300,
  urlChars: 300,
} as const;

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…（已截断，原长 ${text.length}）`;
}

/** DOM 摘要：只保留结构化指标与越界/破图结论，不发送整页 HTML */
export function summarizeDom(dom: DomSummary | null): string {
  if (!dom) return '（无 DOM 摘要）';
  const lines = [
    `标题: ${dom.title}`,
    `节点数: ${dom.nodeCount} | 可见块级元素: ${dom.visibleBlockCount} | 正文字符数: ${dom.bodyTextLen}`,
    `视口/文档: clientWidth=${dom.clientWidth} scrollWidth=${dom.scrollWidth} clientHeight=${dom.clientHeight} scrollHeight=${dom.scrollHeight}`,
    `主内容区: ${dom.mainArea ? `${dom.mainArea.selector ?? 'auto'} ${dom.mainArea.width}x${dom.mainArea.height}` : '未识别'}`,
    `破图: ${dom.brokenImages.length ? dom.brokenImages.join(', ') : '无'}`,
    `超出视口的元素: ${
      dom.overflowElements.length
        ? dom.overflowElements.map((el) => `${el.selector ?? el.tag}(右边界 ${el.right})`).join('; ')
        : '无'
    }`,
    `正文片段: ${dom.bodyTextSample || '（空）'}`,
  ];
  return truncate(redactText(lines.join('\n')), SUMMARY_LIMITS.domChars);
}

export function summarizeConsole(entries: ConsoleEntry[]): string {
  if (entries.length === 0) return '（无 Console 错误）';
  const lines = entries
    .slice(0, SUMMARY_LIMITS.consoleEntries)
    .map((e, i) => `${i + 1}. [${e.type}] ${truncate(e.text, SUMMARY_LIMITS.consoleEntryChars)}`);
  const header = entries.length > SUMMARY_LIMITS.consoleEntries
    ? `共 ${entries.length} 条，仅展示前 ${SUMMARY_LIMITS.consoleEntries} 条：`
    : `共 ${entries.length} 条：`;
  return redactText([header, ...lines].join('\n'));
}

export function summarizeNetwork(entries: NetworkEntry[]): string {
  if (entries.length === 0) return '（无网络异常）';
  const lines = entries.slice(0, SUMMARY_LIMITS.networkEntries).map((n, i) => {
    const status = n.status ? `HTTP ${n.status}` : `失败 ${n.failure ?? ''}`;
    const method = n.method ?? 'GET';
    return `${i + 1}. ${method} ${truncate(n.url, SUMMARY_LIMITS.urlChars)} → ${status}`;
  });
  const header = entries.length > SUMMARY_LIMITS.networkEntries
    ? `共 ${entries.length} 条，仅展示前 ${SUMMARY_LIMITS.networkEntries} 条：`
    : `共 ${entries.length} 条：`;
  return redactText([header, ...lines].join('\n'));
}

/** 证据对象转可读文本并脱敏 */
export function summarizeEvidence(evidence: Record<string, unknown>): string {
  try {
    return truncate(redactText(JSON.stringify(evidence, null, 2)), SUMMARY_LIMITS.domChars);
  } catch {
    return '（证据无法序列化）';
  }
}
