<template>
  <div class="empty-state" :class="{ 'empty-state--dense': dense }" data-testid="empty-state" role="status">
    <div v-if="icon" class="empty-icon" aria-hidden="true">
      <el-icon><component :is="icon" /></el-icon>
    </div>
    <p class="empty-title">{{ title }}</p>
    <p v-if="description" class="empty-desc">{{ description }}</p>
    <div v-if="$slots.default" class="empty-extra"><slot /></div>
    <el-button v-if="actionText" text type="primary" class="empty-action" @click="emit('action')">
      {{ actionText }}
    </el-button>
  </div>
</template>

<script setup lang="ts">
import type { Component } from 'vue';

withDefaults(
  defineProps<{
    /** 状态标题，区分「暂无数据」与「筛选无结果」 */
    title?: string;
    description?: string;
    /** 主操作文案，留空则不显示操作 */
    actionText?: string;
    icon?: Component;
    /** 卡片内小尺寸场景 */
    dense?: boolean;
  }>(),
  {
    title: '暂无数据',
    description: '',
    actionText: '',
    icon: undefined,
    dense: false,
  },
);

const emit = defineEmits<{ action: [] }>();
</script>

<style scoped>
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--uiai-space-2);
  padding: var(--uiai-space-6) var(--uiai-space-5);
  text-align: center;
}

.empty-state--dense {
  padding: var(--uiai-space-5) var(--uiai-space-4);
}

.empty-icon {
  display: grid;
  place-items: center;
  width: var(--uiai-space-6);
  height: var(--uiai-space-6);
  color: var(--uiai-text-disabled);
  font-size: var(--uiai-font-title-size);
}

.empty-title {
  margin: 0;
  font-size: var(--uiai-font-body-size);
  line-height: var(--uiai-font-body-line);
  font-weight: var(--uiai-font-weight-medium);
  color: var(--uiai-text-2);
}

.empty-desc {
  margin: 0;
  max-width: 36em;
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-3);
}

.empty-extra {
  margin-top: var(--uiai-space-1);
  color: var(--uiai-text-3);
  font-size: var(--uiai-font-caption-size);
}

.empty-action {
  margin-top: var(--uiai-space-1);
  font-size: var(--uiai-font-caption-size);
}
</style>
