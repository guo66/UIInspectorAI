// UI Inspector AI 演示靶站 —— 零依赖，node seed/mock-site/server.mjs
// 用途：阶段 2~6 的被巡检对象，故意注入 7 类缺陷
//   1 水平溢出  2 图片加载失败  3 Console 错误  4 接口 500
//   5 白屏      6 元素遮挡      7 页面超时
import http from 'node:http';

const PORT = Number(process.env.MOCK_PORT ?? 18003);
const HOST = process.env.MOCK_HOST ?? '127.0.0.1';

const LAYOUT = (title, body, extraHead = '') => `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><title>${title} · 演示业务系统</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif; background: #f4f6f9; color: #222; }
  header { display: flex; align-items: center; gap: 24px; padding: 0 24px; height: 56px; background: #1e293b; color: #fff; }
  header .logo { font-weight: 700; letter-spacing: .5px; }
  header nav { display: flex; gap: 16px; font-size: 14px; }
  header a { color: #cbd5e1; text-decoration: none; }
  header a:hover { color: #fff; }
  main { padding: 24px; max-width: 1200px; }
  h1 { font-size: 20px; margin: 0 0 16px; }
  .cards { display: flex; gap: 16px; flex-wrap: wrap; }
  .card { flex: 1 1 200px; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; }
  .card .k { color: #6b7280; font-size: 12px; }
  .card .v { font-size: 24px; font-weight: 600; margin-top: 6px; }
  table { border-collapse: collapse; background: #fff; }
  th, td { border: 1px solid #e5e7eb; padding: 8px 12px; font-size: 13px; white-space: nowrap; text-align: left; }
  th { background: #f9fafb; }
  .toolbar { display: flex; gap: 8px; margin-bottom: 12px; }
  button { padding: 6px 12px; border: 1px solid #d1d5db; background: #fff; border-radius: 6px; cursor: pointer; }
  .primary { background: #2563eb; border-color: #2563eb; color: #fff; }
  .overlay-mask { position: absolute; left: 120px; top: 180px; width: 260px; height: 90px; background: rgba(220, 38, 38, .85); color: #fff; padding: 8px; border-radius: 6px; z-index: 50; }
  .under-content { position: absolute; left: 200px; top: 210px; width: 260px; height: 90px; background: #93c5fd; padding: 8px; border-radius: 6px; }
  .login-wrap { max-width: 360px; margin: 80px auto; background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 24px; }
  .login-wrap input { width: 100%; padding: 9px 10px; margin: 6px 0 14px; border: 1px solid #d1d5db; border-radius: 6px; }
  .hint { font-size: 12px; color: #6b7280; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #eef2ff; color: #3730a3; font-size: 12px; }
  .layout-banner { background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 8px; padding: 0 16px; color: #3730a3; font-size: 14px; margin-bottom: 16px; }
</style>${extraHead}</head>
<body>
<header>
  <span class="logo">DEMO ERP</span>
  <nav>
    <a href="/dashboard">仪表盘</a>
    <a href="/orders">订单</a>
    <a href="/reports">报表</a>
    <a href="/settings">设置</a>
  </nav>
  <span style="margin-left:auto;font-size:12px;color:#94a3b8">demo / demo123</span>
</header>
<main>${body}</main>
</body></html>`;

/* ------------------------------- 页面定义 ------------------------------- */

