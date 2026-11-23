// 真实系统巡检脚本的公共环境解析（地址与凭据全部由环境注入，脚本内无默认值）
//
// 被 scripts/smoke-real-system.mjs 与 scripts/real-system-8pages.mjs 共用。
// 约束：缺参即抛错（调用方以非零码退出）、不回退内置值、错误信息只提变量名不回显取值。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根目录：由本文件位置推导（scripts/lib → ../../），不依赖当前工作目录 */
export function repoRootDir() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
}

/** 登录判据模板（常量）：真实系统为两步登录——账号密码 → 选择机构 → 确认 */
export const LOGIN_TEMPLATE = {
  usernameSelector: '#mobile',
  passwordSelector: '#password',
  submitSelector: 'button.ant-btn-primary',
  confirmSelector: 'button.ant-btn-primary:has-text("确")',
  successSelector: 'text=工作台',
};

const trim = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * 失败分类：把导航/登录错误归为三类，便于区分“环境不通”“证书问题”“登录判据不满足”。
 * 判读顺序：证书/握手 → 网络不可达 → 登录判据 → 其他。
 */
export function classifyFailure(text) {
  const message = String(text ?? '');
  if (/ERR_CERT|CERT_|SSL|TLS|handshake|ERR_SSL|net::ERR_BAD_SSL/i.test(message)) {
    return { kind: 'cert', label: '证书/握手失败', hint: '自签证书请确认 ignoreHTTPSErrors 或设置 NODE_EXTRA_CA_CERTS' };
  }
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ERR_CONNECTION|ERR_NAME_NOT_RESOLVED|net::ERR_|Timeout .*goto|goto: Timeout/i.test(message)) {
    return { kind: 'unreachable', label: '网络不可达', hint: '确认主机/端口、内网可达性与 ALLOWED_HOSTS（非白名单私网地址会被后端 403）' };
  }
  if (/登录|login|successSelector|选择器|waitForSelector|postLoginClicks|机构/i.test(message)) {
    return { kind: 'login', label: '登录判据未满足', hint: '核对 REAL_ORG/选择器模板与账号权限，必要时用 REAL_SUCCESS_SELECTOR 覆盖' };
  }
  return { kind: 'unknown', label: '其他失败', hint: '查看上方掩码后的错误原文与后端日志' };
}


function requireEnv(env, name, hint) {
  const value = trim(env[name]);
  if (!value) throw new Error(`缺少 ${name}：${hint}`);
  return value;
}

/**
 * 解析真实系统脚本所需的环境。
 * @param {NodeJS.ProcessEnv} env
 * @returns {{
 *   backend: string, base: string, user: string, pass: string,
 *   credentialSource: string, org: string, aiEnabled: boolean,
 *   loginConfig: {usernameSelector: string, passwordSelector: string, submitSelector: string, postLoginClicks: string[], successSelector: string},
 *   mask: (text: unknown) => string,
 * }}
 */
export function loadRealSystemEnv(env = process.env) {
  const backend = requireEnv(env, 'SMOKE_BASE', '后端根地址，例如 http://<后端主机>:<后端端口>');

  const base = requireEnv(env, 'REAL_BASE', '真实系统根地址，形如 https://<内网主机>:<端口>（不得写入仓库）')
    .replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw new Error('REAL_BASE 必须是 http(s) 地址');

  // 凭据：REAL_USER_REF（仓外 JSON）优先，其次 REAL_USER/REAL_PASS（兼容 SMOKE_USER/SMOKE_PASS）
  const ref = trim(env.REAL_USER_REF);
  let user = '';
  let pass = '';
  let credentialSource = '';
  if (ref) {
    const abs = path.resolve(ref);
    // 用脚本位置推导仓库根，避免从子目录运行时被仓内文件绕过
    const repoRoot = repoRootDir();
    if (abs === repoRoot || abs.startsWith(repoRoot + path.sep)) {
      throw new Error('REAL_USER_REF 必须指向仓库之外的文件（避免凭据进入版本库）');
    }
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
    } catch (err) {
      throw new Error(`REAL_USER_REF 读取失败：${err.message}`);
    }
    user = trim(parsed?.user);
    pass = typeof parsed?.pass === 'string' ? parsed.pass : '';
    if (!user || !pass) throw new Error('REAL_USER_REF 文件缺少 user 或 pass 字段');
    credentialSource = 'REAL_USER_REF';
  } else {
    user = trim(env.REAL_USER) || trim(env.SMOKE_USER);
    pass = env.REAL_PASS ?? env.SMOKE_PASS ?? '';
    if (!user || !pass) {
      throw new Error(
        '缺少凭据：设置 REAL_USER/REAL_PASS（或 SMOKE_USER/SMOKE_PASS），'
        + '或使用 REAL_USER_REF 指向仓外凭据文件（{"user":"...","pass":"..."}）',
      );
    }
    credentialSource = 'REAL_USER/REAL_PASS';
  }

  const org = trim(env.REAL_ORG);
  const aiEnabled = trim(env.REAL_AI_ENABLED) === '1';

  const loginConfig = {
    usernameSelector: trim(env.REAL_USERNAME_SELECTOR) || LOGIN_TEMPLATE.usernameSelector,
    passwordSelector: trim(env.REAL_PASSWORD_SELECTOR) || LOGIN_TEMPLATE.passwordSelector,
    submitSelector: trim(env.REAL_SUBMIT_SELECTOR) || LOGIN_TEMPLATE.submitSelector,
    // 机构名由 REAL_ORG 注入；未提供时不重放机构选择，登录是否成功由 successSelector 判定
    postLoginClicks: org ? [`text=${org}`, LOGIN_TEMPLATE.confirmSelector] : [],
    successSelector: trim(env.REAL_SUCCESS_SELECTOR) || LOGIN_TEMPLATE.successSelector,
  };

  /** 日志掩码：替换真实主机与凭据值（过短的取值不替换，避免把普通字母当成凭据误伤文本） */
  const mask = (text) => {
    let out = String(text ?? '');
    try {
      const host = new URL(base).host;
      if (host) out = out.split(host).join('<real-host>');
    } catch {
      /* base 已校验，忽略 */
    }
    if (user.length >= 4) out = out.split(user).join('<user>');
    if (pass.length >= 4) out = out.split(pass).join('***');
    return out;
  };

  return { backend, base, user, pass, credentialSource, org, aiEnabled, loginConfig, mask };
}
