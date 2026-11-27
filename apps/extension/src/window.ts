import './window.css';
import { INSPECTION_STATUS_LABELS, ISSUE_TYPE_LABELS, SEVERITY_LABELS } from '@uiai/shared';
import type {
  AdhocCapture,
  AdhocInspectionResult,
  ApiResponse,
  InspectionProgress,
  SiteContext,
  StorageState,
} from '@uiai/shared';

interface Settings {
  serverBase: string;
  token: string;
  webBase: string;
}

type StoredCapture = AdhocCapture & { consoleComplete?: boolean; tabId?: number };

interface FullRun {
  inspectionId: string;
  status: InspectionProgress['status'];
  done: number;
  total: number;
  issueCount: number;
  highCount: number;
}

interface State {
  settings: Settings;
  capture: StoredCapture | null;
  captureError: string | null;
  site: SiteContext | null;
  siteError: string | null;
  result: AdhocInspectionResult | null;
  full: FullRun | null;
  fullBusy: boolean;
  error: string | null;
  notice: string;
  busy: boolean;
  showSettings: boolean;
  conn: 'unknown' | 'ok' | 'fail';
}

const DEFAULT_SETTINGS: Settings = {
  serverBase: 'http://127.0.0.1:3001',
  token: '',
  webBase: 'http://localhost:5173',
};

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('缺少 #app 容器');
const app: HTMLDivElement = root;

const state: State = {
  settings: { ...DEFAULT_SETTINGS },
  capture: null,
  captureError: null,
  site: null,
  siteError: null,
  result: null,
  full: null,
  fullBusy: false,
  error: null,
  notice: '',
  busy: false,
  showSettings: false,
  conn: 'unknown',
};

let fullTimer: number | null = null;

void init();

async function init(): Promise<void> {
  const [local, session] = await Promise.all([
    chrome.storage.local.get(['serverBase', 'token', 'webBase']),
    chrome.storage.session.get('lastCapture'),
  ]);

  state.settings = {
    serverBase: typeof local.serverBase === 'string' ? local.serverBase : DEFAULT_SETTINGS.serverBase,
    token: typeof local.token === 'string' ? local.token : '',
    webBase: typeof local.webBase === 'string' ? local.webBase : DEFAULT_SETTINGS.webBase,
  };

  const stored = session.lastCapture as (StoredCapture & { error?: string }) | undefined;
  if (stored?.error) state.captureError = stored.error;
  else if (stored?.url && stored.domSummary && stored.viewport) state.capture = stored;

  if (state.settings.token) await ping();
  if (state.capture && state.settings.token) await loadSiteContext();
  render();
}

async function loadSiteContext(): Promise<void> {
  if (!state.capture || !state.settings.token) return;
  state.siteError = null;
  try {
    const response = await fetch(
      `${trimBase(state.settings.serverBase)}/api/extension/site-context?url=${encodeURIComponent(state.capture.url)}`,
      { headers: { 'X-UIAI-EXT-TOKEN': state.settings.token } },
    );
    const body = (await response.json().catch(() => null)) as ApiResponse<SiteContext> | null;
    if (!body) throw new Error(`HTTP ${response.status}`);
    if (!body.ok) throw new Error(body.error.message);
    state.site = body.data;
  } catch (err) {
    state.siteError = `站点信息加载失败：${(err as Error).message}`;
  }
}

function render(): void {
  const capture = state.capture;
  const result = state.result;

  app.innerHTML = `
    <div class="shell">
      <header class="header">
        <h1>UI Inspector AI</h1>
        <span class="dot ${state.conn}"></span>
        <button class="link-button" data-action="settings">${state.showSettings ? '收起设置' : '设置'}</button>
      </header>
      <main class="content">
        ${state.showSettings ? renderSettings() : ''}
        ${state.captureError ? `<section class="card"><div class="error">${escapeHtml(state.captureError)}</div></section>` : ''}
        ${capture ? renderTarget(capture) : '<section class="card"><p class="hint">请在被巡检页面点击浏览器工具栏的 UI Inspector AI 图标。</p></section>'}
        ${capture ? renderActions() : ''}
        ${capture ? renderFull() : ''}
        ${state.error ? `<div class="error">${escapeHtml(state.error)}</div>` : ''}
        ${state.notice ? `<div class="hint">${escapeHtml(state.notice)}</div>` : ''}
        ${result ? renderResult(result) : ''}
      </main>
      <footer class="footer">${
        state.capture?.consoleComplete === false
          ? '本次为当前状态采集，Console 与首屏请求可能不完整。'
          : '首次巡检会重载页面以完整采集 Console 与首屏请求；再次巡检采集当前状态。'
      }</footer>
    </div>
  `;
}