const LOGIN_PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>登录 · 演示业务系统</title>
<style>
 body{margin:0;font-family:-apple-system,'Segoe UI','Microsoft YaHei',sans-serif;background:#eef2f7;height:100vh}
 .wrap{max-width:360px;margin:80px auto;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:24px}
 h1{font-size:18px;margin:0 0 4px}
 p{margin:0 0 20px;color:#6b7280;font-size:13px}
 label{font-size:13px;color:#374151}
 input{width:100%;padding:9px 10px;margin:6px 0 14px;border:1px solid #d1d5db;border-radius:6px}
 button{width:100%;padding:10px;border:0;border-radius:6px;background:#2563eb;color:#fff;font-size:14px;cursor:pointer}
 .err{color:#dc2626;font-size:13px;min-height:18px}
</style></head>
<body>
<div class="wrap">
  <h1>演示业务系统</h1>
  <p>测试账号：demo / demo123</p>
  <form id="login-form">
    <label for="username">账号</label>
    <input id="username" name="username" autocomplete="username" value="demo" />
    <label for="password">密码</label>
    <input id="password" name="password" type="password" autocomplete="current-password" value="demo123" />
    <div class="err" id="err"></div>
    <button id="submit" type="submit">登 录</button>
  </form>
</div>
<script>
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('err');
  err.textContent = '';
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username: document.getElementById('username').value,
        password: document.getElementById('password').value,
      }),
    });
    if (!res.ok) { err.textContent = '账号或密码错误'; return; }
    const params = new URLSearchParams(location.search);
    location.href = params.get('redirect') || '/dashboard';
  } catch (e2) { err.textContent = '登录失败：' + e2.message; }
});
</script>
</body></html>`;

const DASHBOARD = LAYOUT('仪表盘', `
<h1>仪表盘 <span class="badge">今日</span></h1>
<div class="cards">
  <div class="card"><div class="k">今日订单</div><div class="v">1,284</div></div>
  <div class="card"><div class="k">销售额</div><div class="v">¥ 86,420</div></div>
  <div class="card"><div class="k">待发货</div><div class="v">37</div></div>
  <div class="card"><div class="k">异常订单</div><div class="v">2</div></div>
</div>
<h2 style="font-size:15px;margin:24px 0 8px">销售趋势</h2>
<!-- 缺陷 2：图片加载失败（404） -->
<img id="trend-chart" src="/img/sales-trend.png" alt="销售趋势图" width="640" height="220"
     style="border:1px dashed #cbd5e1;background:#fff" />
<p class="hint">图表服务异常时会显示空白占位，这是被注入的“图片加载失败”缺陷。</p>
`);

const ORDERS = LAYOUT('订单', `
<h1>订单列表</h1>
<div class="toolbar">
  <button class="primary">新建订单</button>
  <button>导出</button>
  <button>批量发货</button>
</div>
<!-- 缺陷 1：表格总宽 2600px，超出视口导致水平溢出 -->
<table id="orders-table" style="width:2600px">
  <thead><tr>
    <th>订单号</th><th>客户</th><th>商品</th><th>数量</th><th>金额</th>
    <th>状态</th><th>下单时间</th><th>收货地址</th><th>备注</th>
  </tr></thead>
  <tbody id="orders-body"></tbody>
</table>
<script>
const rows = [];
const names = ['张伟','李娜','王强','刘洋','陈静','杨帆','赵敏','周涛'];
for (let i = 1; i <= 18; i++) {
  rows.push('<tr>' +
    '<td>ORD-2026-' + String(1000 + i) + '</td>' +
    '<td>' + names[i % names.length] + '</td>' +
    '<td>工业级传感器 X' + (i % 9 + 1) + '</td>' +
    '<td>' + (i % 5 + 1) + '</td>' +
    '<td>¥ ' + (i * 137).toLocaleString() + '</td>' +
    '<td>' + (i % 3 === 0 ? '待发货' : '已完成') + '</td>' +
    '<td>2026-11-' + String(i % 28 + 1).padStart(2, '0') + ' 10:' + String(i % 60).padStart(2, '0') + '</td>' +
    '<td>浙江省杭州市余杭区未来科技城' + i + '号楼</td>' +
    '<td>—</td></tr>');
}
document.getElementById('orders-body').innerHTML = rows.join('');
</script>
`);

const REPORTS = LAYOUT('报表', `
<h1>报表中心</h1>
<div class="toolbar">
  <button class="primary" id="load-report">加载报表数据</button>
</div>
<div class="card" id="report-box">
  <div class="k">月度汇总</div>
  <div class="v" id="report-value">—</div>
