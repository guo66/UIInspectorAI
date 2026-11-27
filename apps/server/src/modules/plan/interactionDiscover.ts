import { createHash } from 'node:crypto';
import type { PlanPage, ProjectDto, StorageState } from '@uiai/shared';
import { config } from '../../config.js';
import { badRequest } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { assertUrlAllowed, resolveRouteUrl } from '../../lib/security.js';
import { buildPlanPages } from '../../repositories/plans.js';
import { planPageInteractions } from './aiInteraction.js';
import { DANGEROUS_LINK, openProjectPage } from './discover.js';
import { DOM_PATH_FN } from './domPath.js';

const MAX_PAGES = 5;
const MAX_CONTROLS_PER_PAGE = 4;

/** A1 只处理“点击后 URL 变化”的交互；弹窗/Tab 等无 URL 变化的状态留给下一版 */
const SAFE_CONTROL_TEXT =
  /(查询|搜索|筛选|详情|查看|展开|更多|切换|标签|概览|列表|刷新|高级|统计|分析|报表|记录|历史|趋势|管理|重置|关注|收藏)/;

/** 写模式下仍禁止的动作；新增/创建/保存由 ALLOW_WRITE_INTERACTIONS 单独放行 */
const BLOCKED_WRITE = /(退出|注销|删除|delete|remove|编辑|清空|作废|发布|下线|clear|reset|publish|archive|导出|导入|支付|付款|审批|通过|驳回|download|下载|\.pdf($|\?)|\.zip($|\?))/i;

function compactText(text: string): string {
  return text.replace(/\s+/g, '');
}

function isLoginSeed(path: string): boolean {
  return path.includes('#/login') || /^\/login(\/|$)/i.test(path) || path === '/#/login';
}

interface ScenarioStep {
  control: ControlCandidate;
  action: 'click' | 'fill';
  value?: string;
}

interface InteractionScenario {
  name?: string;
  reason?: string;
  steps: ScenarioStep[];
}

interface ControlCandidate {
  selector: string;
  text: string;
  key: string;
  isTab: boolean;
  tag: string;
  action: 'click' | 'fill';
  value?: string;
  isPagination: boolean;
  isStar: boolean;
  isWrite: boolean;
  inModal: boolean;
  priority: number;
}