function renderSettings(): string {
  return `
    <section class="card">
      <h2>本地服务连接</h2>
      <form class="settings" data-form="settings">
        <div class="field">
          <label for="serverBase">服务地址</label>
          <input id="serverBase" name="serverBase" value="${escapeHtml(state.settings.serverBase)}" />
        </div>
        <div class="field">
          <label for="token">连接 token（服务启动日志或 data/extension-token）</label>
          <input id="token" name="token" type="password" value="${escapeHtml(state.settings.token)}" />
        </div>
        <div class="field">
          <label for="webBase">管理平台地址</label>
          <input id="webBase" name="webBase" value="${escapeHtml(state.settings.webBase)}" />
        </div>
        <div class="actions">
          <button class="primary" type="submit">保存并测试连接</button>
        </div>
      </form>
    </section>
  `;
}

function renderTarget(capture: AdhocCapture): string {
  return `
    <section class="card">
      <h2>当前页面</h2>
      <p class="target-title">${escapeHtml(capture.title || '(无标题)')}</p>
      <div class="target-url">${escapeHtml(capture.url)}</div>
      <div class="meta">
        <span>${capture.viewport.width} × ${capture.viewport.height}</span>
        <span>Console ${capture.consoleLog.length}</span>
        <span>请求 ${capture.networkLog.length}</span>
      </div>
    </section>
  `;
}

function renderActions(): string {
  return `
    <div class="actions">
      <button class="primary" data-action="inspect" ${state.busy ? 'disabled' : ''}>
        ${state.busy ? '巡检中…' : state.result ? '重新判定' : '开始巡检'}
      </button>
      ${state.result ? '<button data-action="copy">复制缺陷描述</button>' : ''}
      ${state.result && state.settings.webBase ? '<button data-action="open-platform">打开管理平台</button>' : ''}
    </div>
  `;
}

function renderFull(): string {
  if (!state.settings.token) return '';
  if (state.siteError) {
    return `<section class="card"><h2>全量巡检</h2><div class="error">${escapeHtml(state.siteError)}</div></section>`;
  }
  if (!state.site) {
    return '<section class="card"><h2>全量巡检</h2><p class="hint">正在加载站点信息…</p></section>';
  }

  const project = state.site.project;
  if (!project) {
    return '<section class="card"><h2>全量巡检</h2><p class="hint">当前站点还没有项目，先做一次单页巡检会自动创建并关联。</p></section>';
  }

  const plan = state.site.plan;
  const pageCount = plan ? plan.plan.pages.filter((page) => page.enabled).length : project.routes.length;
  const last = state.site.lastFullInspection;
  const lastText = last?.startedAt
    ? ` · 上次：${INSPECTION_STATUS_LABELS[last.status]} ${new Date(last.startedAt).toLocaleString('zh-CN')}`
    : '';
  return `
    <section class="card">
      <h2>全量巡检</h2>
      <p class="hint">${escapeHtml(project.name)}${plan ? ` · 方案 v${plan.revision}` : ''} · ${pageCount} 个页面${lastText}</p>
      <div class="actions">
        <button data-action="full" ${state.fullBusy || isFullRunning() || pageCount === 0 ? 'disabled' : ''}>
          ${state.fullBusy ? '正在准备登录态…' : isFullRunning() ? '全量巡检中…' : '用当前登录态巡检全部页面'}
        </button>
        ${state.full && state.settings.webBase ? '<button data-action="open-full">打开结果</button>' : ''}
      </div>
      ${state.full ? renderFullProgress() : ''}
    </section>
  `;
}

function renderFullProgress(): string {
  if (!state.full) return '';
  const running = state.full.status === 'pending' || state.full.status === 'running';
  return `
    <div class="summary">
      <strong>${state.full.done}</strong>
      <span>/ ${state.full.total} 页</span>
      <span>${state.full.issueCount} 个问题</span>
      ${state.full.highCount > 0 ? `<span class="high">高危 ${state.full.highCount}</span>` : ''}
    </div>
    <p class="hint">状态：${INSPECTION_STATUS_LABELS[state.full.status]}${running ? '，可关闭窗口，任务会继续' : ''}</p>
  `;
}

function isFullRunning(): boolean {
  return state.full?.status === 'pending' || state.full?.status === 'running';
}

function renderResult(result: AdhocInspectionResult): string {
  const visualNote =
    result.visualStatus === 'skipped' ? '<p class="hint">视觉比对未执行（单页巡检暂不比对基线）。</p>' : '';
  return `
    <section class="card">
      <h2>巡检结果 · ${escapeHtml(result.projectName)}</h2>
      <div class="summary">
        <strong>${result.issueCount}</strong>
        <span>个问题</span>
        ${result.highCount > 0 ? `<span class="high">高危 ${result.highCount}</span>` : ''}
      </div>
      ${visualNote}
      ${result.issues.length === 0 ? '<p class="hint">未发现异常。</p>' : renderIssues(result.issues)}
    </section>
  `;
}

