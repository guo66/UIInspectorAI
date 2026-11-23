// 令牌对比度实测：node scripts/check-contrast.mjs [--css <styles.css 路径>]
// 从 apps/web/src/styles.css 的 :root 读取令牌（解析 var() 引用），按 WCAG 2.1 相对亮度公式计算实测对比度。
// 判定标准：正文与辅助文字 ≥ 4.5:1；控件边界 ≥ 3:1。禁用态与纯装饰分隔线只记录不判定。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const cssArgIndex = args.indexOf('--css');
const cssPath = cssArgIndex >= 0 && args[cssArgIndex + 1]
  ? path.resolve(args[cssArgIndex + 1])
  : path.join(repoRoot, 'apps/web/src/styles.css');

if (!fs.existsSync(cssPath)) {
  console.error(`[check-contrast] 找不到样式文件：${cssPath}`);
  process.exit(1);
}

const css = fs.readFileSync(cssPath, 'utf8');
const tokens = new Map();
for (const match of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
  const [, name, rawValue] = match;
  if (!tokens.has(name)) tokens.set(name, rawValue.trim());
}

/** 解析 var() 引用，返回最终色值字符串 */
function resolve(name, depth = 0) {
  if (depth > 10) throw new Error(`令牌循环引用：${name}`);
  const value = tokens.get(name);
  if (value === undefined) throw new Error(`未定义令牌：${name}`);
  const varMatch = value.match(/^var\((--[a-z0-9-]+)\)$/i);
  if (varMatch) return resolve(varMatch[1], depth + 1);
  return value;
}

function toRgb(value) {
  const hex = value.trim();
  const hexMatch = hex.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    let digits = hexMatch[1];
    if (digits.length === 3) digits = digits.split('').map((c) => c + c).join('');
    return [0, 2, 4].map((index) => parseInt(digits.slice(index, index + 2), 16));
  }
  const rgbMatch = hex.match(/^rgba?\(([^)]+)\)$/i);
  if (rgbMatch) {
    return rgbMatch[1].split(',').slice(0, 3).map((part) => Number(part.trim()));
  }
  throw new Error(`无法解析色值：${value}`);
}

function relativeLuminance([r, g, b]) {
  const channel = (value) => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground, background) {
  const a = relativeLuminance(toRgb(foreground));
  const b = relativeLuminance(toRgb(background));
  const [light, dark] = a > b ? [a, b] : [b, a];
  return (light + 0.05) / (dark + 0.05);
}

/** [前景, 背景, 用途, 判定阈值]；阈值 null 表示只记录不判定 */
const cases = [
  ['--uiai-text', '--uiai-surface', '正文标题与数值 / 卡片底色', 4.5],
  ['--uiai-text-2', '--uiai-surface', '次级文字 / 卡片底色', 4.5],
  ['--uiai-text-3', '--uiai-surface', '辅助说明与表头 / 卡片底色', 4.5],
  ['--uiai-text-3', '--uiai-bg', '辅助说明 / 页面底色', 4.5],
  ['--uiai-text-3', '--uiai-surface-subtle', '表头文字 / 表头底色', 4.5],
  ['--uiai-primary', '--uiai-surface', '链接与主色文字 / 卡片底色', 4.5],
  ['--uiai-primary', '--uiai-primary-subtle', '选中菜单文字 / 选中底色', 4.5],
  ['--uiai-surface', '--uiai-primary', '主按钮文字 / 主色底', 4.5],
  ['--uiai-surface', '--uiai-primary-hover', '主按钮文字 / 悬停底色', 4.5],
  ['--uiai-success', '--uiai-success-bg', '成功标签文字 / 标签底色', 4.5],
  ['--uiai-warning', '--uiai-warning-bg', '警告标签文字 / 标签底色', 4.5],
  ['--uiai-danger', '--uiai-danger-bg', '危险标签文字 / 标签底色', 4.5],
  ['--uiai-info', '--uiai-info-bg', '中性标签文字 / 标签底色', 4.5],
  ['--uiai-text-2', '--uiai-row-hover', '表格内容 / 行悬停底色', 4.5],
  ['--uiai-border-control', '--uiai-surface', '输入与选择控件边界 / 卡片底色', 3],
  ['--uiai-border', '--uiai-surface', '卡片边界 / 卡片底色', null],
  ['--uiai-border', '--uiai-bg', '卡片边界 / 页面底色', null],
  ['--uiai-chart-high', '--uiai-surface', '图表高危扇区 / 卡片底色（配图例文字与计数）', null],
  ['--uiai-chart-medium', '--uiai-surface', '图表中危扇区 / 卡片底色（配图例文字与计数）', null],
  ['--uiai-chart-low', '--uiai-surface', '图表低危扇区 / 卡片底色（配图例文字与计数）', null],
  ['--uiai-text-disabled', '--uiai-surface', '禁用文字（仅禁用态）', null],
];

console.log(`[check-contrast] 样式文件：${path.relative(repoRoot, cssPath)}`);
console.log(`[check-contrast] 方法：WCAG 2.1 相对亮度，ratio = (L1 + 0.05) / (L2 + 0.05)`);
console.log('');
console.log('| 组合 | 前景 | 背景 | 实测 | 阈值 | 结果 |');
console.log('| --- | --- | --- | --- | --- | --- |');

const failures = [];
for (const [fgToken, bgToken, usage, threshold] of cases) {
  const fg = resolve(fgToken);
  const bg = resolve(bgToken);
  const ratio = contrast(fg, bg);
  const rounded = ratio.toFixed(2);
  const verdict = threshold === null ? '记录' : ratio >= threshold ? '通过' : '不通过';
  if (verdict === '不通过') failures.push({ usage, ratio: rounded, threshold });
  console.log(`| ${usage} | \`${fgToken}\` ${fg} | \`${bgToken}\` ${bg} | ${rounded}:1 | ${threshold === null ? '—' : `${threshold}:1`} | ${verdict} |`);
}

console.log('');
if (failures.length > 0) {
  console.error(`[check-contrast] ${failures.length} 项未达标`);
  for (const item of failures) console.error(`  - ${item.usage}：${item.ratio}:1 < ${item.threshold}:1`);
  process.exit(1);
}
console.log('[check-contrast] 全部判定项达标');