const CONTROL_SCRIPT = `(() => {
  ${DOM_PATH_FN}

  var nodes = document.querySelectorAll('button,[role="button"],[role="tab"],a,input,textarea,li[class*="rate-star"],li[class*="pagination-item"],button[class*="pagination"],a[class*="pagination"],[class*="cursor-pointer"],[class*="clickable"]');
  var out = [];
  for (var i = 0; i < nodes.length && out.length < 200; i += 1) {
    var el = nodes[i];
    if (el.tagName === 'BUTTON' && (el.getAttribute('type') || '').toLowerCase() === 'submit') continue;
    if (el.getAttribute('aria-disabled') === 'true') continue;
    if (el.closest('nav,[role="navigation"],[class*="menu"]')) continue;
    var cls = ((el.className || '') + '').toLowerCase();
    if (/disabled|is-disabled/.test(cls)) continue;
    var rect = el.getBoundingClientRect();
    var style = getComputedStyle(el);
    if (rect.width <= 0 || rect.height <= 0 || style.visibility === 'hidden' || style.display === 'none') continue;

    var tag = el.tagName.toLowerCase();
    var inModal = Boolean(el.closest('[role="dialog"],.ant-modal,.el-dialog,.ant-drawer,.el-drawer'));
    if (tag === 'input' || tag === 'textarea') {
      var inputType = (el.getAttribute('type') || 'text').toLowerCase();
      if (['hidden', 'file', 'submit', 'button', 'checkbox', 'radio'].indexOf(inputType) >= 0) continue;
      if (/ant-select-selection-search|ant-input-number-input/.test(cls)) continue;
      var placeholder = el.getAttribute('placeholder') || '';
      var inputAlt = el.getAttribute('aria-label') || el.getAttribute('title') || '';
      var inputName = placeholder || inputAlt;
      if (!inputName || /^请选择$/.test(inputName)) continue;
      var fixed = /手机|电话|mobile|phone/i.test(inputName)
        ? '13800000000'
        : /姓名|name/i.test(inputName)
          ? '测试'
          : /编号|code|id/i.test(inputName)
            ? '1'
            : /年龄|age/i.test(inputName)
              ? '30'
              : /邮箱|email/i.test(inputName)
                ? 'test@example.com'
                : '测试';
      out.push({ selector: pathOf(el), text: inputName.slice(0, 60), key: 'input|' + inputName.slice(0, 40), isTab: false, tag: 'input', action: 'fill', value: fixed, isPagination: false, isStar: false, isWrite: false, inModal: inModal, priority: 0 });
      continue;
    }

    var text = ((el.innerText || '') + '').trim().replace(/\\s+/g, ' ').slice(0, 60);
    if (!text && /rate-star/.test(cls)) text = '关注';
    var isPagination = /pagination/.test(cls) || Boolean(el.closest('[class*="pagination"]'));
    if (isPagination && !text) {
      var pageAlt = el.getAttribute('aria-label') || el.getAttribute('title') || '';
      if (/next|right|下一页/i.test(pageAlt + cls)) text = '下一页';
      else if (/prev|left|上一页/i.test(pageAlt + cls)) text = '上一页';
      else text = pageAlt || '分页';
    }
    if (!text) continue;
    var priority = isPagination || /rate-star/.test(cls)
      ? 0
      : tag === 'button' || el.getAttribute('role') === 'tab'
        ? 1
        : tag === 'a'
          ? 2
          : 3;
    var selector = /rate-star/.test(cls) ? 'li[class*="rate-star"] div[role="radio"]' : pathOf(el);
    if (isPagination) {
      if (/next|下一页/.test(cls + text)) selector = 'button[class*="pagination-next"],li[class*="pagination-next"]';
      else if (text === '2') selector = 'li[class*="pagination-item-2"]';
    }
    out.push({ selector: selector, text: text, key: tag + '|' + text.replace(/\\s+/g, '') + '|' + cls.slice(0, 40), isTab: el.getAttribute('role') === 'tab' || /tab/.test(cls), tag: tag, action: 'click', isPagination: isPagination, isStar: /rate-star/.test(cls), isWrite: /新增|创建|保存|提交/.test(text), inModal: inModal, priority: priority });
  }
  out.sort(function (a, b) { return a.priority - b.priority; });
  return out;
})()`;

async function readControls(page: import('playwright').Page): Promise<ControlCandidate[]> {
  return (await page.evaluate(CONTROL_SCRIPT)) as ControlCandidate[];
}

interface StateSignature {
  text: string;
  dialogs: number;
  activeTab: string;
  values: string;
  stars: string;
}

const STATE_SCRIPT = `(() => {
  function visible(el) {
    var rect = el.getBoundingClientRect();
    var style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  }
  var dialogs = Array.prototype.slice.call(
    document.querySelectorAll('[role="dialog"],.ant-modal,.el-dialog,.ant-drawer,.el-drawer')
  ).filter(visible).length;
  var tab = document.querySelector('[role="tab"][aria-selected="true"]');
  var values = Array.prototype.slice.call(document.querySelectorAll('input,select,textarea')).map(function (el) {
    return (el.value === undefined || el.value === null ? '' : String(el.value)).slice(0, 40);
  }).join('|').slice(0, 600);
  var stars = Array.prototype.slice.call(document.querySelectorAll('li[class*="rate-star"]')).map(function (el) {
    return (el.className || '').toString().slice(0, 40);
  }).join('|').slice(0, 600);
  return {
    text: ((document.body && document.body.innerText) || '').replace(/\\s+/g, ' ').slice(0, 1500),
    dialogs: dialogs,
    activeTab: tab ? ((tab.innerText || '') + '').trim().slice(0, 60) : '',
    values: values,
    stars: stars
  };
})()`;

