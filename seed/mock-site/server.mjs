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

// req#1 T5：交互巡检靶页 —— 正常反馈 / 禁用态 / 无响应 / 网络信号 / 路由跳转 / 危险文案
const NO_RESPONSE_PAGE = LAYOUT('交互响应检测', `
<h1>交互响应检测</h1>
<div class="card" style="max-width:680px">
  <p class="hint">本页供交互巡检使用：正常按钮应有可见反馈或请求，无监听器的按钮应被判为点击无响应。</p>
  <div class="toolbar" style="flex-wrap:wrap">
    <button id="btn-save" class="primary">保存</button>
    <button id="btn-disabled" disabled>提交审核</button>
    <button id="btn-dead">立即处理</button>
    <button id="btn-network">刷新统计</button>
    <button id="btn-route">前往设置</button>
    <button id="btn-danger-text">删除订单</button>
  </div>
  <div id="no-response-feedback" class="hint" role="status"></div>
</div>
<script>
  document.getElementById('btn-save').addEventListener('click', function () {
    document.getElementById('no-response-feedback').textContent = '已保存 ' + new Date().toLocaleTimeString();
  });
  document.getElementById('btn-network').addEventListener('click', function () {
    fetch('/api/orders')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        document.getElementById('no-response-feedback').textContent = '订单数 ' + data.total;
      })
      .catch(function () {
        document.getElementById('no-response-feedback').textContent = '刷新失败';
      });
  });
  document.getElementById('btn-route').addEventListener('click', function () {
    location.href = '/settings';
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

/** 关闭播报区（/p5）的 DOM 写入回执：页面回报 off 区实际文本，供冒烟断言“文案确实写进了 DOM” */
let p5Writes = [];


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

/* -------------------- req#1 T6：表单提交靶页（S1~S4 各一例） -------------------- */
// 正常提交：POST 200 后展示成功反馈（S6 零误报）
const SUBMIT_OK = LAYOUT('提交正常', `
<h1>订单提交 <span class="badge">正常</span></h1>
<form id="submit-form" class="card" style="max-width:520px">
  <div class="k">金额</div>
  <input id="amount" name="amount" value="100" style="width:100%;padding:8px;margin:8px 0 12px;border:1px solid #d1d5db;border-radius:6px" />
  <button id="submit-normal" class="primary" type="submit">提交订单</button>
  <div id="result" role="status" aria-live="polite" style="margin-top:12px;font-size:13px"></div>
</form>
<p class="hint">正常提交页：提交后接口返回 200 并显示“保存成功”，不应产生提交类缺陷。</p>
<script>
document.getElementById('submit-form').addEventListener('submit', function (e) {
  e.preventDefault();
  fetch('/api/submit-ok', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ amount: document.getElementById('amount').value }),
  })
    .then(function (res) { return res.json().catch(function () { return {}; }); })
    .then(function (data) {
      document.getElementById('result').textContent = (data && data.message) || '保存成功';
    })
    .catch(function () { document.getElementById('result').textContent = '保存失败：网络错误'; });
});
</script>
`);

// 提交缺陷：四个按钮分别对应 S1 未发出请求 / S2 请求无响应 / S3 无成功反馈 / S4 错误提示
const SUBMIT_BROKEN = LAYOUT('提交异常', `
<h1>订单提交 <span class="badge">缺陷样本</span></h1>
<p class="hint">提交窗口 5000ms；四个按钮分别对应 S1/S2/S3/S4，其中 S4 属可接受的校验失败反馈（零误报对照）。</p>
<div class="cards">
  <div class="card"><div class="k">S1 未发出请求</div><div style="margin-top:8px"><button id="submit-dead" type="button">提交（无绑定）</button></div></div>
  <div class="card"><div class="k">S2 请求无响应</div><div style="margin-top:8px"><button id="submit-hang" type="button">提交（接口挂起）</button></div></div>
  <div class="card"><div class="k">S3 无成功反馈</div><div style="margin-top:8px"><button id="submit-silent" type="button">提交（静默成功）</button></div></div>
  <div class="card"><div class="k">S4 错误提示</div><div style="margin-top:8px"><button id="submit-error" type="button">提交（校验失败）</button></div></div>
