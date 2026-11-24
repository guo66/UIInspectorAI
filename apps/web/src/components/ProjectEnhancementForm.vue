<template>
  <section class="form-section">
    <h2 class="form-section__title">巡检增强</h2>
    <p class="form-hint">
      以下配置随项目保存；保存时由服务端做字段级校验，配置非法会整单拒绝并指出具体字段。
    </p>

    <h3 class="form-subtitle">交互巡检</h3>
    <el-form-item label="表单提交">
      <el-switch v-model="interaction.submitEnabled" active-text="启用" inactive-text="关闭" />
      <span class="form-hint form-hint--inline">
        默认关闭。启用后才允许配置 submit 步骤，巡检会真实提交表单（写操作）。
      </span>
    </el-form-item>
    <el-alert
      v-if="interaction.submitEnabled"
      type="warning"
      :closable="false"
      show-icon
      class="enh-alert"
      title="表单提交已启用：巡检会在配置的提交步骤上真实提交表单，可能写入业务数据，请仅对测试环境开启。"
    />
    <el-form-item label="交互步骤">
      <div class="enh-block">
        <el-table :data="interaction.steps" size="small" class="enh-table">
          <el-table-column label="页面" min-width="170">
            <template #default="{ row }">
              <el-select v-model="row.routePath" placeholder="选择页面" class="enh-cell">
                <el-option v-for="route in routes" :key="route.path" :label="routeLabel(route)" :value="route.path" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="类型" width="118">
            <template #default="{ row }">
              <el-select v-model="row.type" class="enh-cell">
                <el-option label="点击" value="click" />
                <el-option label="表单提交" value="submit" :disabled="!interaction.submitEnabled" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="选择器" min-width="180">
            <template #default="{ row }">
              <el-input v-model="row.selector" placeholder="#submit 或 .btn-pay" class="enh-cell" />
            </template>
          </el-table-column>
          <el-table-column label="期望信号" width="132">
            <template #default="{ row }">
              <el-select v-model="row.expect" class="enh-cell" :disabled="row.type === 'submit'">
                <el-option v-for="signal in EXPECT_OPTIONS" :key="signal.value" :label="signal.label" :value="signal.value" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="超时(ms)" width="136">
            <template #default="{ row }">
              <el-input-number
                v-model="row.timeoutMs"
                :min="TIMEOUT_MIN"
                :max="TIMEOUT_MAX"
                :step="500"
                controls-position="right"
                class="enh-cell"
              />
            </template>
          </el-table-column>
          <el-table-column label="步骤名" min-width="130">
            <template #default="{ row }">
              <el-input v-model="row.label" placeholder="报告展示用" maxlength="60" class="enh-cell" />
            </template>
          </el-table-column>
          <el-table-column label="" width="64" align="right">
            <template #default="{ $index }">
              <el-button link type="danger" @click="removeStep($index)">删除</el-button>
            </template>
          </el-table-column>
          <template #empty>
            <div class="table-state table-state--compact">
              <EmptyState
                dense
                title="未配置交互步骤"
                description="添加步骤后，巡检会在对应页面执行点击或提交并记录信号。"
              />
            </div>
          </template>
        </el-table>
        <div class="enh-actions">
          <el-button @click="addStep">+ 添加步骤</el-button>
          <span class="form-hint form-hint--inline">
            共 {{ interaction.steps.length }}/{{ MAX_STEPS_TOTAL }} 步，单页面上限 {{ MAX_STEPS_PER_PAGE }} 步
          </span>
        </div>
      </div>
    </el-form-item>

    <h3 class="form-subtitle">接口结构期望</h3>
    <el-form-item label="接口期望">
      <div class="enh-block">
        <div v-for="(expectation, index) in apiExpectations" :key="index" class="enh-card">
          <div class="enh-card__head">
            <span class="enh-card__title">接口期望 {{ index + 1 }}</span>
            <el-button link type="danger" @click="removeExpectation(index)">删除</el-button>
          </div>
          <div class="enh-grid">
            <label class="enh-field">
              <span class="enh-field__label">URL 子串</span>
              <el-input v-model="expectation.urlContains" placeholder="/api/orders" />
            </label>
            <label class="enh-field">
              <span class="enh-field__label">方法</span>
              <el-select v-model="expectation.method" placeholder="不限" clearable>
                <el-option v-for="method in METHODS" :key="method" :label="method" :value="method" />
              </el-select>
            </label>
            <label class="enh-field">
              <span class="enh-field__label">级别</span>
              <el-select v-model="expectation.severity">
                <el-option label="高危" value="high" />
                <el-option label="中危" value="medium" />
              </el-select>
            </label>
            <label class="enh-field">
              <span class="enh-field__label">名称（可选）</span>
              <el-input v-model="expectation.name" placeholder="订单列表" maxlength="60" />
            </label>
          </div>
          <div class="enh-fields">
            <span class="enh-field__label">必需字段</span>
            <div v-for="(field, fieldIndex) in expectation.requiredFields" :key="fieldIndex" class="enh-field-row">
              <el-input v-model="field.path" placeholder="data.list" class="enh-field-row__path" />
              <el-select v-model="field.type" class="enh-field-row__type">
                <el-option v-for="type in FIELD_TYPES" :key="type" :label="type" :value="type" />
              </el-select>
              <el-button link type="danger" @click="removeField(expectation, fieldIndex)">删除</el-button>
            </div>
            <el-button link type="primary" @click="addField(expectation)">+ 添加字段</el-button>
          </div>
        </div>
        <div class="enh-actions">
          <el-button @click="addExpectation">+ 添加接口期望</el-button>
          <span class="form-hint form-hint--inline">
            字段路径用 a.b.c 形式，数字段表示数组下标，例如 data.list.0.id
          </span>
        </div>
      </div>
    </el-form-item>

    <h3 class="form-subtitle">视觉比对</h3>
    <el-form-item label="启用比对">
      <el-switch v-model="visual.enabled" active-text="启用" inactive-text="关闭" />
      <span class="form-hint form-hint--inline">关闭后巡检跳过视觉比对，不会产生视觉布局异常。</span>
    </el-form-item>
    <div class="enh-grid">
      <label class="enh-field">
        <span class="enh-field__label">差异像素占比阈值</span>
        <el-input-number v-model="visual.threshold" :min="0" :max="1" :step="0.001" :precision="3" controls-position="right" />
      </label>
      <label class="enh-field">
        <span class="enh-field__label">单通道颜色容差</span>
        <el-input-number v-model="visual.pixelTolerance" :min="0" :max="128" :step="1" controls-position="right" />
      </label>
      <label class="enh-field">
        <span class="enh-field__label">最小聚类像素</span>
        <el-input-number v-model="visual.minClusterPixels" :min="0" :step="50" controls-position="right" />
      </label>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import {
  API_EXPECTATION_METHODS,
  INTERACTION_DEFAULT_TIMEOUT_MS,
  INTERACTION_EXPECT_SIGNALS,
  INTERACTION_MAX_STEPS_PER_PAGE,
  INTERACTION_MAX_STEPS_TOTAL,
  INTERACTION_TIMEOUT_MAX_MS,
  INTERACTION_TIMEOUT_MIN_MS,
  type ApiExpectation,
  type ApiExpectedField,
  type InteractionConfig,
  type InteractionStep,
  type VisualConfig,
} from '@shared';
import EmptyState from '@/components/EmptyState.vue';

