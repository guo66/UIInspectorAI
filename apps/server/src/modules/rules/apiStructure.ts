import { ISSUE_TYPE_LABELS, RULE_IDS } from '@uiai/shared';
import type { ApiExpectation, ApiResponseSample, RawIssue } from '@uiai/shared';
import { redactText } from '../../lib/redact.js';
import type { Rule, RuleContext } from './types.js';
import { THRESHOLDS } from './types.js';

/** 单条证据 JSON 上限（设计 §5：单条证据 ≤4KB） */
const MAX_EVIDENCE_BYTES = 4096;
/** 单页最多上报条数（设计 §3-6） */
const MAX_REPORTS_PER_PAGE = 3;
/** 证据里的响应体预览上限（已脱敏） */
const MAX_PREVIEW_CHARS = 512;
/** 证据里的字段差异上限 */
const MAX_MISMATCHES = 10;

/** 判定编号（设计 §3）；evidence.violations 按此顺序输出，便于比对 */
const VIOLATION_ORDER = ['A1', 'A2', 'A3', 'A4'] as const;
type ViolationId = (typeof VIOLATION_ORDER)[number];

const VIOLATION_LABELS: Record<ViolationId, string> = {
  A1: 'JSON 解析失败',
  A2: '响应体为空',
  A3: '返回 HTML（疑似会话失效）',
  A4: '结构不符合期望',
};

interface FieldMismatch {
  path: string;
  expected: string;
  actual: string;
}

/** 单条样本的判定结果（同一 URL 的多个样本会再合并） */
interface SampleFinding {
  sample: ApiResponseSample;
  violations: Set<ViolationId>;
  expectation?: ApiExpectation;
  mismatches: FieldMismatch[];
  /** 命中期望的样本，用于“命中期望优先”排序 */
  expected: boolean;
  order: number;
}

const is2xx = (status: number): boolean => status >= 200 && status < 300;

/** 204/304 无响应体，不进入结构检查（设计 §2 排除项） */
const hasNoBody = (status: number): boolean => status === 204 || status === 304;

const trimmedBody = (sample: ApiResponseSample): string => sample.bodyText.trim();

const looksJson = (sample: ApiResponseSample): boolean => {
  if (/json/i.test(sample.contentType)) return true;
  const body = trimmedBody(sample);
  return body.startsWith('{') || body.startsWith('[');
};

const looksHtml = (sample: ApiResponseSample): boolean => {
  if (/text\/html/i.test(sample.contentType)) return true;
  const body = trimmedBody(sample).toLowerCase();
  return body.startsWith('<!doctype') || body.startsWith('<html');
};

/** 期望匹配：urlContains 为子串匹配（大小写敏感、不做正则），配置了 method 时还需一致 */
function matchExpectation(sample: ApiResponseSample, expectations: ApiExpectation[]): ApiExpectation | undefined {
  return expectations.find(
    (expectation) =>
      sample.url.includes(expectation.urlContains)
      && (!expectation.method || expectation.method === sample.method.toUpperCase()),
  );
}

/**
 * 字段路径解析：a.b.c 以 . 分割；纯数字段视为数组下标；数组允许取 length。
 * 任何一段缺失或类型不可下钻均返回 found=false（由调用方判为缺失）。
 */
function resolvePath(value: unknown, path: string): { found: boolean; value: unknown } {
  let current: unknown = value;
  for (const segment of path.split('.')) {
    if (current === null || current === undefined) return { found: false, value: undefined };
    if (Array.isArray(current)) {
      if (segment === 'length') {
        current = current.length;
        continue;
      }
      if (!/^\d+$/.test(segment)) return { found: false, value: undefined };
      const index = Number(segment);
      if (index >= current.length) return { found: false, value: undefined };
      current = current[index];
      continue;
    }
    if (typeof current !== 'object') return { found: false, value: undefined };
    if (!Object.prototype.hasOwnProperty.call(current, segment)) return { found: false, value: undefined };
    current = (current as Record<string, unknown>)[segment];
  }
  return { found: true, value: current };
}

