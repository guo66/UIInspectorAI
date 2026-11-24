#!/usr/bin/env node
// req#1 集成回归聚合脚本（T8 阶段 A 第 1 项）。
// 作用：一次跑通视觉(R9)、接口结构(R11)、点击无响应(R10)、表单提交(R12) 四类核心断言，
//       汇总“命中数 / 零误报数 / 失败项”，并在多轮之间比对签名，用于交付前终跑。
// 约束：地址一律由 SMOKE_BASE / MOCK_BASE 注入，不写死端口；子脚本自建并清理项目。
// 证据粒度（设计 §7 第 8 条验收门）：失败断言的断言名与实际值/期望值一并保留（failures[].detail），
//       不再只留断言名——只留名字按“证据缺失”处理，不得据此推断失败原因。
// 故障分类（同门）：每轮开跑前探活后端 /api/health（并顺带探活靶站）并写入 JSON；探活失败、
//       或子脚本极短（默认 <5s）非零退出，判「环境阻断」（blocked），不计入“多轮签名一致”的分母，
//       须整轮重跑并保留记录。后端健康时「页面有、断言大面积失败」按真失败记，不重试、不标“含重试”。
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
/** 非零退出且耗时低于该阈值视为「极短退出」，判环境阻断而非断言失败 */
const BLOCKED_EXIT_MS = Number(process.env.REQ1_BLOCKED_EXIT_MS ?? 5_000);
/** 探活超时（毫秒）；探活允许重试，避免巡检收尾瞬间的短暂拥塞被误判为环境阻断 */
const PROBE_TIMEOUT_MS = Number(process.env.REQ1_PROBE_TIMEOUT_MS ?? 5_000);
/** 探活尝试次数（含首次） */
const PROBE_ATTEMPTS = Number(process.env.REQ1_PROBE_ATTEMPTS ?? 3);

const HIT_PATTERN = /命中|high/;
const ZERO_FP_PATTERN = /零误报|不误报|零[^\s]*缺陷|不回归|零交互/;

/** 探活：逐次记录尝试（attemptLog），成功时也保留首跳失败的错误码与耗时；失败重试 PROBE_ATTEMPTS 次再判 */
async function probe(label, url, attempts = PROBE_ATTEMPTS) {
  const attemptLog = [];
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const startedAt = Date.now();
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
      attemptLog.push({ attempt, ok: res.ok, status: res.status, latencyMs: Date.now() - startedAt });
      return {
        label,
        url,
        ok: res.ok,
        status: res.status,
        latencyMs: Date.now() - startedAt,
        attempts: attempt,
        attemptLog,
      };
    } catch (err) {
      attemptLog.push({
        attempt,
        ok: false,
        status: 0,
        error: String(err?.cause?.code ?? err?.name ?? err),
        latencyMs: Date.now() - startedAt,
      });
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
  }
  const last = attemptLog[attemptLog.length - 1] ?? {};
  return {
    label,
    url,
    ok: false,
    status: 0,
    error: last.error,
    latencyMs: last.latencyMs ?? 0,
    attempts: attemptLog.length,
    attemptLog,
  };
}

/** 探活结果的单行描述：发生过重试时把首跳失败原因一并写出（门要求标注依赖重试的轮次） */
function describeProbe(result) {
  const tries = result.attemptLog ?? [];
  const first = tries[0];
  if (tries.length > 1 && first) {
    const head = `首跳失败(${first.error ?? first.status})`;
    return `${result.ok ? `ok(${result.status})` : `失败(${result.status || result.error})`}，${head}，重试 ${tries.length - 1} 次后${result.ok ? '成功' : '仍失败'}`;
  }
  return result.ok ? `ok(${result.status})` : `失败(${result.status || result.error})`;
}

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
  // 失败行格式：`FAIL  <断言名>  -> <实际值 JSON>`；detail 保留 `->` 之后的全部内容，
  // 缺失时回落到整行，保证每条失败都有可判读的实际值（门要求：不得只留断言名）
  const failures = failed.map((line) => {
    const body = line.replace(/^FAIL\s{2}/, '');
    const parts = body.split(/\s+->\s+/);
    return { name: parts[0].trim(), detail: parts.length > 1 ? parts.slice(1).join(' -> ') : body.trim() };
  });
  // 环境无效轮：子脚本以 exit 3 声明“本轮页面缺失/0 页面”，不算断言失败，由聚合判为无效轮
  const exitCode = result.status ?? -1;
  const envBlockedLine = lines.find((line) => line.startsWith('[env-blocked]')) ?? '';
  const pageCountMatch = envBlockedLine.match(/返回 (\d+) 页(?:面)?/) ?? envBlockedLine.match(/本轮共 (\d+) 页/);
  return {
    key: suite.key,
    name: suite.name,
    script: suite.script,
    durationMs: Date.now() - startedAt,
    exitCode,
    timedOut: Boolean(result.error && String(result.error).includes('ETIMEDOUT')),
    /** exit 3 = 子脚本声明本轮环境无效（语义单一，见各子脚本 EnvBlocked） */
    invalid: exitCode === 3,
    invalidReason: envBlockedLine.replace(/^\[env-blocked\]\s*/, ''),
    invalidPageCount: pageCountMatch ? Number(pageCountMatch[1]) : null,
    total: summaryMatch ? Number(summaryMatch[2]) : passed.length + failed.length,
    pass: summaryMatch ? Number(summaryMatch[1]) : passed.length,
    fail: failed.length,
    hits: passed.filter((line) => HIT_PATTERN.test(line)).length,
    zeroFalsePositive: passed.filter((line) => ZERO_FP_PATTERN.test(line)).length,
    /** 失败断言名（兼容旧读法） */
    failedNames: failures.map((item) => item.name),
    /** 失败断言名 + 实际值/期望值（证据粒度要求） */
    failures,
    tail: lines.slice(-3).join(' ').slice(0, 300),
    /** 子脚本原始输出（仅在判定为无效轮时落盘，供后续定性） */
    rawOutput: output,
  };
}