const interaction = defineModel<InteractionConfig>('interaction', { required: true });
const apiExpectations = defineModel<ApiExpectation[]>('expectations', { required: true });
const visual = defineModel<VisualConfig>('visual', { required: true });

const props = defineProps<{ routes: { name: string; path: string }[] }>();

const EXPECT_LABELS: Record<(typeof INTERACTION_EXPECT_SIGNALS)[number], string> = {
  any: '任一信号',
  network: '网络请求',
  dom: 'DOM 变化',
  route: '路由变化',
  visible: '可见反馈',
};
const EXPECT_OPTIONS = INTERACTION_EXPECT_SIGNALS.map((value) => ({ value, label: EXPECT_LABELS[value] }));
const METHODS = API_EXPECTATION_METHODS;
const FIELD_TYPES = ['string', 'number', 'boolean', 'object', 'array'] as const;

const MAX_STEPS_TOTAL = INTERACTION_MAX_STEPS_TOTAL;
const MAX_STEPS_PER_PAGE = INTERACTION_MAX_STEPS_PER_PAGE;
const TIMEOUT_MIN = INTERACTION_TIMEOUT_MIN_MS;
const TIMEOUT_MAX = INTERACTION_TIMEOUT_MAX_MS;

const routeLabel = (route: { name: string; path: string }) =>
  route.name ? `${route.name}（${route.path}）` : route.path;

