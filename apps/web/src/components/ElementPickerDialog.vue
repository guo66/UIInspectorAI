<template>
  <el-dialog v-model="visible" title="选择页面元素" width="560px" append-to-body>
    <el-input v-model="keyword" placeholder="搜索按钮、链接或标签页名称" clearable />
    <div v-loading="loading" class="element-list">
      <button
        v-for="candidate in filtered"
        :key="candidate.selector"
        type="button"
        class="element-item"
        @click="select(candidate)"
      >
        <span class="element-item__label">{{ candidate.label }}</span>
        <span class="element-item__role">{{ candidate.role }}</span>
      </button>
      <p v-if="!loading && filtered.length === 0" class="element-empty">
        没有找到可点击元素，请确认页面地址和登录配置。
      </p>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { elementsApi, type ElementCandidate } from '@/api/projects';
import { toastError } from '@/api/client';

const props = defineProps<{
  modelValue: boolean;
  projectId: string;
  routePath: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [visible: boolean];
  select: [candidate: ElementCandidate];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const loading = ref(false);
const keyword = ref('');
const candidates = ref<ElementCandidate[]>([]);

const filtered = computed(() => {
  const query = keyword.value.trim().toLowerCase();
  if (!query) return candidates.value;
  return candidates.value.filter((candidate) => candidate.label.toLowerCase().includes(query));
});

watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return;
    keyword.value = '';
    candidates.value = [];
    loading.value = true;
    try {
      candidates.value = await elementsApi.list(props.projectId, props.routePath);
    } catch (err) {
      toastError(err);
      visible.value = false;
    } finally {
      loading.value = false;
    }
  },
);

function select(candidate: ElementCandidate): void {
  emit('select', candidate);
  visible.value = false;
}
</script>

<style scoped>
.element-list {
  max-height: 320px;
  margin-top: var(--uiai-space-2);
  overflow-y: auto;
}

.element-item {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  padding: var(--uiai-space-2) var(--uiai-space-3);
  border: none;
  border-bottom: 1px solid var(--uiai-border);
  background: transparent;
  color: var(--uiai-text-1);
  cursor: pointer;
  text-align: left;
}

.element-item:hover {
  background: var(--uiai-surface-subtle);
}

.element-item__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.element-item__role {
  flex: none;
  margin-left: var(--uiai-space-2);
  color: var(--uiai-text-3);
  font: var(--uiai-font-caption);
}

.element-empty {
  margin: var(--uiai-space-2) 0;
  color: var(--uiai-text-3);
  font: var(--uiai-font-caption);
}
</style>