/** 实际类型名，用于 evidence.actual 与描述 */
function typeNameOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/** 校验单条期望的必需字段；JSON 解析失败时无法断言字段，返回 null */
function checkExpectation(sample: ApiResponseSample, expectation: ApiExpectation): FieldMismatch[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(sample.bodyText);
  } catch {
    return null;
  }
  const mismatches: FieldMismatch[] = [];
  for (const field of expectation.requiredFields) {
    const resolved = resolvePath(parsed, field.path);
    if (!resolved.found) {
      mismatches.push({ path: field.path, expected: field.type, actual: 'missing' });
      continue;
    }
    const actual = typeNameOf(resolved.value);
    if (actual !== field.type) mismatches.push({ path: field.path, expected: field.type, actual });
  }
  return mismatches;
}

/**
 * 判定一条样本。
 * 只判定 2xx：非 2xx 由 R8 负责（设计 §4），避免同一接口被两条规则双计。
 */
function evaluateSample(sample: ApiResponseSample, expectations: ApiExpectation[], order: number): SampleFinding | null {
  if (sample.unreadable) return null;
  if (!is2xx(sample.status)) return null;
  if (hasNoBody(sample.status)) return null;

  const expectation = matchExpectation(sample, expectations);
  const violations = new Set<ViolationId>();
  const mismatches: FieldMismatch[] = [];

  // A1 非法 JSON：只对声明或看起来是 JSON 的响应生效；空体归 A2，HTML 归 A3，截断体不解析
  if (!sample.truncated && sample.bodyBytes > 0 && !looksHtml(sample) && looksJson(sample)) {
    try {
      JSON.parse(sample.bodyText);
    } catch {
      violations.add('A1');
    }
  }

  // A2 2xx 空体：配置了期望的接口优先按期望判定
  if (sample.bodyBytes === 0 && (expectation || /json/i.test(sample.contentType))) {
    violations.add('A2');
  }

  // A3 2xx 返回 HTML：典型为会话失效跳登录页或网关错误页
  if (looksHtml(sample)) violations.add('A3');

  // A4 期望字段/类型不符：截断体不判定；空体按“全部必需字段缺失”处理（与 A2 合并上报）
  if (expectation && !sample.truncated) {
    const found = checkExpectation(sample, expectation);
    const mismatchesOfExpectation = found
      ?? (sample.bodyBytes === 0
        ? expectation.requiredFields.map((field) => ({ path: field.path, expected: field.type, actual: 'missing' }))
        : []);
    if (mismatchesOfExpectation.length > 0) {
      violations.add('A4');
      mismatches.push(...mismatchesOfExpectation);
    }
  }

  if (violations.size === 0) return null;
  return { sample, violations, expectation, mismatches, expected: Boolean(expectation && violations.has('A4')), order };
}

