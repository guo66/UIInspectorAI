/** 在页面内生成稳定的 CSS 路径；多个发现脚本共用，避免三份路径逻辑漂移 */
export const DOM_PATH_FN = `function pathOf(el) {
  if (el.id) return '#' + CSS.escape(el.id);
  var parts = [];
  var node = el;
  while (node && node.nodeType === 1 && node !== document.documentElement && parts.length < 40) {
    var tag = node.tagName.toLowerCase();
    var index = Array.prototype.indexOf.call(node.parentElement.children, node) + 1;
    parts.unshift(tag + ':nth-child(' + index + ')');
    node = node.parentElement;
  }
  return parts.join('>');
}`;
