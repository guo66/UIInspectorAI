#!/usr/bin/env node
// req#1 集成回归聚合脚本（T8 阶段 A 第 1 项）。
// 作用：一次跑通视觉(R9)、接口结构(R11)、点击无响应(R10)、表单提交(R12) 四类核心断言，
//       汇总“命中数 / 零误报数 / 失败项”，并在多轮之间比对签名，用于交付前终跑。
// 约束：地址一律由 SMOKE_BASE / MOCK_BASE 注入，不写死端口；子脚本自建并清理项目。
// 用法：
//   SMOKE_BASE=http://<后端> MOCK_BASE=http://<靶站> node scripts/smoke-req1.mjs [--rounds 3]
//     [--suites visual,api,click,submit] [--out reports/tests/<路径>.json]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根目录：由脚本位置推导（scripts → ..），不依赖当前工作目录 */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPTS_DIR = path.join(REPO_ROOT, 'scripts');

const SUITES = [
  { key: 'visual', name: '视觉基线 R9', script: 'smoke-visual.mjs' },
  { key: 'api', name: '接口结构 R11', script: 'smoke-api-structure.mjs' },
  { key: 'click', name: '点击无响应 R10', script: 'smoke-click.mjs' },
  { key: 'submit', name: '表单提交 R12', script: 'smoke-submit.mjs' },
];

const args = process.argv.slice(2);
const argValue = (flag) => {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
};

const SMOKE_BASE = (process.env.SMOKE_BASE ?? '').trim();
const MOCK_BASE = (process.env.MOCK_BASE ?? '').trim();
if (!SMOKE_BASE || !MOCK_BASE) {
  console.error('✗ 缺少环境变量：SMOKE_BASE（后端）与 MOCK_BASE（靶站）均为必填，脚本无内置默认值');
  console.error('  示例：SMOKE_BASE=http://127.0.0.1:<后端端口> MOCK_BASE=http://127.0.0.1:<靶站端口> node scripts/smoke-req1.mjs');
  process.exit(2);
}

const selectedKeys = (argValue('--suites') ?? SUITES.map((s) => s.key).join(','))
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);
const suites = SUITES.filter((suite) => selectedKeys.includes(suite.key));
if (suites.length === 0) {
  console.error(`✗ --suites 未匹配任何用例，可选：${SUITES.map((s) => s.key).join(',')}`);
  process.exit(2);
}

const rounds = Number(argValue('--rounds') ?? 3);
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 5) {
  console.error('✗ --rounds 需为 1~5 的整数（默认 3）');
  process.exit(2);
}

/** --out 必须落在仓库 reports/ 下（证据不入 Git） */
const outPath = (() => {
  const raw = argValue('--out');
  if (!raw) return null;
  const abs = path.resolve(raw);
  const reportsRoot = path.join(REPO_ROOT, 'reports');
  if (!abs.startsWith(reportsRoot + path.sep)) {
    console.error(`✗ --out 必须位于 <仓库>/reports/ 下（证据不入 Git）：${raw}`);
    process.exit(2);
  }
  return abs;
})();

/** 子脚本单次运行超时（毫秒）：单脚本含多轮巡检，留足余量 */
const CHILD_TIMEOUT_MS = Number(process.env.REQ1_CHILD_TIMEOUT_MS ?? 600_000);

const HIT_PATTERN = /命中|high/;
const ZERO_FP_PATTERN = /零误报|不误报|零[^\s]*缺陷|不回归|零交互/;