/** 同 URL + 同 method 的样本合并为一条缺陷（设计 §3-5：多违规合并、同编号只报一条） */
function mergeFindings(findings: SampleFinding[]): SampleFinding[] {
  const merged = new Map<string, SampleFinding>();
  for (const finding of findings) {
    const key = `${finding.sample.method.toUpperCase()} ${finding.sample.url}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...finding, violations: new Set(finding.violations), mismatches: [...finding.mismatches] });
      continue;
    }
    for (const id of finding.violations) existing.violations.add(id);
    for (const mismatch of finding.mismatches) {
      if (!existing.mismatches.some((m) => m.path === mismatch.path)) existing.mismatches.push(mismatch);
    }
    if (finding.expected) existing.expected = true;
    if (finding.expectation && !existing.expectation) existing.expectation = finding.expectation;
  }
  return [...merged.values()];
}

/** 严重度：A4 用期望配置的 severity，其余为 high；合并后取更高者 */
function severityOf(finding: SampleFinding): 'high' | 'medium' {
  let severity: 'high' | 'medium' = 'high';
  for (const id of finding.violations) {
    if (id !== 'A4') return 'high';
    severity = finding.expectation?.severity === 'medium' ? 'medium' : 'high';
  }
  return severity;
}

function urlLabel(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

/** 证据里的响应体预览：先截断再脱敏（脱敏正则在大字符串上开销明显） */
function previewForEvidence(bodyText: string): string {
  const compact = bodyText.replace(/\s+/g, ' ').trim().slice(0, MAX_PREVIEW_CHARS * 4);
  return redactText(compact).slice(0, MAX_PREVIEW_CHARS);
}

/** 证据裁剪：先压预览，再压字段差异，保证 JSON 体积不超过上限 */
function fitEvidence(evidence: Record<string, unknown>): Record<string, unknown> {
  const out = { ...evidence };
  const size = (value: Record<string, unknown>) => Buffer.byteLength(JSON.stringify(value), 'utf8');
  if (size(out) <= MAX_EVIDENCE_BYTES) return out;

  out.bodyPreview = '';
  if (size(out) <= MAX_EVIDENCE_BYTES) return out;

  const mismatches = Array.isArray(out.mismatches) ? out.mismatches : [];
  for (let keep = mismatches.length - 1; keep >= 0; keep -= 1) {
    out.mismatches = mismatches.slice(0, keep);
    if (size(out) <= MAX_EVIDENCE_BYTES) return out;
  }
  delete out.mismatches;
  delete out.bodyPreview;
  return out;
}

/**
 * R11 接口响应结构异常。
 * 采集层只负责读体与元数据，本规则是纯函数：A1 非法 JSON、A2 2xx 空体、
 * A3 2xx 返回 HTML、A4 期望字段/类型不符；命中白屏阈值时追加不可用定位。
 */
export const apiStructureRule: Rule = {
  id: RULE_IDS.apiStructure,
  name: ISSUE_TYPE_LABELS['api-structure'],
  detect(ctx: RuleContext) {
    const samples = ctx.apiResponses ?? [];
    const expectations = ctx.apiExpectations ?? [];
    if (samples.length === 0) return [];

    const findings: SampleFinding[] = [];
    samples.forEach((sample, index) => {
      const finding = evaluateSample(sample, expectations, index);
      if (finding) findings.push(finding);
    });
    if (findings.length === 0) return [];

    const merged = mergeFindings(findings);
    // 排序：命中期望优先，其余按出现顺序；单页最多 3 条
    const selected = merged
      .sort((a, b) => Number(b.expected) - Number(a.expected) || a.order - b.order)
      .slice(0, MAX_REPORTS_PER_PAGE);

    const dom = ctx.domSummary;
    const blankLinked =
      dom.bodyTextLen < THRESHOLDS.blankBodyTextLen && dom.visibleBlockCount <= THRESHOLDS.blankVisibleBlocks;

    return selected.map((finding) => {
      const { sample } = finding;
      const violations = VIOLATION_ORDER.filter((id) => finding.violations.has(id));
      const label = urlLabel(sample.url);
      const mismatchText = finding.mismatches
        .slice(0, 3)
        .map((m) => `${m.path} 期望 ${m.expected}，实际 ${m.actual}`)
        .join('；');
      const reasonText = violations
        .map((id) => (id === 'A4' ? `A4 ${VIOLATION_LABELS.A4}「${finding.expectation?.name ?? sample.url}」` : `${id} ${VIOLATION_LABELS[id]}`))
        .join('、');
      const description = [
        `接口 ${sample.method} ${label} 返回 ${sample.status}${sample.contentType ? ` ${sample.contentType}` : ''}，命中 ${reasonText}`,
        mismatchText ? `字段差异：${mismatchText}` : '',
        blankLinked ? '页面主体为空，该接口结构异常可能导致页面不可用' : '',
      ]
        .filter(Boolean)
        .join('；');

      const evidence = fitEvidence({
        kind: 'api-structure',
        url: sample.url,
        method: sample.method,
        status: sample.status,
        contentType: sample.contentType,
        bodyBytes: sample.bodyBytes,
        bodyPreview: previewForEvidence(sample.bodyText),
        violations,
        expectation: finding.expectation?.name ?? null,
        mismatches: finding.mismatches.slice(0, MAX_MISMATCHES),
        blankLinked,
        bodyTruncated: sample.truncated,
      });

      return {
        ruleId: RULE_IDS.apiStructure,
        type: 'api-structure',
        severity: severityOf(finding),
        title: `接口响应结构异常：${label}`.slice(0, 120),
        description: description.slice(0, 1000),
        evidence,
      } satisfies RawIssue;
    });
  },
};