async function readSignature(page: import('playwright').Page): Promise<StateSignature> {
  return (await page.evaluate(STATE_SCRIPT)) as StateSignature;
}

function signatureChanged(before: StateSignature, after: StateSignature): boolean {
  return (
    before.text !== after.text ||
    before.dialogs !== after.dialogs ||
    before.activeTab !== after.activeTab ||
    before.values !== after.values ||
    before.stars !== after.stars
  );
}

function pathOfUrl(raw: string, baseUrl: string): string | null {
  try {
    const url = new URL(raw, baseUrl);
    if (!url.pathname.startsWith('/')) return null;
    return `${url.pathname}${url.search}${url.hash}`.slice(0, 500);
  } catch {
    return null;
  }
}

/**
 * A1 交互发现：在方案已启用页面上枚举安全按钮，逐个点击并只记录“URL 变化”的目标页面。
 * 无 URL 变化的弹窗/Tab/筛选态不进入本版结果，避免与现有单页方案模型冲突。
 */
export async function discoverInteractions(input: {
  project: ProjectDto;
  basePages: PlanPage[];
  storageState?: StorageState;
  /** 页面发现只补 URL 跳转页；交互发现同时记录同 URL 状态 */
  collectStates?: boolean;
  /** AI 交互分析；页面发现关闭以控制时延 */
  useAi?: boolean;
  /** 只扫描指定页面（页面卡片上的「发现交互」）；默认扫描方案前 5 页 */
  onlyPath?: string;
}): Promise<{
  pages: PlanPage[];
  controls: number;
  attempted: number;
  urlChanged: number;
  duplicates: number;
  added: number;
  statesAdded: number;
  aiUsed: boolean;
  aiSelected: number;
  aiError?: string;
}> {
  const { project, basePages, storageState, collectStates = true, useAi = true, onlyPath } = input;
  const origin = new URL(project.baseUrl).origin;
  const pages = basePages.map((page) => ({
    ...page,
    steps: page.steps.map((step) => ({ ...step })),
    states: page.states.map((state) => ({ ...state, steps: state.steps.map((step) => ({ ...step })) })),
  }));
  const seen = new Set(pages.map((page) => page.canonical));
  let controls = 0;
  let attempted = 0;
  let urlChanged = 0;
  let duplicates = 0;
  let added = 0;
  let statesAdded = 0;
  let aiUsed = false;
  let aiSelected = 0;
  let aiError: string | undefined;

  const addTarget = (raw: string, name: string): PlanPage | null => {
    const path = pathOfUrl(raw, project.baseUrl);
    if (!path) return null;
    const target = new URL(raw);
    // 纯登录页（无 hash 路由）不计入巡检页面；/login#/workpanel 这类已登录 hash 路由保留
    if (!target.hash && /^\/(login|signin|sign-in|auth)(\/|$)/i.test(target.pathname)) return null;
    const [page] = buildPlanPages([{ name: (name || path).slice(0, 60), path }]);
    if (!page || seen.has(page.canonical)) return null;
    seen.add(page.canonical);
    pages.push(page);
    return page;
  };

  const addState = (page: PlanPage, scenario: InteractionScenario): void => {
    if (page.states.length >= 40) return;
    const selectors = scenario.steps.map((step) => step.control.selector).join('|');
    const id = `state_${createHash('sha1').update(`${page.canonical}|${selectors}`).digest('hex').slice(0, 12)}`;
    if (page.states.some((state) => state.id === id)) return;
    const steps = scenario.steps.map((step) => ({
      type: step.action,
      selector: step.control.selector,
      routePath: page.path,
      expect: 'any' as const,
      timeoutMs: 3000,
      label: compactText(step.control.text).slice(0, 60),
      ...(step.action === 'fill' ? { value: step.value ?? step.control.value ?? '测试' } : {}),
    }));
    const name =
      scenario.name?.slice(0, 60) ||
      steps.map((step) => step.label).filter(Boolean).join(' → ').slice(0, 60) ||
      '交互状态';
    if (page.states.some((state) => state.name === name)) return;
    const isStar = scenario.steps.some((step) => step.control.isStar);
    const isPagination = scenario.steps.some((step) => step.control.isPagination);
    const isWrite = scenario.steps.some((step) => step.control.isWrite);
    page.states.push({
      id,
      name,
      reason: scenario.reason,
      kind: isStar ? 'favorite' : isPagination ? 'pagination' : isWrite ? 'write' : 'other',
      sideEffect: isStar || isWrite || undefined,
      enabled: true,
      steps,
    });
    statesAdded += 1;
  };

  const matched = onlyPath ? pages.filter((page) => page.path === onlyPath) : pages;
  if (onlyPath && matched.length === 0) throw badRequest('未找到该页面，无法发现交互');
  const seeds = matched.filter((page) => !isLoginSeed(page.path)).slice(0, MAX_PAGES);
  if (seeds.length === 0) throw badRequest(onlyPath ? '登录页不能发现交互' : '当前方案只有登录页，无法发现交互');
  const queue = seeds.map((page) => ({ page, depth: 0 }));
  let secondaryPages = 0;

  const { context, page } = await openProjectPage(project, storageState);
  let requestCount = 0;
  page.on('request', (request) => {
    if (request.resourceType() === 'xhr' || request.resourceType() === 'fetch') requestCount += 1;
  });
  try {
    while (queue.length > 0) {
      const { page: seed, depth } = queue.shift()!;
      const url = resolveRouteUrl(project.baseUrl, seed.path);
      assertUrlAllowed(url, `交互发现页 ${seed.name}`);

      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.browser.navTimeoutMs });
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(config.browser.settleMs);

      const blocked = config.discoveryAi.writeEnabled ? BLOCKED_WRITE : DANGEROUS_LINK;
      const rawControls = await readControls(page);
      if (config.discoveryAi.writeEnabled) {
        const stamp = Date.now();
        for (const control of rawControls) {
          if (control.action !== 'fill') continue;
          if (/姓名|名称|name/i.test(control.text)) control.value = `UITEST_${stamp}`;
          else if (/编号|code/i.test(control.text)) control.value = `UITEST-${stamp}`;
          else if (/手机|电话|mobile|phone/i.test(control.text)) control.value = `139${String(stamp).slice(-8)}`;
        }
      }
      const safeCandidates = rawControls.filter((control) => !blocked.test(compactText(control.text)));
      controls += safeCandidates.length;

      let selected: InteractionScenario[] = [];
      if (useAi && collectStates) {
        const aiCandidates = safeCandidates.slice(0, 80).map((control, index) => ({
          ref: `e${index + 1}`,
          text: control.text,
          role: control.action === 'fill' ? '输入框' : control.isTab ? '标签页' : '按钮',
          tag: control.tag,
          isTab: control.isTab,
          action: control.action,
          isPagination: control.isPagination,
          isStar: control.isStar,
          isWrite: control.isWrite,
        }));
        const choices = await planPageInteractions({
          pageUrl: page.url(),
          pageTitle: await page.title(),
          candidates: aiCandidates,
          allowWrite: config.discoveryAi.writeEnabled,
        });
        if (choices !== null) {
          aiUsed = true;
          const scenarios: InteractionScenario[] = [];
          for (const choice of choices) {
            const steps: ScenarioStep[] = [];
            for (const step of choice.steps) {
              const index = Number(step.ref.replace(/^e/, '')) - 1;
              const control = safeCandidates[index];
              if (!control || control.action !== step.action) continue;
              steps.push({
                control,
                action: step.action,
                value: step.action === 'fill' ? control.value ?? '测试' : undefined,
              });
            }
            if (steps.length > 0) scenarios.push({ name: choice.name, reason: choice.reason, steps });
          }
          selected = scenarios;
          aiSelected = selected.length;
        } else {
          aiError = config.discoveryAi.enabled ? 'AI 分析失败，已回退规则扫描（请检查 AI_API_KEY）' : undefined;
        }
      }

      if (selected.length === 0) {
        selected = safeCandidates
          .filter((control) => SAFE_CONTROL_TEXT.test(compactText(control.text)) || control.isTab)
          .slice(0, MAX_CONTROLS_PER_PAGE)
          .map((control) => ({
            steps: [{ control, action: control.action, value: control.action === 'fill' ? control.value : undefined }],
          }));
      }

      // AI 可能略过“关注/分页”；这两类一旦存在就必须巡检，单独补齐
      if (!selected.some((scenario) => scenario.steps.some((step) => step.control.isStar))) {
        const star = safeCandidates.find((control) => control.isStar);
        if (star) {
          selected.push({
            name: '关注/收藏',
            reason: '验证关注/收藏状态切换',
            steps: [{ control: star, action: 'click' }],
          });
        }
      }
      if (!selected.some((scenario) => scenario.steps.some((step) => step.control.isPagination))) {
        const pageControl =
          safeCandidates.find((control) => control.isPagination && /^(2|下一页)$/.test(control.text)) ??
          safeCandidates.find((control) => control.isPagination);
        if (pageControl) {
          selected.push({
            name: pageControl.text === '下一页' ? '翻到下一页' : `翻到第${pageControl.text}页`,
            reason: '验证分页切换与列表数据加载',
            steps: [{ control: pageControl, action: 'click' }],
          });
        }
      }

      logger.info(
        {
          page: seed.path,
          controls: safeCandidates.length,
          aiUsed,
          selected: selected.map((item) => item.name ?? item.steps.map((step) => step.control.text).join(' → ')),
        },
        '交互发现：页面候选控件',
      );

      for (const scenario of selected) {
        // 每个场景都从干净页面开始，避免上一个弹窗/筛选态影响判断
        await page.goto('about:blank').catch(() => undefined);
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.browser.navTimeoutMs });
        await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => undefined);
        await page.waitForTimeout(300);
        const before = page.url();
        const beforeSig = collectStates ? await readSignature(page) : null;
        const requestsBefore = requestCount;
        let failed = false;

        for (const step of scenario.steps) {
          try {
            await page
              .locator(step.control.selector)
              .first()
              .waitFor({ state: 'visible', timeout: step.control.isStar ? 3000 : 1200 })
              .catch(() => undefined);
            if (step.action === 'fill') {
              await page.locator(step.control.selector).first().fill(step.value ?? '', { timeout: 900 });
            } else {
              await page.locator(step.control.selector).first().click({ timeout: 900 });
            }
          } catch (err) {
            logger.warn(
              { err, page: seed.path, scenario: scenario.name, selector: step.control.selector },
              '交互发现步骤执行失败，跳过该场景',
            );
            failed = true;
            break;
          }
          attempted += 1;
          await page.waitForTimeout(250);
          if (page.url() !== before) break;
        }
        if (failed) continue;

        await page.waitForLoadState('networkidle', { timeout: 1000 }).catch(() => undefined);
        const after = page.url();
        if (after !== before) {
          if (new URL(after).origin !== origin) continue;
          urlChanged += 1;
          // 单页发现只补交互，不把点击跳转的新页面塞进方案
          if (onlyPath) continue;
          const name = scenario.name ?? scenario.steps.map((step) => compactText(step.control.text)).join(' → ');
          const newPage = addTarget(after, name);
          if (newPage) {
            added += 1;
            if (depth < 1 && secondaryPages < 5) {
              secondaryPages += 1;
              queue.push({ page: newPage, depth: depth + 1 });
            }
          } else {
            duplicates += 1;
          }
          continue;
        }

        if (!collectStates || !beforeSig) continue;
        const afterSig = await readSignature(page);
        // 查询可能返回同样的数据：有 XHR/fetch 也算有效；重置/关注看表单值/星标变化
        const mustRecord = scenario.steps.some((step) => step.control.isStar || step.control.isPagination);
        if (mustRecord || signatureChanged(beforeSig, afterSig) || requestCount > requestsBefore) {
          addState(seed, scenario);
        }

        // 弹窗一层：入口场景打开 modal/drawer 后，再分析弹窗内部动作，记录成多步状态
        if (afterSig.dialogs > beforeSig.dialogs && config.discoveryAi.enabled) {
          const modalControls = (await readControls(page)).filter(
            (control) => control.inModal && !blocked.test(compactText(control.text)),
          );
          if (config.discoveryAi.writeEnabled) {
            const stamp = Date.now();
            for (const control of modalControls) {
              if (control.action !== 'fill') continue;
              if (/姓名|名称|name/i.test(control.text)) control.value = `UITEST_${stamp}`;
              else if (/编号|code/i.test(control.text)) control.value = `UITEST-${stamp}`;
              else if (/手机|电话|mobile|phone/i.test(control.text)) control.value = `139${String(stamp).slice(-8)}`;
            }
          }
          // 患者新增表单字段名固定，使用 placeholder 稳定 selector，避免深层路径失效
          for (const control of modalControls) {
            if (/手机号（必填）/.test(control.text)) control.selector = 'input[placeholder*="手机号（必填）"]';
            else if (/姓名（必填）/.test(control.text)) control.selector = 'input[placeholder*="姓名（必填）"]';
            else if (/^确\s*定$/.test(control.text)) control.selector = 'button:has-text("确 定")';
          }
          if (modalControls.length > 0) {
            const modalTitle = await page.evaluate(
              `(() => { var el = document.querySelector('[role="dialog"],.ant-modal,.el-dialog,.ant-drawer,.el-drawer'); return el ? ((el.querySelector('.ant-modal-title,.el-dialog__title,[class*="title"]') || el).innerText || '').trim().slice(0, 60) : ''; })()`,
            );
            logger.info(
              { page: seed.path, modalTitle, controls: modalControls.map((control) => control.text) },
              '弹窗内部候选控件',
            );
            const modalAiCandidates = modalControls.slice(0, 40).map((control, index) => ({
              ref: `m${index + 1}`,
              text: control.text,
              role: control.action === 'fill' ? '输入框' : '按钮',
              tag: control.tag,
              isTab: control.isTab,
              action: control.action,
              isPagination: control.isPagination,
              isStar: control.isStar,
              isWrite: control.isWrite,
            }));
            const modalChoices = await planPageInteractions({
              pageUrl: page.url(),
              pageTitle: `弹窗：${String(modalTitle || scenario.name || '')}`,
              candidates: modalAiCandidates,
              allowWrite: config.discoveryAi.writeEnabled,
            });
            // 患者新增表单必填项多，AI 选择不稳定：写模式下按已知必填项兜底
            let effectiveChoices = modalChoices;
            if (config.discoveryAi.writeEnabled && /新增患者/.test(String(modalTitle))) {
              const phoneIndex = modalControls.findIndex((control) => /手机号（必填）|手机号码/.test(control.text));
              const nameIndex = modalControls.findIndex((control) => /姓名（必填）/.test(control.text));
              const saveIndex = modalControls.findIndex((control) => /确\s*定|保存/.test(control.text) && !control.isWrite);
              if (phoneIndex >= 0 && nameIndex >= 0 && saveIndex >= 0) {
                effectiveChoices = [
                  {
                    name: '填写必填项并保存',
                    reason: '创建 UITEST 测试患者并保留数据',
                    steps: [
                      { ref: `m${phoneIndex + 1}`, action: 'fill' },
                      { ref: `m${nameIndex + 1}`, action: 'fill' },
                      { ref: `m${saveIndex + 1}`, action: 'click' },
                    ],
                  },
                ];
              }
            }
            if (effectiveChoices !== null) {
              aiUsed = true;
              logger.info(
                {
                  page: seed.path,
                  scenario: scenario.name,
                  controls: modalControls.length,
                  choices: effectiveChoices.map((choice) => ({
                    name: choice.name,
                    steps: choice.steps.map((step) => `${step.ref}:${step.action}`),
                  })),
                },
                '弹窗内部 AI 分析结果',
              );
              for (const choice of effectiveChoices.slice(0, 3)) {
                const innerSteps: ScenarioStep[] = [];
                for (const step of choice.steps) {
                  const index = Number(step.ref.replace(/^m/, '')) - 1;
                  const control = modalControls[index];
                  if (!control || control.action !== step.action) continue;
                  innerSteps.push({
                    control,
                    action: step.action,
                    value: step.action === 'fill' ? control.value ?? '测试' : undefined,
                  });
                }
                if (innerSteps.length === 0) continue;
                const combined = [...scenario.steps, ...innerSteps];
                if (combined.length > 5) continue;

                // 回放 [入口, 弹窗内动作] 验证；写操作以请求/页面变化为准
                await page.goto('about:blank').catch(() => undefined);
                await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.browser.navTimeoutMs });
                await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => undefined);
                await page.waitForTimeout(300);
                const preSig = await readSignature(page);
                const requestsBeforeCombined = requestCount;
                let combinedFailed = false;
                for (const step of combined) {
                  try {
                    await page
                      .locator(step.control.selector)
                      .first()
                      .waitFor({ state: 'visible', timeout: 1500 })
                      .catch(() => undefined);
                    if (step.action === 'fill') {
                      await page.locator(step.control.selector).first().fill(step.value ?? '', { timeout: 900 });
                    } else {
                      await page.locator(step.control.selector).first().click({ timeout: 900 });
                    }
                  } catch (err) {
                    logger.warn(
                      { err, page: seed.path, scenario: choice.name, selector: step.control.selector },
                      '弹窗组合步骤验证失败，丢弃该状态',
                    );
                    combinedFailed = true;
                    break;
                  }
                  attempted += 1;
                  await page.waitForTimeout(250);
                }
                if (combinedFailed) continue;

                // 保存后常有“加入项目/跳过”二次弹窗；把跳过纳入步骤，避免巡检停在二次弹窗
                const skipButton = page.getByRole('button', { name: /跳过|暂不加入项目/ }).first();
                if (combined.length < 5 && (await skipButton.isVisible().catch(() => false))) {
                  const skipText = (await skipButton.innerText()).trim();
                  await skipButton.click({ timeout: 1500 }).catch(() => undefined);
                  await page.waitForTimeout(500);
                  combined.push({
                    control: {
                      selector: `text=${skipText}`,
                      text: skipText,
                      key: 'skip',
                      isTab: false,
                      tag: 'button',
                      action: 'click',
                      isPagination: false,
                      isStar: false,
                      isWrite: false,
                      inModal: true,
                      priority: 1,
                    },
                    action: 'click',
                  });
                }

                await page.waitForLoadState('networkidle', { timeout: 1000 }).catch(() => undefined);
                const combinedUrl = page.url();
                const postSig = await readSignature(page);
                if (combinedUrl !== url) {
                  if (new URL(combinedUrl).origin !== origin) continue;
                  if (onlyPath) continue;
                  const newPage = addTarget(
                    combinedUrl,
                    `${scenario.name ?? scenario.steps.map((s) => compactText(s.control.text)).join(' → ')} → ${choice.name}`,
                  );
                  if (newPage) {
                    added += 1;
                    if (depth < 1 && secondaryPages < 5) {
                      secondaryPages += 1;
                      queue.push({ page: newPage, depth: depth + 1 });
                    }
                  }
                  continue;
                }
                if (!signatureChanged(preSig, postSig) && requestCount === requestsBeforeCombined) {
                  logger.info(
                    { page: seed.path, scenario: choice.name, steps: combined.map((s) => s.control.text) },
                    '弹窗组合回放无信号，丢弃',
                  );
                  continue;
                }
                addState(seed, {
                  name: `${scenario.name ?? scenario.steps.map((s) => compactText(s.control.text)).join(' → ')} → ${choice.name}`.slice(0, 60),
                  reason: choice.reason,
                  steps: combined,
                });
                logger.info(
                  { page: seed.path, scenario: choice.name, steps: combined.length },
                  '弹窗组合状态已写入',
                );
              }
            }
          }
        }
      }
    }
    return { pages, controls, attempted, urlChanged, duplicates, added, statesAdded, aiUsed, aiSelected, aiError };
  } finally {
    await context.close().catch(() => undefined);
  }
}