function runSuite(suite) {
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [path.join(SCRIPTS_DIR, suite.script)], {
    cwd: REPO_ROOT,
    env: { ...process.env, SMOKE_BASE, MOCK_BASE },
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const lines = output.split(/\r?\n/);
  const passed = lines.filter((line) => /^PASS\s{2}/.test(line));
  const failed = lines.filter((line) => /^FAIL\s{2}/.test(line));
  const summaryLine = lines.find((line) => /^=====\s*\d+\/\d+\s*通过\s*=====/.test(line)) ?? '';
  const summaryMatch = summaryLine.match(/(\d+)\/(\d+)/);
  return {
    key: suite.key,
    name: suite.name,
    script: suite.script,
    durationMs: Date.now() - startedAt,
    exitCode: result.status ?? -1,
    timedOut: Boolean(result.error && String(result.error).includes('ETIMEDOUT')),
    total: summaryMatch ? Number(summaryMatch[2]) : passed.length + failed.length,
    pass: summaryMatch ? Number(summaryMatch[1]) : passed.length,
    fail: failed.length,
    hits: passed.filter((line) => HIT_PATTERN.test(line)).length,
    zeroFalsePositive: passed.filter((line) => ZERO_FP_PATTERN.test(line)).length,
    failedNames: failed.map((line) => line.replace(/^FAIL\s{2}/, '').split(/\s+->\s+/)[0].trim()),
    tail: lines.slice(-3).join(' ').slice(0, 300),
  };
}

const roundResults = [];
for (let round = 1; round <= rounds; round += 1) {
  console.log(`\n===== 第 ${round}/${rounds} 轮 =====`);
  const results = [];
  for (const suite of suites) {
    process.stdout.write(`  → ${suite.name}（${suite.script}）...`);
    const result = runSuite(suite);
    console.log(` ${result.pass}/${result.total}${result.fail ? ` ✗${result.fail}` : ' ✓'} ${Math.round(result.durationMs / 1000)}s`);
    if (result.timedOut) console.log('    注意：子脚本超时被终止');
    results.push(result);
  }
  roundResults.push(results);
}

const signatureOf = (results) =>
  results
    .map((r) => `${r.key}:${r.pass}/${r.total}:${r.fail}:${r.hits}:${r.zeroFalsePositive}`)
    .join('|');

const signatures = roundResults.map(signatureOf);
const identical = signatures.every((sig) => sig === signatures[0]);

const last = roundResults[roundResults.length - 1];
const totals = last.reduce(
  (acc, r) => ({
    total: acc.total + r.total,
    pass: acc.pass + r.pass,
    fail: acc.fail + r.fail,
    hits: acc.hits + r.hits,
    zeroFalsePositive: acc.zeroFalsePositive + r.zeroFalsePositive,
  }),
  { total: 0, pass: 0, fail: 0, hits: 0, zeroFalsePositive: 0 },
);

console.log('\n===== 汇总（末轮） =====');
console.log('用例              断言   通过  失败  命中类  零误报类  耗时');
for (const r of last) {
  console.log(
    `${r.name.padEnd(14)} ${String(r.total).padStart(5)} ${String(r.pass).padStart(5)} `
    + `${String(r.fail).padStart(5)} ${String(r.hits).padStart(6)} ${String(r.zeroFalsePositive).padStart(8)}  ${Math.round(r.durationMs / 1000)}s`,
  );
}
console.log(
  `${'合计'.padEnd(14)} ${String(totals.total).padStart(5)} ${String(totals.pass).padStart(5)} `
  + `${String(totals.fail).padStart(5)} ${String(totals.hits).padStart(6)} ${String(totals.zeroFalsePositive).padStart(8)}`,
);
console.log(`\n签名（${rounds} 轮）：`);
for (const [idx, sig] of signatures.entries()) console.log(`  R${idx + 1}: ${sig}`);
console.log(`签名一致：${identical ? '是' : '否'}`);

const failedSuites = last.filter((r) => r.fail > 0 || r.exitCode !== 0);
if (failedSuites.length > 0) {
  console.log('\n失败项：');
  for (const r of failedSuites) {
    console.log(` - ${r.name}（exit=${r.exitCode}）：${r.failedNames.join(' | ') || r.tail}`);
  }
}

const output = {
  generatedAt: new Date().toISOString(),
  backend: SMOKE_BASE,
  mock: MOCK_BASE,
  rounds,
  suites: suites.map((s) => s.key),
  signatures,
  signatureIdentical: identical,
  totals,
  perSuite: last,
  roundDetails: roundResults,
};
if (outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf8');
  console.log(`JSON 已写入 ${outPath}`);
}

const ok = identical && totals.fail === 0 && last.every((r) => r.exitCode === 0);
console.log(`\n===== ${ok ? '聚合通过' : '聚合未通过'} =====`);
process.exit(ok ? 0 : 1);
