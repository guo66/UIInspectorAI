<template>
  <div class="enhancement-form">
    <p class="form-hint">
      以下配置随项目保存；保存时由服务端做字段级校验，配置非法会整单拒绝并指出具体字段。
    </p>

    <h3 class="form-subtitle form-subtitle--first">接口结构期望</h3>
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
      <el-switch v-model="visual.enabled" />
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
  </div>
</template>

<script setup lang="ts">
import {
  API_EXPECTATION_METHODS,
  type ApiExpectation,
  type ApiExpectedField,
  type VisualConfig,
} from '@shared';

const apiExpectations = defineModel<ApiExpectation[]>('expectations', { required: true });
const visual = defineModel<VisualConfig>('visual', { required: true });

const METHODS = API_EXPECTATION_METHODS;
const FIELD_TYPES = ['string', 'number', 'boolean', 'object', 'array'] as const;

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
.enhancement-form {
  width: 100%;
}

.form-subtitle {
  margin: var(--uiai-space-5) 0 var(--uiai-space-3);
  font: var(--uiai-font-body);
  font-weight: 600;
  color: var(--uiai-text-2);
}

.form-subtitle--first {
  margin-top: 0;
}

.form-hint {
  margin: 0 0 var(--uiai-space-3);
  font: var(--uiai-font-caption);
  color: var(--uiai-text-3);
}

.form-hint--inline {
  margin: 0 0 0 var(--uiai-space-2);
}

.enh-block {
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