</div>
<!-- 缺陷 3：Console 报错（读取不存在对象的属性） -->
<!-- 缺陷 4：接口 /api/500 返回 500 -->
<script>
console.error('报表初始化失败: TypeError: Cannot read properties of null (reading "value")');
try {
  const cfg = null;
  console.log('报表配置', cfg.value);
} catch (e) {
  console.error('TypeError: Cannot read properties of null (reading "value")');
}
fetch('/api/500').then((r) => r.json()).catch(() => {});
document.getElementById('load-report').addEventListener('click', () => {
  fetch('/api/report').then((r) => r.json()).then((d) => {
    document.getElementById('report-value').textContent = d.total;
  }).catch(() => {});
});
</script>
`);

const SETTINGS = LAYOUT('设置', `
<h1>系统设置</h1>
<div class="card" style="max-width:560px">
  <div class="k">通知邮箱</div>
  <div class="v" style="font-size:14px;font-weight:400;margin-top:8px">ops@example.com</div>
  <p class="hint">本页为“正常页面”对照样本，不应产生任何异常。</p>
</div>
`);

// 缺陷 6：元素遮挡（红色浮层压住蓝色内容区的标题与文字）
const OVERLAP = LAYOUT('遮挡示例', `<h1>推广活动配置</h1>
<div style="position:relative;height:320px">
  <div class="under-content" id="under">限时活动：满 1000 减 100，活动规则详见右侧说明，点击可查看详情。</div>
  <div class="overlay-mask" id="overlay">广告浮层：新用户专享礼包</div>
</div>
<p class="hint">红色浮层覆盖在蓝色内容区之上，属于“元素遮挡”缺陷。</p>
`);

const EMPTY = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>空白页</title></head>
<body style="margin:0;background:#fff"><!-- 缺陷 5：白屏，主体内容为空 --></body></html>`;

/**
 * 视觉基线比对靶页：变体 1/2 在横幅高度、卡片顺序、表格列宽上产生确定性差异，
 * 且不触发任何静态布局规则（无溢出、无遮挡、无破图、无 Console/接口错误）。
 * 切换接口：POST /api/mock/layout {variant:1|2}；当前变体：GET /api/mock/layout。
 */
let layoutVariant = 1;

const LAYOUT_PAGE = () => {
  const v2 = layoutVariant === 2;
  const bannerHeight = v2 ? 168 : 96;
  const cards = v2
    ? [['待发货', '37'], ['销售额', '¥ 86,420'], ['今日订单', '1,284']]
    : [['今日订单', '1,284'], ['销售额', '¥ 86,420'], ['待发货', '37']];
  const cardHtml = cards
    .map(([k, v]) => `<div class="card"><div class="k">${k}</div><div class="v">${v}</div></div>`)
    .join('');
  const cols = v2
    ? '<col style="width:320px"><col style="width:180px"><col>'
    : '<col style="width:180px"><col style="width:320px"><col>';
  return LAYOUT('布局巡检', `
<h1>布局巡检样例 <span class="badge">variant ${v2 ? 2 : 1}</span></h1>
<div class="layout-banner" style="height:${bannerHeight}px;line-height:${bannerHeight}px">季度运营横幅（内容固定，仅高度随变体变化）</div>
<div class="cards">${cardHtml}</div>
<h2 style="font-size:15px;margin:24px 0 8px">区域汇总</h2>
<table class="layout-table" style="width:100%;table-layout:fixed">
  <colgroup>${cols}</colgroup>
  <thead><tr><th>区域</th><th>负责人</th><th>本月订单</th></tr></thead>
  <tbody>
    <tr><td>华东</td><td>张伟</td><td>428</td></tr>
    <tr><td>华南</td><td>李娜</td><td>316</td></tr>
    <tr><td>华北</td><td>王强</td><td>251</td></tr>
    <tr><td>西南</td><td>刘洋</td><td>189</td></tr>
  </tbody>
</table>
<p class="hint">本页只用于视觉基线比对验证，不应触发任何既有静态规则。</p>
`);
};

// 缺陷 8：父容器 overflow:hidden 把超宽元素裁掉（页面不出现横向滚动条，
// 属于“元素超出视口”而非“页面水平溢出”，用于区分 R2 与 R4）
const CLIPPED = LAYOUT('推广位', `
<h1>推广位配置</h1>
<div style="width:100%;overflow:hidden;border:1px solid #e5e7eb;background:#fff">
  <div id="wide-banner" style="width:2200px;height:80px;background:linear-gradient(90deg,#fde68a,#fca5a5);line-height:80px;padding-left:16px">
    超宽横幅（2200px，被父容器裁切）
  </div>
</div>
<p class="hint">容器 overflow:hidden，页面没有横向滚动条，但横幅右侧被裁切不可见。</p>
`);