function renderIssues(issues: AdhocInspectionResult['issues']): string {
  const items = issues
    .map(
      (issue) => `
        <article class="issue">
          <div class="issue-head">
            <span class="severity ${issue.severity}">${SEVERITY_LABELS[issue.severity]}</span>
            <span class="issue-title">${escapeHtml(issue.title)}</span>
          </div>
          <div class="issue-desc">${escapeHtml(ISSUE_TYPE_LABELS[issue.type])} · ${escapeHtml(issue.description)}</div>
          ${issue.selector ? `<div class="selector">${escapeHtml(issue.selector)}</div>` : ''}
        </article>
      `,
    )
    .join('');
  return `<div class="issues">${items}</div>`;
}

app.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  const action = target?.dataset.action;
  if (action === 'settings') {
    state.showSettings = !state.showSettings;
    render();
    return;
  }
  if (action === 'inspect') void inspect();
  if (action === 'full') void startFull();
  if (action === 'open-full') openFull();
  if (action === 'copy') void copyDefect();
  if (action === 'open-platform') openPlatform();
});

app.addEventListener('submit', (event) => {
  if (!(event.target instanceof HTMLFormElement) || event.target.dataset.form !== 'settings') return;
  event.preventDefault();
  void saveSettings(event.target);
});

async function inspect(): Promise<void> {
  if (!state.capture || state.busy) return;
  if (!state.settings.token) {
    state.showSettings = true;
    state.error = '请先填写连接 token';
    render();
    return;
  }

  state.busy = true;
  state.error = null;
  state.notice = '';
  state.result = null;
  render();
  try {
    const response = await fetch(`${trimBase(state.settings.serverBase)}/api/extension/adhoc-inspections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-UIAI-EXT-TOKEN': state.settings.token },
      body: JSON.stringify(state.capture),
    });
    const body = (await response.json().catch(() => null)) as ApiResponse<AdhocInspectionResult> | null;
    if (!body) throw new Error(`服务返回非 JSON（HTTP ${response.status}）`);
    if (!body.ok) throw new Error(body.error.message);
    state.result = body.data;
    state.conn = 'ok';
    if (body.data.projectCreated) await loadSiteContext();
  } catch (err) {
    state.error = `巡检失败：${(err as Error).message}`;
    state.conn = 'fail';
  } finally {
    state.busy = false;
    render();
  }
}

async function saveSettings(form: HTMLFormElement): Promise<void> {
  const data = new FormData(form);
  state.settings = {
    serverBase: String(data.get('serverBase') ?? '').trim() || DEFAULT_SETTINGS.serverBase,
    token: String(data.get('token') ?? '').trim(),
    webBase: String(data.get('webBase') ?? '').trim(),
  };
  await chrome.storage.local.set(state.settings);
  state.showSettings = false;
  state.error = null;
  await ping();
  if (state.capture) await loadSiteContext();
  render();
}

async function ping(): Promise<void> {
  try {
    const response = await fetch(`${trimBase(state.settings.serverBase)}/api/extension/ping`, {
      headers: { 'X-UIAI-EXT-TOKEN': state.settings.token },
    });
    state.conn = response.ok ? 'ok' : 'fail';
  } catch {
    state.conn = 'fail';
  }
}

function openPlatform(): void {
  if (!state.result || !state.settings.webBase) return;
  void chrome.tabs.create({ url: `${trimBase(state.settings.webBase)}/inspections/${state.result.inspectionId}` });
}

async function startFull(): Promise<void> {
  const site = state.site;
  const project = site?.project;
  if (!site || !project || !state.capture || state.fullBusy || isFullRunning()) return;
  if (!state.settings.token) {
    state.showSettings = true;
    state.error = '请先填写连接 token';
    render();
    return;
  }

  state.fullBusy = true;
  state.error = null;
  state.notice = '';
  render();
  try {
    const storageState = await collectStorageState();
    const response = await fetch(`${trimBase(state.settings.serverBase)}/api/extension/full-inspections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-UIAI-EXT-TOKEN': state.settings.token },
      body: JSON.stringify({ projectId: project.id, storageState }),
    });
    const body = (await response.json().catch(() => null)) as ApiResponse<{ inspectionId: string }> | null;
    if (!body) throw new Error(`服务返回非 JSON（HTTP ${response.status}）`);
    if (!body.ok) throw new Error(body.error.message);

    state.full = {
      inspectionId: body.data.inspectionId,
      status: 'pending',
      done: 0,
      total: site.plan
        ? site.plan.plan.pages.filter((page) => page.enabled).length
        : project.routes.length,
      issueCount: 0,
      highCount: 0,
    };
    startFullPolling();
  } catch (err) {
    state.error = `全量巡检发起失败：${(err as Error).message}`;
  } finally {
    state.fullBusy = false;
    render();
  }
}