</div>
<div id="result" role="status" aria-live="polite" style="margin-top:12px;font-size:13px"></div>
<script>
document.getElementById('submit-dead').addEventListener('click', function (e) { e.preventDefault(); });
document.getElementById('submit-hang').addEventListener('click', function () {
  fetch('/api/submit-hang', { method: 'POST' })
    .then(function () {})
    .catch(function () {});
});
document.getElementById('submit-silent').addEventListener('click', function () {
  fetch('/api/submit-ok', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(function () {})
    .catch(function () {});
});
document.getElementById('submit-error').addEventListener('click', function () {
  fetch('/api/submit-invalid', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { message: (data && data.message) || '请求被拒绝' };
      });
    })
    .then(function (info) {
      document.getElementById('result').textContent = '提交失败：' + info.message;
    })
    .catch(function () {
      document.getElementById('result').textContent = '提交失败：网络错误，请重试';
    });
});
</script>
`);

/* --------------- req#1 T6 返修靶页：B1/B2/P1 三个回归对照（不报缺陷） --------------- */

// B1 复现（审查 node #76）：成功提交同时存在无关的跨域失败请求，不得判 request-failed
const SUBMIT_NOISE = LAYOUT('提交（带无关失败请求）', `
<h1>订单提交 <span class="badge">噪声对照</span></h1>
<div class="card" style="max-width:520px">
  <div class="k">说明</div>
  <p class="hint">点击提交会 POST 成功并写入反馈，同时发出一条跨域探针请求（必然失败）；该无关失败不得抢占提交判定。</p>
  <div style="margin-top:8px"><button id="submit-noise" class="primary" type="button">提交订单</button></div>
  <div id="result" role="status" aria-live="polite" style="margin-top:12px;font-size:13px"></div>