/* -------------------------------- 服务端 -------------------------------- */

let slowHits = 0;

function parseCookies(req) {
  const raw = req.headers.cookie ?? '';
  return Object.fromEntries(
    raw.split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i), p.slice(i + 1)];
    }),
  );
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function html(res, body, status = 200) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  res.end(body);
}

const PROTECTED = new Set(['/dashboard', '/orders', '/reports', '/settings', '/overlap', '/empty', '/clipped', '/slow', '/layout']);

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  // ---- 接口 ----
  if (pathname === '/api/login' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch { /* ignore */ }
      if (payload.username === 'demo' && payload.password === 'demo123') {
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'set-cookie': 'session=demo-session-token; Path=/; HttpOnly',
        });
        res.end(JSON.stringify({ ok: true }));
      } else {
        json(res, 401, { ok: false, message: '账号或密码错误' });
      }
    });
    return;
  }
  if (pathname === '/api/500') return json(res, 500, { error: 'internal error (injected)' });
  if (pathname === '/api/report') return json(res, 200, { total: 128400 });
  if (pathname === '/api/orders') return json(res, 200, { total: 18 });

  // 视觉比对靶页变体切换（供冒烟脚本使用，不要求登录态）
  if (pathname === '/api/mock/layout') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let payload = {};
        try { payload = JSON.parse(body || '{}'); } catch { /* ignore */ }
        const variant = Number(payload.variant);
        if (variant !== 1 && variant !== 2) return json(res, 400, { error: 'variant 必须为 1 或 2' });
        layoutVariant = variant;
        json(res, 200, { variant: layoutVariant });
      });
      return;
    }
    if (req.method === 'GET') return json(res, 200, { variant: layoutVariant });
    return json(res, 405, { error: 'method not allowed' });
  }

  if (pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }

  // ---- 登录页 / 根路径 ----
  if (pathname === '/' ) {
    res.writeHead(302, { location: parseCookies(req).session ? '/dashboard' : '/login' });
    return res.end();
  }
  if (pathname === '/login') return html(res, LOGIN_PAGE);

  // ---- 受保护页面 ----
  if (PROTECTED.has(pathname) && !parseCookies(req).session) {
    res.writeHead(302, { location: `/login?redirect=${encodeURIComponent(pathname)}` });
    return res.end();
  }

  if (pathname === '/dashboard') return html(res, DASHBOARD);
  if (pathname === '/orders') return html(res, ORDERS);
  if (pathname === '/reports') return html(res, REPORTS);
  if (pathname === '/settings') return html(res, SETTINGS);
  if (pathname === '/overlap') return html(res, OVERLAP);
  if (pathname === '/clipped') return html(res, CLIPPED);
  if (pathname === '/empty') return html(res, EMPTY);
  if (pathname === '/layout') return html(res, LAYOUT_PAGE());

  // 缺陷 7：页面超时（25s 后才响应，明显超过默认 15s 导航超时，保证确定性失败）
  if (pathname === '/slow') {
    slowHits += 1;
    console.log(`[mock] /slow 第 ${slowHits} 次请求，将延迟 25s`);
    setTimeout(() => html(res, LAYOUT('慢页面', '<h1>慢页面（延迟 25s）</h1>')), 25_000);
    return;
  }

  html(res, LAYOUT('404', `<h1>页面不存在</h1><p class="hint">${pathname}</p>`), 404);
});

// 端口占用属启动级错误：明确报错退出，避免静默换端口导致脚本打到别的服务
server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[mock-site] 端口 ${PORT} 已被占用：请释放该端口或通过 MOCK_PORT 指定空闲端口后重试`);
    process.exit(1);
  }
  console.error('[mock-site] 启动失败：', err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`[mock-site] 演示业务系统已启动：http://${HOST}:${PORT}`);
  console.log('[mock-site] 账号 demo / demo123；页面：/dashboard /orders /reports /settings /overlap /empty /slow /layout');
  console.log('[mock-site] 视觉比对变体：GET/POST /api/mock/layout {variant:1|2}');
});
