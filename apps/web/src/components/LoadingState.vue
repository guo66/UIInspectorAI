<template>
  <div
    class="loading-state"
    :class="`loading-state--${variant}`"
    data-testid="skeleton"
    role="status"
    aria-busy="true"
    :aria-label="label"
  >
    <span class="visually-hidden">{{ label }}</span>
    <div class="skeleton-list" aria-hidden="true">
      <div v-for="row in rows" :key="row" class="skeleton-row" />
    </div>
  </div>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    /** 骨架行数：表格默认 5 行，卡片默认 3 行 */
    rows?: number;
    /** 使用场景，决定行高与间距 */
    variant?: 'table' | 'card' | 'page';
    /** 读屏播报文案 */
    label?: string;
  }>(),
  {
    rows: 5,
    variant: 'table',
    label: '正在加载数据',
  },
);
</script>

<style scoped>
.loading-state {
  display: flex;
  flex-direction: column;
  gap: var(--uiai-space-3);
  padding: var(--uiai-space-5);
}

.loading-state--card {
  gap: var(--uiai-space-2);
}

.loading-state--page {
  gap: var(--uiai-space-4);
}

.skeleton-list {
  display: flex;
  flex-direction: column;
  gap: var(--uiai-space-3);
}

.skeleton-row {
  height: var(--uiai-space-3);
  border-radius: var(--uiai-radius-xs);
  background: linear-gradient(
    90deg,
    var(--uiai-border-soft) 25%,
    var(--uiai-row-hover) 37%,
    var(--uiai-border-soft) 63%
  );
  background-size: 400% 100%;
  animation: uiai-skeleton-shimmer 1.4s var(--uiai-motion-ease) infinite;
}

.loading-state--table .skeleton-row {
  height: var(--uiai-space-5);
}

.loading-state--page .skeleton-row {
  height: var(--uiai-space-6);
}

.skeleton-row:nth-child(3n + 1) {
  width: 88%;
}

.skeleton-row:nth-child(3n + 2) {
  width: 96%;
}

.skeleton-row:nth-child(3n) {
  width: 72%;
}

@keyframes uiai-skeleton-shimmer {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: 0 0;
  }
}
</style>
