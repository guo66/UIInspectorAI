// 阶段 1 验收冒烟测试：直接打真实 HTTP 接口 + 直查 SQLite 校验密文
// 用法：node scripts/smoke-stage1.mjs
import { createRequire } from 'node:module';
import path from 'node:path';

// better-sqlite3 是原生模块，npm 会把它装在 server workspace 下
const requireFromServer = createRequire(new URL('../apps/server/package.json', import.meta.url));
const Database = requireFromServer('better-sqlite3');

const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3001';
// 数据库位置：优先 SMOKE_DB_FILE，其次按 DATA_DIR 推导（与被测实例一致），最后回退仓库 data/
const DB_FILE = process.env.SMOKE_DB_FILE
  ?? path.resolve(process.env.DATA_DIR ?? path.join(import.meta.dirname, '../data'), 'inspector.db');

const results = [];
function check(name, cond, extra) {
  results.push({ name, pass: Boolean(cond), extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  -> ' + JSON.stringify(extra) : ''}`);
}

async function req(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* 非 JSON */ }
  return { status: res.status, json, text };
}

// ---------- 1. 健康检查 ----------
const health = await req('GET', '/api/health');
check('GET /api/health 返回 200 且 db=true', health.status === 200 && health.json?.data?.db === true, {
  status: health.status,
});

// ---------- 2. 创建项目 ----------
const createBody = {
  name: '冒烟测试项目',
  baseUrl: 'http://127.0.0.1:4000',
  loginUrl: 'http://127.0.0.1:4000/login',
  loginType: 'form',
  username: 'demo',
  password: 'SuperSecret#123',
  routes: [
    { name: '首页', path: '/' },
    { name: '订单列表', path: '/orders' },
  ],
};
const created = await req('POST', '/api/projects', createBody);
check('POST /api/projects 返回 201', created.status === 201, { status: created.status });
const project = created.json?.data;
check('响应不含 password 字段', project && !('password' in project), Object.keys(project ?? {}));
check('响应 hasPassword=true', project?.hasPassword === true);
check('响应 routes 完整回传', project?.routes?.length === 2);

// ---------- 3. 列表 ----------
const list = await req('GET', '/api/projects');
check('GET /api/projects 列表包含新项目', list.json?.data?.some((p) => p.id === project.id));
check('列表项同样无 password', list.json?.data?.every((p) => !('password' in p)));

// ---------- 4. 详情 ----------
const detail = await req('GET', `/api/projects/${project.id}`);
check('GET /api/projects/:id 返回 200', detail.status === 200);
check('详情 username 正常', detail.json?.data?.username === 'demo');

// ---------- 5. 更新（不改密码）----------
const updated = await req('PUT', `/api/projects/${project.id}`, { name: '冒烟测试项目-改名' });
check('PUT 改名成功', updated.status === 200 && updated.json?.data?.name === '冒烟测试项目-改名');
check('更新未传密码时保留原密码', updated.json?.data?.hasPassword === true);

// ---------- 6. 参数校验 400 + 字段级 details ----------
const badBody = await req('POST', '/api/projects', { name: '', baseUrl: 'not-a-url', routes: [] });
check('非法请求体返回 400', badBody.status === 400, { status: badBody.status });
const paths = (badBody.json?.error?.details ?? []).map((d) => d.path);
check('400 含字段级 details', paths.includes('name') && paths.includes('baseUrl') && paths.includes('routes'), paths);

const missingLogin = await req('POST', '/api/projects', {
  name: 'X', baseUrl: 'http://127.0.0.1:4000', loginType: 'form', routes: [{ name: 'a', path: '/' }],
});
check('表单登录缺账号密码返回 400', missingLogin.status === 400, missingLogin.json?.error?.details);

// ---------- 7. 白名单拦截 ----------
const evil = await req('POST', '/api/projects', {
  name: '越权项目', baseUrl: 'https://example.com', loginType: 'none', routes: [{ name: 'a', path: '/' }],
});
check('非白名单域名被拒绝(403)', evil.status === 403, { status: evil.status, err: evil.json?.error?.message });

const evilRedirect = await req('POST', '/api/projects', {
  name: '相对路径逃逸', baseUrl: 'http://127.0.0.1:4000', loginType: 'none',
  routes: [{ name: 'a', path: '/ok' }, { name: 'b', path: 'http://169.254.169.254/latest' }],
});
check('路由指向非白名单绝对地址被拒绝(403)', evilRedirect.status === 403, { status: evilRedirect.status });

// ---------- 8. 404 与未知接口 ----------
const notFound = await req('GET', '/api/projects/not-exists-id');
check('不存在项目返回 404', notFound.status === 404);
const unknownApi = await req('GET', '/api/nope');
check('未知接口返回 404 且为统一错误包', unknownApi.status === 404 && unknownApi.json?.ok === false);

// ---------- 9. 数据库密文校验 ----------
const db = new Database(DB_FILE, { readonly: true });
const row = db.prepare('SELECT password_enc FROM projects WHERE id = ?').get(project.id);
db.close();
check('DB 中不存在明文密码', row?.password_enc && !row.password_enc.includes('SuperSecret#123'), {
  looks: row?.password_enc?.slice(0, 12),
});
check('DB 密码为 v1 AES-GCM 格式', typeof row?.password_enc === 'string' && row.password_enc.startsWith('v1.'));

// ---------- 10. 删除 ----------
const del = await req('DELETE', `/api/projects/${project.id}`);
check('DELETE 返回 204', del.status === 204, { status: del.status });
const afterDel = await req('GET', `/api/projects/${project.id}`);
check('删除后再查返回 404', afterDel.status === 404);

// ---------- 汇总 ----------
const failed = results.filter((r) => !r.pass);
console.log(`\n===== ${results.length - failed.length}/${results.length} 通过 =====`);
if (failed.length) {
  console.log('失败项：');
  for (const f of failed) console.log(' -', f.name, f.extra ?? '');
  process.exit(1);
}
