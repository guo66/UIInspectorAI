import type { ProjectDto, StorageState } from '@uiai/shared';
import { config } from '../../config.js';
import { assertUrlAllowed, resolveRouteUrl } from '../../lib/security.js';
import { DANGEROUS_LINK, openProjectPage } from './discover.js';
import { DOM_PATH_FN } from './domPath.js';

export interface ElementCandidate {
  selector: string;
  label: string;
  role: string;
  text: string;
  action: 'click' | 'fill';
  value?: string;
}

const ELEMENT_SCRIPT = `(() => {
  ${DOM_PATH_FN}

  var nodes = document.querySelectorAll('button,[role="button"],[role="tab"],a,input,textarea,li[class*="rate-star"]');
  var out = [];
  for (var i = 0; i < nodes.length && out.length < 60; i += 1) {
    var el = nodes[i];
    if (el.getAttribute('aria-disabled') === 'true') continue;
    var cls = ((el.className || '') + '').toLowerCase();
    if (/disabled|is-disabled/.test(cls)) continue;
    var rect = el.getBoundingClientRect();
    var style = getComputedStyle(el);
    if (rect.width <= 0 || rect.height <= 0 || style.visibility === 'hidden' || style.display === 'none') continue;

    var tag = el.tagName.toLowerCase();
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
      out.push({
        selector: pathOf(el),
        label: '输入框 · ' + inputName.slice(0, 60),
        role: '输入框',
        text: inputName.slice(0, 60),
        action: 'fill',
        value: fixed
      });
      continue;
    }

    var role = tag === 'button' || el.getAttribute('role') === 'button'
      ? '按钮'
      : el.getAttribute('role') === 'tab'
        ? '标签页'
        : tag === 'a'
          ? '链接'
          : el.className && /rate-star/.test(cls)
            ? '关注'
            : '可点击项';
    var text = ((el.innerText || '') + '').trim().replace(/\\s+/g, ' ').slice(0, 60);
    var alt = el.getAttribute('aria-label') || el.getAttribute('title') || '';
    var name = text || alt;
    if (!name && role === '关注') name = '关注';
    if (!name) continue;
    if (/increase value|decrease value|^(close|关闭|收起|展开)$/i.test(name)) continue;
    if (/input-number-handler/.test(cls)) continue;
    out.push({
      selector: pathOf(el),
      label: role + ' · ' + name.slice(0, 60),
      role: role,
      text: name.slice(0, 60),
      action: 'click'
    });
  }
  return out;
})()`;

/** 给手动添加交互用的页面元素候选：只读打开页面，按可见文案命名，不暴露给业务用户 */
export async function listPageElements(input: {
  project: ProjectDto;
  path: string;
  storageState?: StorageState;
}): Promise<ElementCandidate[]> {
  const { project, path, storageState } = input;
  const url = resolveRouteUrl(project.baseUrl, path);
  assertUrlAllowed(url, '元素选择页');

  const { context, page } = await openProjectPage(project, storageState);
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.browser.navTimeoutMs });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(config.browser.settleMs);
    const candidates = (await page.evaluate(ELEMENT_SCRIPT)) as ElementCandidate[];
    return candidates.filter((item) => !DANGEROUS_LINK.test(item.text.replace(/\s+/g, '')));
  } finally {
    await context.close().catch(() => undefined);
  }
}
