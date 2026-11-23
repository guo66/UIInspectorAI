<template>
  <div class="error-state" data-testid="error-state" role="alert">
    <div class="error-icon" aria-hidden="true">
      <el-icon><WarningFilled /></el-icon>
    </div>
    <p class="error-title">{{ title }}</p>
    <p v-if="description" class="error-desc">{{ description }}</p>
    <el-button type="primary" class="error-action" :loading="loading" @click="emit('retry')">
      {{ retryText }}
    </el-button>
  </div>
</template>

<script setup lang="ts">
import { WarningFilled } from '@element-plus/icons-vue';

withDefaults(
  defineProps<{
    title?: string;
    /** 说明区分网络不可达与接口错误 */
    description?: string;
    retryText?: string;
    loading?: boolean;
  }>(),
  {
    title: '加载失败',
    description: '',
    retryText: '重试',
    loading: false,
  },
);

const emit = defineEmits<{ retry: [] }>();
</script>

<style scoped>
.error-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--uiai-space-2);
  padding: var(--uiai-space-6) var(--uiai-space-5);
  text-align: center;
}

.error-icon {
  display: grid;
  place-items: center;
  width: var(--uiai-space-6);
  height: var(--uiai-space-6);
  color: var(--uiai-danger);
  font-size: var(--uiai-font-title-size);
}

.error-title {
  margin: 0;
  font-size: var(--uiai-font-body-size);
  line-height: var(--uiai-font-body-line);
  font-weight: var(--uiai-font-weight-medium);
  color: var(--uiai-text);
}

.error-desc {
  margin: 0;
  max-width: 40em;
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-3);
}

.error-action {
  margin-top: var(--uiai-space-2);
}
</style>