/** 每轮读取 /api/health 的 AI 环境，写进 JSON 以便自证「AI 关闭 / AI mock」（product-02 1020）
 *  与 probe() 同样重试：长跑中连接复用会偶发 stale socket（首跳 fetch failed），
 *  单次读取失败会把 aiEnv 写成 null 并让“自证”落空。 */
async function readAiEnv(attempts = PROBE_ATTEMPTS) {
  const attemptLog = [];
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const res = await fetch(`${SMOKE_BASE}/api/health`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      const json = await res.json();
      attemptLog.push({ attempt, status: res.status, ok: res.ok });
      return {
        enabled: Boolean(json?.data?.ai?.enabled),
        provider: json?.data?.ai?.provider ?? null,
        status: res.status,
        attempts: attempt,
        attemptLog,
      };
    } catch (err) {
      attemptLog.push({
        attempt,
        status: 0,
        ok: false,
        error: String(err?.cause?.code ?? err?.name ?? err),
      });
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
  }
  const last = attemptLog[attemptLog.length - 1] ?? {};
  return { enabled: null, provider: null, status: 0, error: last.error, attempts, attemptLog };
}

const roundResults = [];
for (let round = 1; round <= rounds; round += 1) {
  console.log(`\n===== 第 ${round}/${rounds} 轮 =====`);
  const health = await probe('backend', `${SMOKE_BASE}/api/health`);
  const mockHealth = await probe('mock', `${MOCK_BASE}/api/mock/layout`);
  console.log(`  探活 后端=${describeProbe(health)} 靶站=${describeProbe(mockHealth)}`);
  if (!health.ok) console.log('  ⚠ 后端探活失败：本轮按「环境阻断」记录，不计入签名分母');
  const results = [];
  for (const suite of suites) {
    process.stdout.write(`  → ${suite.name}（${suite.script}）...`);
    const result = runSuite(suite);
    console.log(` ${result.pass}/${result.total}${result.fail ? ` ✗${result.fail}` : ' ✓'} ${Math.round(result.durationMs / 1000)}s`);
    if (result.timedOut) console.log('    注意：子脚本超时被终止');
    for (const failure of result.failures) console.log(`    FAIL ${failure.name}  -> ${failure.detail}`);
    results.push(result);
  }
  // 阻断判定：探活失败；或某套件非零退出且耗时极短（进程/端口层面的整体崩塌，而非断言失败）
  const shortExits = results.filter((r) => r.exitCode !== 0 && r.durationMs < BLOCKED_EXIT_MS && !r.invalid);
  const blocked = !health.ok || shortExits.length > 0;
  // 无效轮：子脚本以 exit 3 声明本轮环境无效（如 0 页面）。与「阻断」分开登记，二者都不计入签名分母
  const invalidSuites = results.filter((r) => r.invalid);
  const invalid = invalidSuites.length > 0;
  let blockReason = '';
  if (blocked) {
    blockReason = !health.ok
      ? `后端探活失败（${health.status || health.error}）`
      : `极短退出（${shortExits.map((r) => `${r.script} exit=${r.exitCode} ${r.durationMs}ms`).join(', ')}）`;
    console.log(`  ⚠ 本轮判为「环境阻断」：${blockReason}；需整轮重跑，记录保留`);
  }
  if (invalid) {
    const detailText = invalidSuites
      .map((r) => `${r.script}: ${r.invalidReason || 'exit=3'}（pageCount=${r.invalidPageCount ?? '未知'}，${r.durationMs}ms）`)
      .join('；');
    console.log(`  ⚠ 本轮判为「无效轮」：${detailText}；不计入签名分母，单独登记`);
  }
  const aiEnv = await readAiEnv();
  roundResults.push({ round, health, mockHealth, aiEnv, suites: results, blocked, blockReason, invalid, invalidSuites });
}

const signatureOf = (results) =>
  results
    .map((r) => `${r.key}:${r.pass}/${r.total}:${r.fail}:${r.hits}:${r.zeroFalsePositive}`)
    .join('|');

