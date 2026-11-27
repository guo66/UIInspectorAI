// 失败类型归类夹具：覆盖采集/登录/白名单/浏览器关闭等真实错误文案，无需服务。
// 运行：node scripts/check-failure-types.mjs（Node >= 22.6，依赖内置类型擦除加载 TS 工具函数）
import { classifyFailure } from '../apps/web/src/utils/failure.ts';

const CASES = [
  ['page.goto: Timeout 15000ms exceeded.', 'timeout'],
  ['自动登录失败：登录过程异常：page.waitForSelector: Timeout 15000ms exceeded.', 'login'],
  ['SESSION_EXPIRED：登录态在队列中等待过久，请重新导入', 'login'],
  ['page.goto: net::ERR_CONNECTION_REFUSED at https://example.com/', 'network'],
  ['page.goto: net::ERR_NAME_NOT_RESOLVED at https://example.com/', 'network'],
  ['页面「首页」的主机不在白名单内：10.0.0.1（请配置 ALLOWED_HOSTS）', 'blocked'],
  ['Target page, context or browser has been closed', 'browser'],
  ['', 'unknown'],
  [null, 'unknown'],
];

const results = CASES.map(([error, expected]) => {
  const actual = classifyFailure(error).type;
  const pass = actual === expected;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${expected}  <-  ${JSON.stringify(error)}  (实际 ${actual})`);
  return pass;
});

const failed = results.filter((pass) => !pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed === 0 ? 0 : 1;