/** 导出当前站点登录态：Cookie + 当前页 localStorage，服务端只在任务内存中使用 */
async function collectStorageState(): Promise<StorageState> {
  if (!state.capture) throw new Error('缺少当前页面信息');
  const host = new URL(state.capture.url).hostname;
  const cookieMap = new Map<string, StorageState['cookies'][number]>();

  for (const filter of [{ url: state.capture.url }, { domain: host }]) {
    const cookies = await chrome.cookies.getAll(filter);
    for (const cookie of cookies) {
      cookieMap.set(`${cookie.name}|${cookie.domain}|${cookie.path}`, {
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain,
        path: cookie.path,
        expires: cookie.expirationDate,
        httpOnly: cookie.httpOnly,
        secure: cookie.secure,
        sameSite: mapSameSite(cookie.sameSite),
      });
    }
  }

  const origins: StorageState['origins'] = [];
  if (state.capture.tabId !== undefined) {
    try {
      const stored = (await chrome.tabs.sendMessage(state.capture.tabId, { type: 'uiai:storage' })) as {
        origin?: string;
        localStorage?: { name: string; value: string }[];
      };
      if (stored?.origin && stored.localStorage) {
        origins.push({ origin: stored.origin, localStorage: stored.localStorage });
      }
    } catch {
      // 页面已跳转或脚本不可用：只带 Cookie，仍可能完成全量
    }
  }

  if (cookieMap.size === 0 && origins.length === 0) {
    throw new Error('没有拿到登录态，请确认已登录当前站点后重试');
  }
  return { cookies: [...cookieMap.values()], origins };
}

function startFullPolling(): void {
  stopFullPolling();
  fullTimer = window.setInterval(() => void pollFull(), 1000);
  void pollFull();
}

function stopFullPolling(): void {
  if (fullTimer !== null) window.clearInterval(fullTimer);
  fullTimer = null;
}

async function pollFull(): Promise<void> {
  const current = state.full;
  if (!current) return;
  try {
    const response = await fetch(
      `${trimBase(state.settings.serverBase)}/api/inspections/${current.inspectionId}/progress`,
    );
    const body = (await response.json().catch(() => null)) as ApiResponse<InspectionProgress> | null;
    if (!body) throw new Error(`HTTP ${response.status}`);
    if (!body.ok) throw new Error(body.error.message);

    state.full = {
      ...current,
      status: body.data.status,
      done: body.data.donePages,
      total: body.data.totalPages,
      issueCount: body.data.issueCount,
      highCount: body.data.highCount,
    };
    if (body.data.status !== 'pending' && body.data.status !== 'running') stopFullPolling();
    render();
  } catch (err) {
    stopFullPolling();
    state.error = `全量巡检进度获取失败：${(err as Error).message}`;
    render();
  }
}

function openFull(): void {
  if (!state.full || !state.settings.webBase) return;
  void chrome.tabs.create({ url: `${trimBase(state.settings.webBase)}/inspections/${state.full.inspectionId}` });
}

window.addEventListener('unload', stopFullPolling);

async function copyDefect(): Promise<void> {
  if (!state.result || !state.capture) return;
  const lines = [
    `【UI Inspector AI】${state.capture.title || state.capture.url}`,
    `页面：${state.capture.url}`,
    `视口：${state.capture.viewport.width} × ${state.capture.viewport.height}`,
    `问题：${state.result.issueCount} 个（高危 ${state.result.highCount}）`,
    '',
    ...state.result.issues.map(
      (issue, index) =>
        `${index + 1}. [${SEVERITY_LABELS[issue.severity]}] ${issue.title}（${ISSUE_TYPE_LABELS[issue.type]}）\n   ${issue.description}${issue.selector ? `\n   位置：${issue.selector}` : ''}`,
    ),
  ];
  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    state.notice = '缺陷描述已复制到剪贴板';
  } catch {
    state.notice = '复制失败，请检查剪贴板权限';
  }
  render();
}

function mapSameSite(value: chrome.cookies.Cookie['sameSite']): 'Strict' | 'Lax' | 'None' | undefined {
  switch (value) {
    case 'no_restriction':
      return 'None';
    case 'lax':
      return 'Lax';
    case 'strict':
      return 'Strict';
    default:
      return undefined;
  }
}

function trimBase(value: string): string {
  return value.replace(/\/+$/, '');
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}
