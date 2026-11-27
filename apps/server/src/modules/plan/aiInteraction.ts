import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { requestChat } from '../ai/client.js';

export interface AiInteractionCandidate {
  ref: string;
  text: string;
  role: string;
  tag: string;
  isTab: boolean;
  action: 'click' | 'fill';
  isPagination: boolean;
  isStar: boolean;
  isWrite: boolean;
}

export interface AiInteractionStep {
  ref: string;
  action: 'click' | 'fill';
}

export interface AiInteractionChoice {
  name: string;
  reason: string;
  steps: AiInteractionStep[];
}

const WRITE_RULE_ALLOW =
  '允许选择新增/创建/保存类交互用于创建 UITEST_ 测试数据，服务端会填写固定测试值；删除、审批、支付、退出、下载仍禁止。';
const WRITE_RULE_DENY =
  '禁止选择删除、新增、创建、保存、提交、审批、支付、退出、下载、导入等写操作。';

function systemPrompt(allowWrite: boolean): string {
  return `你是资深测试分析师，负责从页面可交互元素中挑选值得纳入巡检的交互。

必须遵守：
1. 只能从用户给出的 candidates 中选择，ref 必须原样返回，不能编造元素或选择器。
2. 每个交互是一组按顺序执行的步骤；输入框用 fill，按钮/Tab/图标用 click。
3. 查询/筛选应组合成“填写输入框 → 点击查询”，不要只返回一个 fill。
4. 优先选择查询、筛选、重置、切换 Tab、打开详情、展开/收起、分页、关注/收藏等交互。
5. 有分页时，必须包含一个分页交互（下一页或第 2 页）；有关注/收藏星标时，包含一个关注/收藏交互。
6. ${allowWrite ? WRITE_RULE_ALLOW : WRITE_RULE_DENY}
7. 不设交互数量上限，按页面真实存在的交互组返回；相同类型的患者行链接只取一个代表。
8. 名称用业务人员能看懂的中文（不超过 20 字），reason 用一句话说明为什么值得巡检。
9. 只输出 JSON，不要 Markdown，不要解释。

输出格式：
{"interactions":[{"name":"按姓名查询患者","reason":"验证筛选和查询链路","steps":[{"ref":"e5","action":"fill"},{"ref":"e12","action":"click"}]}]}`;
}

function redact(text: string): string {
  return text
    .replace(/\b1[3-9]\d{9}\b/g, '[手机号]')
    .replace(/\b\d{15,18}[Xx]?\b/g, '[证件号]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[邮箱]')
    .slice(0, 80);
}

function parseChoices(
  raw: unknown,
  candidates: AiInteractionCandidate[],
): AiInteractionChoice[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const interactions = (raw as { interactions?: unknown }).interactions;
  if (!Array.isArray(interactions)) return null;

  const byRef = new Map(candidates.map((item) => [item.ref, item]));
  const choices: AiInteractionChoice[] = [];
  for (const item of interactions) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.name !== 'string' || !record.name.trim()) continue;
    if (!Array.isArray(record.steps)) continue;

    const steps: AiInteractionStep[] = [];
    for (const rawStep of record.steps.slice(0, 5)) {
      if (!rawStep || typeof rawStep !== 'object') continue;
      const step = rawStep as Record<string, unknown>;
      if (typeof step.ref !== 'string') continue;
      const candidate = byRef.get(step.ref);
      if (!candidate) continue;
      const action = step.action === 'fill' ? 'fill' : 'click';
      if (candidate.action !== action) continue;
      steps.push({ ref: step.ref, action });
    }
    if (steps.length === 0) continue;
    choices.push({
      name: record.name.trim().slice(0, 60),
      reason: typeof record.reason === 'string' ? record.reason.trim().slice(0, 200) : '',
      steps,
    });
  }
  return choices;
}

/** AI 只做交互组选择，不返回 selector；失败返回 null，由确定性扫描兜底 */
export async function planPageInteractions(input: {
  pageUrl: string;
  pageTitle: string;
  candidates: AiInteractionCandidate[];
  allowWrite?: boolean;
}): Promise<AiInteractionChoice[] | null> {
  if (!config.discoveryAi.enabled || !config.ai.apiKey || input.candidates.length === 0) return null;

  const payload = {
    page: { url: input.pageUrl, title: redact(input.pageTitle) },
    candidates: input.candidates.map((item) => ({
      ref: item.ref,
      text: redact(item.text),
      role: item.role,
      tag: item.tag,
      tab: item.isTab,
      action: item.action,
      pagination: item.isPagination,
      star: item.isStar,
      write: item.isWrite,
    })),
  };

  try {
    const result = await requestChat([
      { role: 'system', content: systemPrompt(Boolean(input.allowWrite)) },
      { role: 'user', content: JSON.stringify(payload) },
    ]);
    return parseChoices(JSON.parse(result.text), input.candidates);
  } catch (err) {
    logger.warn({ err }, 'AI 交互分析失败，回退规则扫描');
    return null;
  }
}
