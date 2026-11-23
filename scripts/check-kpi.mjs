// 概览页 KPI 派生函数断言：node scripts/check-kpi.mjs
// 覆盖 apps/web/src/utils/kpi.ts 的日期分组、环比与占比边界（不依赖后端与浏览器）。
import assert from 'node:assert/strict';
import {
  buildSevenDaySummary,
  compareWithPrevious,
  shareOfTotal,
  toLocalDateKey,
} from '../apps/web/src/utils/kpi.ts';

const failures = [];
function test(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.log(`  FAIL ${name}\n       ${error.message}`);
  }
}

// 固定本地时间基准，避免依赖运行时刻
const now = new Date(2026, 10, 23, 10, 0, 0);
const at = (daysAgo, hour = 9) => {
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

console.log('[check-kpi] 近 7 日派生');

test('日期键按本地日期生成', () => {
  assert.equal(toLocalDateKey(at(0)), '2026-11-23');
  assert.equal(toLocalDateKey(at(1)), '2026-11-22');
});

test('非法时间串返回 null', () => {
  assert.equal(toLocalDateKey(null), null);
  assert.equal(toLocalDateKey(''), null);
  assert.equal(toLocalDateKey('not-a-date'), null);
});

test('空列表返回 7 个空桶且对比值为 null', () => {
  const summary = buildSevenDaySummary([], now);
  assert.equal(summary.days.length, 7);
  assert.deepEqual(summary.current, { count: 0, issueCount: 0, highCount: 0 });
  assert.equal(compareWithPrevious(summary.current.count, summary.previous.count), null);
});

test('7 个桶按日期升序且最后一项为今天', () => {
  const summary = buildSevenDaySummary([], now);
  const dates = summary.days.map((day) => day.date);
  assert.deepEqual(dates, [
    '2026-11-17',
    '2026-11-18',
    '2026-11-19',
    '2026-11-20',
    '2026-11-21',
    '2026-11-22',
    '2026-11-23',
  ]);
});

test('近 7 天按日汇总巡检数与异常数', () => {
  const summary = buildSevenDaySummary(
    [
      { startedAt: at(0), issueCount: 7, highCount: 3 },
      { startedAt: at(0, 15), issueCount: 2, highCount: 1 },
      { startedAt: at(2), issueCount: 4, highCount: 2 },
    ],
    now,
  );
  assert.equal(summary.current.count, 3);
  assert.equal(summary.current.issueCount, 13);
  assert.equal(summary.current.highCount, 6);
  const today = summary.days[6];
  assert.deepEqual({ count: today.count, issues: today.issueCount, highs: today.highCount }, { count: 2, issues: 9, highs: 4 });
  assert.equal(summary.days[4].count, 1);
  assert.equal(summary.days[5].count, 0);
});

test('第 8 天归入前 7 天周期，不混入近 7 日', () => {
  const summary = buildSevenDaySummary([{ startedAt: at(7), issueCount: 5, highCount: 2 }], now);
  assert.equal(summary.current.count, 0);
  assert.equal(summary.previous.count, 1);
  assert.equal(summary.previous.issueCount, 5);
  assert.equal(summary.days[0].count, 0);
});

test('第 14 天与更早数据不计入两个周期', () => {
  const summary = buildSevenDaySummary(
    [{ startedAt: at(13), issueCount: 1 }, { startedAt: at(14), issueCount: 1 }],
    now,
  );
  assert.equal(summary.previous.count, 1);
  assert.equal(summary.current.count, 0);
});

test('无效时间与缺失计数的巡检记录被忽略或按 0 计', () => {
  const summary = buildSevenDaySummary(
    [{ startedAt: 'invalid' }, { startedAt: at(0, 8) }, { startedAt: at(1, 8), issueCount: 3 }],
    now,
  );
  assert.equal(summary.current.count, 2);
  assert.equal(summary.current.issueCount, 3);
  assert.equal(summary.current.highCount, 0);
});

console.log('[check-kpi] 环比与占比');

test('前 7 天无数据时不输出对比值', () => {
  assert.equal(compareWithPrevious(5, 0), null);
});

test('环比按四舍五入取整', () => {
  assert.equal(compareWithPrevious(3, 2), 50);
  assert.equal(compareWithPrevious(1, 4), -75);
  assert.equal(compareWithPrevious(2, 3), -33);
  assert.equal(compareWithPrevious(0, 2), -100);
});

test('占比分母为 0 时返回 null', () => {
  assert.equal(shareOfTotal(0, 0), null);
  assert.equal(shareOfTotal(3, 12), 25);
  assert.equal(shareOfTotal(14, 14), 100);
  assert.equal(shareOfTotal(1, 3), 33);
});

if (failures.length > 0) {
  console.error(`\n[check-kpi] ${failures.length} 条断言失败`);
  process.exit(1);
}
console.log('\n[check-kpi] 全部断言通过');