</div>
<script>
document.getElementById('submit-noise').addEventListener('click', function () {
  // 无关探针：端口 1 不可用（ERR_UNSAFE_PORT），且与提交跨域
  fetch('http://127.0.0.1:1/__probe').catch(function () {});
  fetch('/api/submit-ok', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(function (res) { return res.json().catch(function () { return {}; }); })
    .then(function (data) { document.getElementById('result').textContent = (data && data.message) || '保存成功'; })
    .catch(function () {});
});
</script>
`);

// B2 复现（审查 node #76）：页面预置静态 live 文案，提交只发请求不改 UI，不得判 ok/有反馈
const SUBMIT_STALE = LAYOUT('提交（预置旧提示）', `
<h1>订单提交 <span class="badge">静态提示对照</span></h1>
<div class="card" style="max-width:520px">
  <div class="k" style="margin-top:8px">上次保存成功（旧提示）</div>
  <div id="stale-ok" role="status" aria-live="polite" style="font-size:13px">上次保存成功（旧提示）</div>
  <div style="margin-top:8px"><button id="submit-stale" type="button">提交（静默成功）</button></div>
  <div class="k" style="margin-top:16px">上次提交失败：金额不能为空</div>
  <div id="stale-err" role="status" aria-live="polite" style="font-size:13px">上次提交失败：金额不能为空</div>
  <div style="margin-top:8px"><button id="submit-stale-err" type="button">提交（静默失败）</button></div>
  <p class="hint">两个按钮都不修改任何 live 区域文本；静态旧提示不得算作本次提交的反馈。</p>
</div>
<script>
document.getElementById('submit-stale').addEventListener('click', function () {
  fetch('/api/submit-ok', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(function () {}).catch(function () {});
});
document.getElementById('submit-stale-err').addEventListener('click', function () {
  fetch('/api/submit-invalid', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(function () {}).catch(function () {});
});
</script>
`);

// P1/§9-7 复现：经典整页表单 POST（document 导航、无 xhr）→ unobservable，不产生缺陷
const SUBMIT_NAV = LAYOUT('提交（整页表单）', `
<h1>订单提交 <span class="badge">整页提交</span></h1>
<form method="post" action="/api/submit-nav-ok" class="card" style="max-width:520px">
  <div class="k">说明</div>
  <p class="hint">整页表单 POST：提交后页面跳转，响应与反馈不可观测，不应判为“未发出请求”。</p>
  <div style="margin-top:8px"><button id="submit-nav" class="primary" type="submit">提交订单</button></div>
</form>
`);

// T8/M1 复现：按钮只发同源 GET 且服务端断连 → 无写方法请求，应判 S1 no-request（不得报 request-failed）
const SUBMIT_GET_ABORT = LAYOUT('提交（仅 GET 断连）', `
<h1>提交（仅 GET 断连） <span class="badge">M1</span></h1>
<div class="card" style="max-width:520px">
  <div class="k">说明</div>
  <p class="hint">按钮只发一个同源 GET，服务端直接断连：窗口内没有写方法请求，应判“提交未发出请求”。</p>
  <div style="margin-top:8px"><button id="submit-get-abort" type="button">提交（GET 断连）</button></div>
</div>
<script>
document.getElementById('submit-get-abort').addEventListener('click', function () {
  fetch('/api/abort-get').then(function () {}).catch(function () {});
});
</script>
`);

// T8/M2 复现：写方法 500 后整页跳转 → 已观测写方法响应，导航不得遮蔽判定（不得静默 unobservable）
const SUBMIT_WRITE_NAV = LAYOUT('提交（写请求后跳转）', `
<h1>提交（写请求后跳转） <span class="badge">M2</span></h1>
<div class="card" style="max-width:520px">
  <div class="k">说明</div>
  <p class="hint">POST 返回 500 后整页跳转：导航发生前已收到写方法响应，应按响应定性报缺陷。</p>
  <div style="margin-top:8px"><button id="submit-write-nav" type="button">提交（500 后跳转）</button></div>
</div>
<script>
document.getElementById('submit-write-nav').addEventListener('click', function () {
  fetch('/api/submit-500', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(function () { setTimeout(function () { window.location.href = '/submit-ok'; }, 300); })
    .catch(function () {});
});
</script>
`);

// T8/M3 复现：role=status + aria-live="off" 的反馈区不计入反馈（点击写入成功文案仍应判 no-feedback）。
// 两个按钮分别把成功文案与命中错误关键词的文案写入同一 off 区，并把该区实际 DOM 文本回报给
// /api/mock/p5-text，供冒烟区分“文案被排除”与“文案根本没写”。
const SUBMIT_LIVE_OFF = LAYOUT('提交（关闭播报区）', `
<h1>提交（关闭播报区） <span class="badge">M3</span></h1>
<div class="card" style="max-width:520px">
  <div class="k">说明</div>
  <p class="hint">按钮提交成功后把文案写入带 aria-live="off" 的 role=status 区域：该区域显式关闭播报，其文本变化不得算作可见反馈或显式错误提示。</p>
  <div id="p5-live" role="status" aria-live="off" style="font-size:13px;min-height:18px"></div>
  <div style="margin-top:8px"><button id="p5-submit" type="button">提交（关闭播报区）</button></div>
  <div style="margin-top:8px"><button id="p5-submit-err" type="button">提交（关闭播报区·错误文案）</button></div>
</div>
<script>
function p5Write(text) {
  document.getElementById('p5-live').textContent = text;
  fetch('/api/mock/p5-text', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: document.getElementById('p5-live').textContent }),
  }).catch(function () {});
}
document.getElementById('p5-submit').addEventListener('click', function () {
  fetch('/api/submit-ok', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(function () { p5Write('保存成功'); })
    .catch(function () {});
});
document.getElementById('p5-submit-err').addEventListener('click', function () {
  fetch('/api/submit-ok', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(function () { p5Write('提交失败：请重试'); })
    .catch(function () {});
});
</script>
`);

/* ------------- req#1 T4：接口响应结构缺陷页（每页只触发一类判定） ------------- */

// 缺陷 9：接口结构异常导致主内容区为空（A4 期望字段不符 + R1 白屏联动）
const API_BROKEN = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>订单列表 · 演示业务系统</title>
<style>
 body{margin:0;font-family:-apple-system,'Segoe UI','Microsoft YaHei',sans-serif}
 #app{padding:24px}
</style></head>
<body>
<div id="app"></div>
<script>
(async () => {
  // 正常接口对照：结构正确的 JSON 不应产生接口结构缺陷
  const bust = '?ts=' + Date.now();
  fetch('/api/healthy' + bust, { cache: 'no-store' }).then((r) => r.json()).catch(() => {});
  try {
    const res = await fetch('/api/orders-v2' + bust, { cache: 'no-store' });
    const payload = await res.json();
    // 期望 data.items 为数组；实际 data=null，读取 items 抛错后主内容区保持为空
    document.getElementById('app').innerHTML = payload.data.items
      .map((item) => '<div>' + item.id + '</div>')
      .join('');
  } catch (err) {
    console.error('订单列表渲染失败：' + err.name + ': ' + err.message);
  }
})();
</script>
</body></html>`;

// 缺陷 10：接口返回非法 JSON（A1）
const API_INVALID = LAYOUT('接口 JSON 异常', `
<h1>报表加载</h1>
<p class="hint" id="state">正在加载报表数据…</p>
<script>
fetch('/api/invalid-json?ts=' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then((d) => {
  document.getElementById('state').textContent = '本月合计：' + d.total;
}).catch((e) => {
  document.getElementById('state').textContent = '报表数据加载失败：' + e.name;
});
</script>
`);

// 缺陷 11：接口 200 但响应体为空（A2）
const API_EMPTY_BODY = LAYOUT('接口空响应', `
<h1>月度汇总</h1>
<p class="hint" id="state">正在加载汇总数据…</p>
<script>
fetch('/api/empty?ts=' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then((d) => {
  document.getElementById('state').textContent = '汇总记录：' + d.total;
}).catch((e) => {
  document.getElementById('state').textContent = '汇总数据缺失：' + e.name;
});
</script>
`);

// 缺陷 12：接口 200 返回 HTML 登录页（A3，会话失效）
const API_HTML_BODY = LAYOUT('会话失效', `
<h1>客户档案</h1>
<p class="hint" id="state">正在加载客户数据…</p>
<script>
fetch('/api/session-expired?ts=' + Date.now(), { cache: 'no-store' }).then((r) => r.text()).then((text) => {
  document.getElementById('state').textContent =
    text.includes('登录') ? '登录状态已失效，请重新登录' : '客户数据已加载';
});
</script>
`);

// 缺陷 13：响应体超过读取上限（截断后不参与 JSON 解析与字段断言，用于验证不误报）
const API_LARGE = LAYOUT('大响应接口', `
<h1>导出任务</h1>
<p class="hint" id="state">正在加载导出清单…</p>
<script>
fetch('/api/large-json?ts=' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then((d) => {
  document.getElementById('state').textContent = '导出条目：' + d.big.length;
}).catch((e) => {
  document.getElementById('state').textContent = '导出清单加载失败：' + e.name;
});
</script>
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
  // no-store：靶站响应不缓存，避免 404/500 被浏览器启发式缓存后污染后续轮次
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function html(res, body, status = 200) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

const PROTECTED = new Set([
  '/dashboard', '/orders', '/reports', '/settings', '/overlap', '/empty', '/clipped', '/slow', '/layout',
  '/api-broken', '/api-invalid', '/api-empty-body', '/api-html-body', '/api-large', '/no-response',
  '/submit-ok', '/submit-broken', '/submit-noise', '/submit-stale', '/submit-nav',
  '/submit-get-abort', '/submit-write-nav', '/p5',
]);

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

  // ---- req#1 T4：接口响应结构靶数据 ----
  if (pathname === '/api/orders-v2') return json(res, 200, { data: null });
  if (pathname === '/api/healthy') return json(res, 200, { data: { items: [], total: 0 } });
  if (pathname === '/api/invalid-json') {
    // 声明为 JSON 但内容不可解析（A1）
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return res.end('{"data": [1, 2,,]}');
  }
  if (pathname === '/api/empty') {
    // 200 且响应体为空（A2）
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return res.end();
  }
  if (pathname === '/api/session-expired') {
    // 200 返回 HTML 登录页（A3，典型会话失效）
    return html(res, LOGIN_PAGE);
  }
  if (pathname === '/api/large-json') {
    // 超过 256KB 读取上限的合法 JSON（A1/A4 不应判定）
    return json(res, 200, { big: 'x'.repeat(300 * 1024), total: 1 });
  }

  // ---- req#1 T6：表单提交靶数据 ----
  if (pathname === '/api/submit-ok' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => json(res, 200, { ok: true, message: '保存成功' }));
    return;
  }
  if (pathname === '/api/submit-hang' && req.method === 'POST') {
    // 永不结束响应：模拟提交接口挂起（S2）；60s 后主动销毁，避免连接长期占用
    setTimeout(() => { try { res.destroy(); } catch { /* 已关闭 */ } }, 60_000);
    return;
  }
  if (pathname === '/api/submit-invalid' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => json(res, 400, { ok: false, message: '金额不能为空' }));
    return;
  }
  if (pathname === '/api/submit-nav-ok' && req.method === 'POST') {
    // 整页表单 POST 的落地页（document 导航）：提交结果不可观测
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => html(res, LAYOUT('提交完成', '<h1>提交完成</h1><p class="hint">整页表单提交已完成（本页为导航落地页）。</p>')));
    return;
  }
  if (pathname === '/api/submit-500' && req.method === 'POST') {
    // 写方法 500：用于复现“已观测写响应 + 随后导航”应按响应定性（M2）
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => json(res, 500, { ok: false, message: '服务异常，请稍后重试' }));
    return;
  }
  if (pathname === '/api/abort-get') {
    // 同源 GET 在传输层失败（直接断连）：复现“仅 GET 弱候选”不继承 failure（M1）
    // Connection: close 避免销毁复用中的长连接，拖垮同页其他请求/后续导航
    try {
      res.setHeader('Connection', 'close');
      res.destroy();
    } catch { /* 已关闭 */ }
    return;
  }

  // 关闭播报区（/p5）DOM 写入回执：页面回报 off 区实际文本，供冒烟断言“文案确实写进了 DOM”（不是没写）
  if (pathname === '/api/mock/p5-text') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let payload = {};
        try { payload = JSON.parse(body || '{}'); } catch { /* ignore */ }
        if (payload.reset === true) p5Writes = [];
        else if (typeof payload.text === 'string') {
          p5Writes.push(payload.text);
          if (p5Writes.length > 20) p5Writes.shift();
        }
        json(res, 200, { writes: p5Writes });
      });
      return;
    }
    if (req.method === 'GET') return json(res, 200, { writes: p5Writes });
    return json(res, 405, { error: 'method not allowed' });
  }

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
  if (pathname === '/no-response') return html(res, NO_RESPONSE_PAGE);
  if (pathname === '/overlap') return html(res, OVERLAP);
  if (pathname === '/clipped') return html(res, CLIPPED);
  if (pathname === '/empty') return html(res, EMPTY);
  if (pathname === '/layout') return html(res, LAYOUT_PAGE());
  if (pathname === '/submit-ok') return html(res, SUBMIT_OK);
  if (pathname === '/submit-broken') return html(res, SUBMIT_BROKEN);
  if (pathname === '/submit-noise') return html(res, SUBMIT_NOISE);
  if (pathname === '/submit-stale') return html(res, SUBMIT_STALE);
  if (pathname === '/submit-nav') return html(res, SUBMIT_NAV);
  if (pathname === '/submit-get-abort') return html(res, SUBMIT_GET_ABORT);
  if (pathname === '/submit-write-nav') return html(res, SUBMIT_WRITE_NAV);
  if (pathname === '/p5') return html(res, SUBMIT_LIVE_OFF);
  if (pathname === '/api-broken') return html(res, API_BROKEN);
  if (pathname === '/api-invalid') return html(res, API_INVALID);
  if (pathname === '/api-empty-body') return html(res, API_EMPTY_BODY);
  if (pathname === '/api-html-body') return html(res, API_HTML_BODY);
  if (pathname === '/api-large') return html(res, API_LARGE);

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
  console.log('[mock-site] 账号 demo / demo123；页面：/dashboard /orders /reports /settings /overlap /empty /slow /layout /submit-ok /submit-broken');
  console.log('[mock-site] 视觉比对变体：GET/POST /api/mock/layout {variant:1|2}');
  console.log('[mock-site] 接口结构缺陷页：/api-broken /api-invalid /api-empty-body /api-html-body /api-large');
  console.log('[mock-site] 交互巡检页：/no-response（#btn-save/#btn-disabled/#btn-dead/#btn-network/#btn-route/#btn-danger-text）');
  console.log('[mock-site] 表单提交页：/submit-ok（#submit-normal）、/submit-broken（#submit-dead/#submit-hang/#submit-silent/#submit-error）、/submit-noise（#submit-noise）、/submit-stale（#submit-stale/#submit-stale-err）、/submit-nav（#submit-nav）');
});