const fallbackRoutePath = computed(() => props.routes[0]?.path ?? '/');

function addStep() {
  const step: InteractionStep = {
    type: 'click',
    selector: '',
    routePath: fallbackRoutePath.value,
    expect: 'any',
    timeoutMs: INTERACTION_DEFAULT_TIMEOUT_MS,
    label: '',
  };
  interaction.value.steps = [...interaction.value.steps, step];
}

function removeStep(index: number) {
  interaction.value.steps = interaction.value.steps.filter((_, itemIndex) => itemIndex !== index);
}

function addExpectation() {
  apiExpectations.value = [
    ...apiExpectations.value,
    { urlContains: '', method: 'GET', requiredFields: [], severity: 'high' },
  ];
}

function removeExpectation(index: number) {
  apiExpectations.value = apiExpectations.value.filter((_, itemIndex) => itemIndex !== index);
}

function addField(expectation: ApiExpectation) {
  expectation.requiredFields = [...expectation.requiredFields, { path: '', type: 'string' } as ApiExpectedField];
}

function removeField(expectation: ApiExpectation, index: number) {
  expectation.requiredFields = expectation.requiredFields.filter((_, itemIndex) => itemIndex !== index);
}
</script>

<style scoped>
.form-subtitle {
  margin: var(--uiai-space-5) 0 var(--uiai-space-3);
  font: var(--uiai-font-body);
  font-weight: 600;
  color: var(--uiai-text-2);
}

.form-hint {
  margin: 0 0 var(--uiai-space-3);
  font: var(--uiai-font-caption);
  color: var(--uiai-text-3);
}

.form-hint--inline {
  margin: 0 0 0 var(--uiai-space-2);
}

.enh-alert {
  margin-bottom: var(--uiai-space-3);
}

.enh-block {
  width: 100%;
}

.enh-table :deep(.cell) {
  padding: 0 var(--uiai-space-2);
}

.enh-cell {
  width: 100%;
}

.enh-actions {
  display: flex;
  align-items: center;
  gap: var(--uiai-space-2);
  margin-top: var(--uiai-space-2);
}

.enh-card {
  padding: var(--uiai-space-3);
  margin-bottom: var(--uiai-space-3);
  background: var(--uiai-surface-subtle);
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-sm);
}

.enh-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--uiai-space-2);
}

.enh-card__title {
  font: var(--uiai-font-caption);
  font-weight: 600;
  color: var(--uiai-text-2);
}

.enh-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--uiai-space-3);
  width: 100%;
}

.enh-field {
  display: flex;
  flex-direction: column;
  gap: var(--uiai-space-1);
  min-width: 0;
}

.enh-field__label {
  font: var(--uiai-font-caption);
  color: var(--uiai-text-3);
}

.enh-fields {
  margin-top: var(--uiai-space-3);
}

.enh-field-row {
  display: flex;
  align-items: center;
  gap: var(--uiai-space-2);
  margin: var(--uiai-space-2) 0;
}

.enh-field-row__path {
  flex: 1 1 auto;
}

.enh-field-row__type {
  width: 130px;
  flex: none;
}

.table-state--compact {
  padding: var(--uiai-space-4) 0;
}

@media (max-width: 767px) {
  .enh-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .form-hint--inline {
    display: block;
    margin: var(--uiai-space-1) 0 0;
  }
}
</style>
