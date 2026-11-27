// 图片失败规则夹具：占位槽位、默认图兜底、隐藏图片不计入破图，仅真实可见的失败图片上报。
// 运行：node scripts/check-image-rules.mjs（Node >= 22.6，依赖内置类型擦除加载 browser-collector）
import { chromium } from 'playwright';
import { collectDomSummary } from '../packages/browser-collector/src/index.ts';

const INVALID = 'data:image/png;base64,INVALID';
const PLACEHOLDER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const FIXTURE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
  <img id="visible-broken" src="${INVALID}" alt="活动海报">
  <img id="empty-src" src="">
  <img id="no-src" width="94" height="94">
  <div style="display:none"><img id="hidden-broken" src="${INVALID}"></div>
  <img id="fallback" src="${INVALID}" onerror="this.src='${PLACEHOLDER}'">
  <img id="about-blank" src="about:blank">
</body></html>`;

const results = [];
const check = (name, pass, extra) => {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${extra === undefined ? '' : `  -> ${JSON.stringify(extra)}`}`);
};

const channel = process.env.BROWSER_CHANNEL || 'msedge';
const browser = await chromium.launch({ channel, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.setContent(FIXTURE);
  // 等待 onerror 兜底把默认图替换并加载完成
  await page.waitForTimeout(300);

  const summary = await page.evaluate(collectDomSummary);
  const broken = summary.brokenImages;
  console.log('brokenImages:', JSON.stringify(broken));

  check('仅真实可见的失败图片上报', broken.length === 1 && broken[0] === INVALID, broken);
  check('未指定 src 的占位槽位不报', !broken.some((src) => src === '' || src.startsWith('about:blank')));
  check('隐藏容器内的失败图片不报', broken.filter((src) => src === INVALID).length === 1);
  check('onerror 换默认图后不报', !broken.some((src) => src.startsWith('data:image/gif')));
} finally {
  await browser.close();
}

const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exitCode = failed.length === 0 ? 0 : 1;