const usableRounds = roundResults.filter((r) => !r.blocked && !r.invalid);
const blockedRounds = roundResults.filter((r) => r.blocked);
const invalidRounds = roundResults.filter((r) => r.invalid);
const signatures = usableRounds.map((r) => signatureOf(r.suites));
const identical = signatures.length > 0 && signatures.every((sig) => sig === signatures[0]);
// 签名结论门槛（product-02 985 约束 3）：有效轮 <3 时不得声称“3 轮签名一致”
const signatureComparable = usableRounds.length >= 3;
const signatureClaim = signatureComparable
  ? (identical ? '3 轮签名一致' : '签名不一致')
  : `有效轮 ${usableRounds.length}（<3），签名未取到`;

const last = (usableRounds[usableRounds.length - 1] ?? roundResults[roundResults.length - 1]).suites;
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
console.log(`\n签名（有效轮 ${usableRounds.length}/${rounds} 轮；阻断轮 ${blockedRounds.length} 轮、无效轮 ${invalidRounds.length} 轮不计入）：`);
for (const [idx, sig] of signatures.entries()) console.log(`  R${usableRounds[idx].round}: ${sig}`);
for (const r of blockedRounds) console.log(`  R${r.round}: 环境阻断（${r.blockReason}，不计入签名）`);
for (const r of invalidRounds) {
  const text = (r.invalidSuites ?? []).map((s) => `${s.script}: ${s.invalidReason || 'exit=3'}`).join('；');
  console.log(`  R${r.round}: 无效轮（${text}，不计入签名）`);
}
console.log(`签名一致：${signatureComparable ? (identical ? '是' : '否') : '不适用（有效轮 <3，未达签名可比轮数门槛）'}`);
console.log(`签名判定：${signatureClaim}`);

const failedSuites = last.filter((r) => (r.fail > 0 || (r.exitCode !== 0 && !r.invalid)));
if (failedSuites.length > 0) {
  console.log('\n失败项：');
  for (const r of failedSuites) {
    console.log(` - ${r.name}（exit=${r.exitCode}）：${r.failedNames.join(' | ') || r.tail}`);
    for (const failure of r.failures) console.log(`   实际值：${failure.name}  -> ${failure.detail}`);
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
  /** 有效轮 <3 时不得声称“3 轮签名一致”（product-02 985 约束 3） */
  signatureComparable,
  signatureClaim,
  usableRounds: usableRounds.map((r) => r.round),
  blockedRounds: blockedRounds.map((r) => ({
    round: r.round,
    reason: r.blockReason || (!r.health.ok ? `health:${r.health.status || r.health.error}` : 'short-exit'),
    health: { status: r.health.status, ok: r.health.ok },
    mockHealth: { status: r.mockHealth?.status, ok: r.mockHealth?.ok },
    aiEnv: r.aiEnv ?? null,
    durationMs: (r.suites ?? []).reduce((sum, s) => sum + (s.durationMs ?? 0), 0),
  })),
  /** 无效轮：子脚本以 exit 3 声明环境无效（如 0 页面）；不计入签名分母，单独登记频次与证据位置 */
  invalidRounds: invalidRounds.map((r) => {
    const suitesInvalid = (r.invalidSuites ?? []).map((s) => {
      const logPath = outPath ? `${outPath}.round${r.round}.${s.key}.log` : null;
      if (logPath) {
        try {
          fs.writeFileSync(logPath, s.rawOutput ?? '', 'utf8');
        } catch (err) {
          console.log(`WARN  无效轮日志写入失败：${err?.message}`);
        }
      }
      return {
        suite: s.key,
        script: s.script,
        reason: s.invalidReason || 'exit=3',
        pageCount: s.invalidPageCount,
        durationMs: s.durationMs,
        logPath,
      };
    });
    return {
      round: r.round,
      aiEnv: r.aiEnv ?? null,
      health: { status: r.health.status, ok: r.health.ok },
      suites: suitesInvalid,
    };
  }),
  totals,
  perSuite: last.map(({ rawOutput, ...rest }) => rest),
  roundDetails: roundResults.map((r) => ({
    ...r,
    suites: (r.suites ?? []).map(({ rawOutput, ...rest }) => rest),
    invalidSuites: undefined,
  })),
};
if (outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf8');
  console.log(`JSON 已写入 ${outPath}`);
}

const ok = identical
  && signatureComparable
  && blockedRounds.length === 0
  && invalidRounds.length === 0
  && usableRounds.length === rounds
  && totals.fail === 0
  && last.every((r) => r.exitCode === 0);
if (invalidRounds.length > 0) {
  console.log(`\n注意：本轮存在 ${invalidRounds.length} 个无效轮（环境原因，非断言失败），有效轮 ${usableRounds.length}/${rounds}；`
    + '按门槛不得声称签名一致，需重跑或按无效轮登记。');
}
console.log(`\n===== ${ok ? '聚合通过' : '聚合未通过'} =====`);
// 末行必须用 exitCode 让事件循环自然收尾：直接 process.exit() 在“存在无效轮/阻断轮”的
// 退出路径上会与仍在刷新 stdout 的 libuv 句柄竞争，Windows 下触发
// `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)`，退出码变成 127/9 而非 1。
process.exitCode = ok ? 0 : 1;
