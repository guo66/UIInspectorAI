import { onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * 列表页次要列断点（设计 §8）：1024px 以下隐藏次要列，保留主信息与行操作。
 * 用响应式标志驱动列的 v-if，避免用 CSS 隐藏表格列导致列宽计算错位。
 */
export function useCompactColumns(query = '(max-width: 1023px)') {
  const compact = ref(false);
  let mql: MediaQueryList | null = null;

  const update = () => {
    compact.value = mql?.matches ?? false;
  };

  onMounted(() => {
    mql = window.matchMedia(query);
    update();
    mql.addEventListener('change', update);
  });

  onBeforeUnmount(() => {
    mql?.removeEventListener('change', update);
  });

  return compact;
}
