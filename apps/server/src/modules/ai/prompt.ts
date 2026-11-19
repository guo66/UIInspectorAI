import type { ConsoleEntry, DomSummary, NetworkEntry, RawIssue } from '@uiai/shared';
import { summarizeConsole, summarizeDom, summarizeEvidence, summarizeNetwork } from '../../lib/summary.js';
import type { ChatMessage } from './client.js';

export interface DiagnoseContext {
  url: string;
  routeName: string | null;
  domSummary: DomSummary | null;
  consoleLog: ConsoleEntry[];
  networkLog: NetworkEntry[];
}

export interface DiagnoseInput {
  issue: RawIssue;
  context: DiagnoseContext;
}

/** 系统提示：约束输出格式与"只依据证据、不臆造、不改代码" */
export const SYSTEM_PROMPT = `你是资深前端质量工程师，负责分析自动化页面巡检采集到的异常证据。

必须遵守：
1. 只能依据用户提供的证据推理，不得臆造证据中不存在的元素、接口或代码。
2. 证据不足以支撑结论时，把 confidence 设为 0.3 以下，并在 description 中说明"证据不足，待人工确认"。
3. 只给诊断与修复建议，不要输出任何改写后的业务代码，也不要建议修改被巡检系统源码以外的方案。
4. 严重程度只能是 high / medium / low。
5. category 用简短英文标识，例如 layout / overflow / runtime / network / asset / render。
6. 只输出一个 JSON 对象，不要包裹 Markdown 代码块，不要输出任何解释性文字。

输出 JSON 字段（全部必填）：
{
  "isIssue": boolean,        // 结合证据判断是否确实为缺陷
  "severity": "high" | "medium" | "low",
  "category": string,
  "title": string,           // 不超过 40 字，概括问题
  "description": string,     // 客观描述现象与证据
  "rootCause": string,       // 最可能的根因
  "suggestion": string,      // 可执行的修复建议（方向 + 具体手段）
  "confidence": number       // 0~1
}`;

/** 用户提示：异常结论 + 页面结构化上下文（已摘要、已脱敏） */
export function buildUserPrompt(input: DiagnoseInput): string {
  const { issue, context } = input;
  const parts = [
    `## 页面`,
    `URL: ${context.url}`,
    `页面名称: ${context.routeName ?? '未命名'}`,
    '',
    `## 规则检测结论`,
    `规则: ${issue.ruleId}（${issue.type}）`,
    `规则判定严重度: ${issue.severity}`,
    `标题: ${issue.title}`,
    `描述: ${issue.description}`,
    `元素选择器: ${issue.selector ?? '无'}`,
    `元素文本: ${issue.elementText ?? '无'}`,
    '',
    `## 原始证据`,
    summarizeEvidence(issue.evidence ?? {}),
    '',
    `## DOM 摘要`,
    summarizeDom(context.domSummary),
    '',
    `## Console 错误`,
    summarizeConsole(context.consoleLog),
    '',
    `## 网络异常`,
    summarizeNetwork(context.networkLog),
  ];
  return parts.join('\n');
}

export function buildMessages(input: DiagnoseInput): ChatMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(input) },
  ];
}

/** Schema 校验失败后的修复提示 */
export function buildRepairMessages(input: DiagnoseInput, previous: string, error: string): ChatMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(input) },
    { role: 'assistant', content: previous.slice(0, 2000) },
    {
      role: 'user',
      content: `上面的输出未通过 Schema 校验：${error}。请严格按要求的 JSON 字段重新输出，只输出 JSON，不要任何解释。`,
    },
  ];
}
