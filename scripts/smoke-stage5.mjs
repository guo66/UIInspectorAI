// 阶段 5 验收：统计 / 报告聚合 / 报告导出
const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3001';

const results = [];
const check = (name, cond, extra) => {
  results.push({ name, pass: Boolean(cond) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  -> ' + JSON.stringify(extra) : ''}`);
};

async function req(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  return { status: res.status, json, text, headers: res.headers };
}

// ---------- 1. 概览统计 ----------
const stats = await req('GET', '/api/stats/overview');
const s = stats.json?.data;
check('概览接口可用', stats.status === 200 && Boolean(s));
check('四项指标均为数字', ['projectCount', 'inspectionCount', 'issueCount', 'highIssueCount'].every((k) => typeof s?.[k] === 'number'), {
  projectCount: s?.projectCount,
  inspectionCount: s?.inspectionCount,
  issueCount: s?.issueCount,
  highIssueCount: s?.highIssueCount,
});
check('最近巡检最多 5 条', Array.isArray(s?.recentInspections) && s.recentInspections.length <= 5, s?.recentInspections?.length);
check('严重度分布含三档', s?.severityDistribution?.length === 3, s?.severityDistribution);
check('高危数不超过异常总数', s?.highIssueCount <= s?.issueCount);

// ---------- 2. 挑一次有异常的巡检做报告 ----------
const inspections = (await req('GET', '/api/inspections?limit=50')).json?.data ?? [];
const target = inspections.find((i) => i.issueCount > 0);
check('存在可导出的巡检记录', Boolean(target), target?.id);

const report = await req('GET', `/api/inspections/${target.id}/report`);
const r = report.json?.data;
check('报告接口可用', report.status === 200 && Boolean(r));
check('报告含巡检概览', Boolean(r?.inspection?.id === target.id));
check('报告含页面结果', Array.isArray(r?.pages) && r.pages.length > 0, r?.pages?.length);
check('报告含异常明细', Array.isArray(r?.issues) && r.issues.length === target.issueCount, {
  issues: r?.issues?.length,
  expected: target.issueCount,
});
check('异常总数与统计一致', r?.summary?.totalIssues === r?.issues?.length);
check('按严重度统计相加等于总数', r?.summary?.bySeverity?.reduce((a, b) => a + b.count, 0) === r?.summary?.totalIssues, r?.summary?.bySeverity);
check('按类型统计相加等于总数', r?.summary?.byType?.reduce((a, b) => a + b.count, 0) === r?.summary?.totalIssues, r?.summary?.byType);
check('按页面统计相加等于总数', r?.summary?.byPage?.reduce((a, b) => a + b.count, 0) === r?.summary?.totalIssues, r?.summary?.byPage?.length);
check('含 AI 诊断覆盖统计', typeof r?.summary?.diagnosedCount === 'number', {
  diagnosed: r?.summary?.diagnosedCount,
  failed: r?.summary?.aiFailedCount,
});
check('报告含生成时间', Boolean(r?.generatedAt));

// ---------- 3. 报告导出 ----------
const exported = await req('GET', `/api/inspections/${target.id}/report/export`);
check('导出接口返回 200', exported.status === 200, exported.status);
check('导出带下载文件名', (exported.headers.get('content-disposition') ?? '').includes('attachment'), exported.headers.get('content-disposition'));
const parsed = JSON.parse(exported.text);
check('导出内容为完整 JSON 报告', parsed?.meta?.platform === 'UI Inspector AI' && parsed?.inspection?.id === target.id && Array.isArray(parsed?.issues), {
  issues: parsed?.issues?.length,
  pages: parsed?.pages?.length,
});

// ---------- 4. 异常详情含 console/network 证据（前端抽屉数据源） ----------
const issue = r.issues[0];
const issueDetail = await req('GET', `/api/issues/${issue.id}`);
const pageRaw = await req('GET', `/api/pages/${issueDetail.json.data.pageResultId}`);
check('异常详情可回溯页面原始采集', pageRaw.status === 200, pageRaw.status);
check('页面原始数据含 console/network 数组', Array.isArray(pageRaw.json?.data?.consoleLog) && Array.isArray(pageRaw.json?.data?.networkLog));

const failed = results.filter((x) => !x.pass);
console.log(`\n===== ${results.length - failed.length}/${results.length} 通过 =====`);
if (failed.length) {
  console.log('失败项：');
  for (const f of failed) console.log(' -', f.name);
  process.exit(1);
}
