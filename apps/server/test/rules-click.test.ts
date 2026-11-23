import { describe, expect, it } from 'vitest';
import type { DomSummary, InteractionStepLog } from '@uiai/shared';
import { RULE_IDS } from '@uiai/shared';
import { clickNoResponseRule } from '../src/modules/rules/clickNoResponse.js';
import { runRules } from '../src/modules/rules/index.js';
import type { RuleContext } from '../src/modules/rules/types.js';

function baseDom(): DomSummary {
  return {
    title: '交互响应检测',
    htmlLen: 6000,
    nodeCount: 80,
    visibleBlockCount: 10,
    bodyTextLen: 400,
    bodyTextSample: '交互响应检测',
    scrollWidth: 1440,
    clientWidth: 1440,
    scrollHeight: 1200,
    clientHeight: 900,
    brokenImages: [],
    overflowElements: [],
    mainArea: { selector: 'main', width: 1200, height: 700 },
  };
}

function ctx(interactions: InteractionStepLog[]): RuleContext {
  return {
    url: 'http://mock/no-response',
    routeName: '交互响应检测',
    viewport: { width: 1440, height: 900 },
    loadMs: 300,
    domSummary: baseDom(),
    consoleLog: [],
    networkLog: [],
    overlaps: [],
    interactions,
  };
}

const silentSignals = { domChanged: false, networkSent: false, routeChanged: false, visibleFeedback: false };

function log(overrides: Partial<InteractionStepLog> = {}): InteractionStepLog {
  return {
    stepIndex: 0,
    type: 'click',
    label: '立即处理',
    selector: '#btn-dead',
    routePath: '/no-response',
    outcome: 'no-response',
    signals: silentSignals,
    durationMs: 3012,
    bbox: { x: 24, y: 220, width: 96, height: 32 },
    elementText: '立即处理',
    expect: 'any',
    timeoutMs: 3000,
    ...overrides,
  };
}

describe('R10 点击无响应', () => {
  it('四信号全无的 click 步骤产出 1 条高危缺陷', () => {
    const issues = clickNoResponseRule.detect(ctx([log()]));
    expect(issues).toHaveLength(1);
    const issue = issues[0];
    expect(issue.ruleId).toBe(RULE_IDS.clickNoResponse);
    expect(issue.type).toBe('click-no-response');
    expect(issue.severity).toBe('high');
    expect(issue.title).toContain('立即处理');
    expect(issue.selector).toBe('#btn-dead');
    expect(issue.bbox).toEqual({ x: 24, y: 220, width: 96, height: 32 });
    expect(issue.evidence.kind).toBe('interaction');
    expect(issue.evidence.signals).toEqual(silentSignals);
    expect(issue.evidence.timeoutMs).toBe(3000);
    expect(issue.evidence.stepIndex).toBe(0);
    expect(issue.elementText).toBe('立即处理');
  });

  it('有响应、跳过、拒绝、提交类步骤都不报缺陷', () => {
    const issues = clickNoResponseRule.detect(
      ctx([
        log({ stepIndex: 0, outcome: 'responded' }),
        log({ stepIndex: 1, outcome: 'skipped', reason: 'disabled' }),
        log({ stepIndex: 2, outcome: 'refused', reason: 'dangerous_selector' }),
        log({ stepIndex: 3, type: 'submit' }),
        log({ stepIndex: 4, outcome: 'no-response', signals: { ...silentSignals, routeChanged: true } }),
      ]),
    );
    expect(issues).toHaveLength(0);
  });

  it('同一页多条无响应最多上报 3 条', () => {
    const entries = Array.from({ length: 5 }, (_, i) =>
      log({ stepIndex: i, selector: `#btn-${i}`, label: `按钮${i}` }),
    );
    const issues = clickNoResponseRule.detect(ctx(entries));
    expect(issues).toHaveLength(3);
    expect(issues.map((issue) => issue.selector)).toEqual(['#btn-0', '#btn-1', '#btn-2']);
  });

  it('未执行交互（interactions 缺省）时零缺陷', () => {
    const context = ctx([]);
    delete (context as { interactions?: unknown }).interactions;
    expect(clickNoResponseRule.detect(context)).toHaveLength(0);
  });

  it('证据体积可控（≤4KB）', () => {
    const issues = clickNoResponseRule.detect(
      ctx([
        log({
          elementText: '长'.repeat(120),
          selector: '#btn-' + 'a'.repeat(280),
          label: '标'.repeat(60),
        }),
      ]),
    );
    expect(JSON.stringify(issues[0].evidence).length).toBeLessThan(4096);
  });

  it('注册到规则引擎后可由 runRules 触发', () => {
    const issues = runRules(ctx([log()]));
    expect(issues.map((issue) => issue.type)).toContain('click-no-response');
    // 正常页面其余 8 条静态规则不应误报
    expect(issues).toHaveLength(1);
  });
});
