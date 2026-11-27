<template>
  <div class="step-editor">
    <p v-if="steps.length === 0" class="step-empty">本页暂无顺序步骤；多个交互需要串行执行时才用。</p>

    <div v-for="(step, index) in steps" :key="index" class="step-row">
      <el-select
        :model-value="step.type"
        size="small"
        class="step-type"
        @update:model-value="setType(index, $event)"
      >
        <el-option value="click" label="点击" />
        <el-option value="fill" label="填写" />
        <el-option value="submit" label="提交" :disabled="!submitEnabled" />
      </el-select>

      <el-input
        v-if="step.type === 'fill'"
        :model-value="step.value ?? ''"
        size="small"
        class="step-value"
        placeholder="测试值"
        @update:model-value="update(index, { value: $event })"
      />

      <el-button class="step-target" :disabled="!projectId" @click="openPicker(index)">
        <span class="step-target__text">{{ targetLabel(step) }}</span>
        <span class="step-target__hint">{{ projectId ? (step.selector ? '更换元素' : '选择元素') : '保存项目后可选元素' }}</span>
      </el-button>

      <el-select
        :model-value="step.expect ?? 'any'"
        size="small"
        class="step-expect"
        @update:model-value="setExpect(index, $event)"
      >
        <el-option value="any" label="自动判断" />
        <el-option value="network" label="等待网络" />
        <el-option value="dom" label="等待元素" />
        <el-option value="route" label="等待路由" />
        <el-option value="visible" label="可见反馈" />
      </el-select>

      <el-button link type="danger" @click="remove(index)">删除</el-button>
    </div>

    <el-button link type="primary" :disabled="steps.length >= 5" @click="add">+ 添加顺序步骤（最多 5 步）</el-button>

    <el-collapse class="step-advanced">
      <el-collapse-item title="高级（工程师）" name="advanced">
        <div v-for="(step, index) in steps" :key="index" class="advanced-row">
          <span class="advanced-row__name">步骤 {{ index + 1 }}</span>
          <el-input
            :model-value="step.label ?? ''"
            size="small"
            placeholder="步骤名称"
            @update:model-value="update(index, { label: $event || undefined })"
          />
          <el-input
            :model-value="step.selector"
            size="small"
            placeholder="#selector 或 text=文本"
            @update:model-value="update(index, { selector: $event })"
          />
          <el-input-number
            :model-value="step.timeoutMs ?? 3000"
            size="small"
            :min="1000"
            :max="10000"
            :step="500"
            controls-position="right"
            @update:model-value="setStepTimeout(index, $event)"
          />
        </div>
      </el-collapse-item>
    </el-collapse>

    <ElementPickerDialog
      v-model="pickerVisible"
      :project-id="projectId ?? ''"
      :route-path="routePath"
      @select="choose"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import type { InteractionStep } from '@shared';
import type { ElementCandidate } from '@/api/projects';
import ElementPickerDialog from '@/components/ElementPickerDialog.vue';

const props = defineProps<{
  modelValue: InteractionStep[];
  routePath: string;
  submitEnabled: boolean;
  projectId?: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [steps: InteractionStep[]] }>();

const steps = computed({
  get: () => props.modelValue,
  set: (value: InteractionStep[]) => emit('update:modelValue', value),
});

const pickerVisible = ref(false);
const pickerIndex = ref(0);

function update(index: number, patch: Partial<InteractionStep>): void {
  steps.value = steps.value.map((step, current) => (current === index ? { ...step, ...patch } : step));
}

function setType(index: number, value: InteractionStep['type']): void {
  const step = steps.value[index];
  update(index, {
    type: value,
    value: value === 'fill' ? step.value ?? '测试' : undefined,
  });
}

function setExpect(index: number, value: NonNullable<InteractionStep['expect']>): void {
  update(index, { expect: value });
}

function setStepTimeout(index: number, value: number | undefined): void {
  update(index, { timeoutMs: value ?? 3000 });
}

function targetLabel(step: InteractionStep): string {
  if (step.label) return `「${step.label}」`;
  const textMatch = step.selector.match(/^text=(.+)$/);
  if (textMatch) return `「${textMatch[1]}」`;
  return step.selector ? '已配置元素' : '未选择元素';
}

function openPicker(index: number): void {
  if (!props.projectId) {
    ElMessage.warning('请先保存项目，再选择页面元素');
    return;
  }
  pickerIndex.value = index;
  pickerVisible.value = true;
}

function choose(candidate: ElementCandidate): void {
  update(pickerIndex.value, {
    type: candidate.action,
    selector: candidate.selector,
    label: candidate.text.replace(/\s+/g, '').slice(0, 60),
    value: candidate.action === 'fill' ? candidate.value ?? '测试' : undefined,
  });
  pickerVisible.value = false;
}

function add(): void {
  if (steps.value.length >= 5) return;
  steps.value = [
    ...steps.value,
    { type: 'click', selector: '', routePath: props.routePath, expect: 'any', timeoutMs: 3000 },
  ];
}

function remove(index: number): void {
  steps.value = steps.value.filter((_, current) => current !== index);
}
</script>

<style scoped>
.step-editor {
  padding: var(--uiai-space-2) var(--uiai-space-3);
  background: var(--uiai-surface-subtle);
}

.step-empty {
  margin: 0 0 var(--uiai-space-2);
  color: var(--uiai-text-3);
  font: var(--uiai-font-caption);
}

.step-row {
  display: flex;
  gap: var(--uiai-space-2);
  align-items: center;
  margin-bottom: var(--uiai-space-2);
}

.step-type {
  width: 76px;
  flex: none;
}

.step-value {
  width: 120px;
  flex: none;
}

.step-target {
  flex: 1;
  min-width: 180px;
  justify-content: space-between;
}

.step-target__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.step-target__hint {
  margin-left: var(--uiai-space-2);
  color: var(--uiai-text-3);
  font: var(--uiai-font-caption);
}

.step-expect {
  width: 110px;
  flex: none;
}

.step-advanced {
  margin-top: var(--uiai-space-2);
  --el-collapse-header-height: 32px;
}

.advanced-row {
  display: flex;
  gap: var(--uiai-space-2);
  align-items: center;
  margin-bottom: var(--uiai-space-2);
}

.advanced-row__name {
  width: 54px;
  flex: none;
  color: var(--uiai-text-3);
  font: var(--uiai-font-caption);
}

.advanced-row :deep(.el-input) {
  min-width: 120px;
}
</style>
