<template>
  <div class="page">
    <header class="page-header page-header--with-back">
      <div class="page-head-main">
        <el-button class="page-back" @click="router.push('/inspections')">返回列表</el-button>
        <div>
          <h1 class="page-title">巡检结果</h1>
          <p class="page-desc">
            {{ inspection?.projectName ?? '-' }} · 开始于 {{ formatShortTime(inspection?.startedAt) }} ·
            耗时 {{ durationText }}
          </p>
        </div>
      </div>
    </header>

    <div v-if="errorMsg" class="card">
      <ErrorState
        title="巡检结果加载失败"
        :description="errorMsg"
        :loading="loading"
        @retry="load"
      />
    </div>

    <template v-else>
      <section class="summary-strip" aria-label="巡检摘要">
        <div class="summary-cell">
          <span class="summary-label">巡检状态</span>
          <span class="summary-value">
            <el-tag v-if="inspection" :type="statusType(inspection.status)" effect="light">
              {{ statusLabel(inspection.status) }}
            </el-tag>
            <span v-else class="muted">-</span>
          </span>
        </div>
        <div class="summary-cell">
          <span class="summary-label">页面</span>
          <span class="summary-value">{{ inspection?.passedPages ?? 0 }}/{{ inspection?.totalPages ?? 0 }}</span>
        </div>
        <div class="summary-cell">
          <span class="summary-label">异常</span>
          <span class="summary-value">{{ inspection?.issueCount ?? 0 }}</span>
        </div>
        <div class="summary-cell">
          <span class="summary-label">耗时</span>
          <span class="summary-value">{{ durationText }}</span>
        </div>
      </section>

      <el-alert
        v-if="inspection?.error"
        type="error"
        :closable="false"
        show-icon
        :title="inspection.error"
        class="section-gap"
      />

      <section class="card section-gap">
        <div class="section-head">
          <h2 class="section-head__title">页面巡检结果</h2>
          <span class="section-head__meta">共 {{ pages.length }} 个页面</span>
        </div>
        <LoadingState v-if="loading && pages.length === 0" :rows="6" label="正在加载页面结果" />
        <el-table v-else :data="pages" row-key="id">
          <el-table-column type="expand" width="44">
            <template #default="{ row }">
              <div class="log-panel">
                <template v-if="interactionLogOf(row).length">
                  <h3 class="log-panel__title">交互步骤（{{ interactionLogOf(row).length }} 步）</h3>
                  <ol class="log-list">
                    <li v-for="step in interactionLogOf(row)" :key="step.stepIndex" class="log-item">
                      <span class="log-step">#{{ step.stepIndex + 1 }}</span>
                      <span class="log-label">{{ step.label || step.selector }}</span>
                      <el-tag size="small" :type="step.outcome === 'responded' || step.outcome === 'ok' ? 'success' : step.outcome === 'skipped' || step.outcome === 'refused' ? 'info' : 'danger'" effect="light">
                        {{ outcomeLabel(step.outcome) }}
                      </el-tag>
                      <span v-if="step.reason" class="log-reason">原因：{{ reasonLabel(step.reason) }}</span>
                      <span v-else-if="step.durationMs !== undefined" class="muted log-duration">{{ step.durationMs }} ms</span>
                    </li>
                  </ol>
                </template>
                <p v-else class="muted log-empty">本页未执行交互步骤（未配置、全局关闭或页面路径未匹配）。</p>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="页面" min-width="150">
            <template #default="{ row }">
              <span class="truncate" :title="row.routeName ?? row.url">{{ row.routeName ?? '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <el-tag size="small" :type="row.status === 'success' ? 'success' : 'danger'" effect="light">
                {{ row.status === 'success' ? '成功' : '失败' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="HTTP" width="80">
            <template #default="{ row }">{{ row.httpStatus ?? '-' }}</template>
          </el-table-column>
          <el-table-column label="加载耗时" width="110">
            <template #default="{ row }">
              <span class="muted">{{ row.loadMs ? row.loadMs + ' ms' : '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="交互" width="104">
            <template #default="{ row }">
              <template v-if="interactionLogOf(row).length">
                <el-tag size="small" type="info" effect="plain">
                  {{ executedCount(row) }}/{{ interactionLogOf(row).length }} 执行
                </el-tag>
              </template>
              <span v-else class="muted">-</span>
            </template>
          </el-table-column>
          <el-table-column label="异常数" width="90">
            <template #default="{ row }">
              <el-tag v-if="row.issueCount > 0" size="small" type="danger" effect="light">{{ row.issueCount }}</el-tag>
              <span v-else class="muted">0</span>
            </template>
          </el-table-column>
          <el-table-column label="地址" min-width="200">
            <template #default="{ row }">
              <span class="mono truncate" :title="row.url">{{ row.url }}</span>
            </template>
          </el-table-column>
          <el-table-column label="失败原因 / 截图" min-width="220">
            <template #default="{ row }">
              <span v-if="row.error" class="text-danger truncate" :title="row.error">{{ row.error }}</span>
              <el-image
                v-else-if="row.screenshotUrl"
                :src="row.screenshotUrl"
                :preview-src-list="[row.screenshotUrl]"
                fit="cover"
                class="thumb"
                preview-teleported
              />
              <span v-else class="muted">-</span>
            </template>
          </el-table-column>
          <template #empty>
            <div class="table-state">
              <EmptyState title="本次巡检没有页面结果" description="巡检未采集到页面，或该项目尚未配置巡检页面。" />
            </div>
          </template>
        </el-table>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { InspectionDto, InteractionStepLog, PageResultDto } from '@shared';
import { inspectionsApi } from '@/api/inspections';
import { formatShortTime } from '@/utils/time';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';

const route = useRoute();
const router = useRouter();
const inspection = ref<InspectionDto | null>(null);
const pages = ref<PageResultDto[]>([]);
const loading = ref(false);
const errorMsg = ref('');

const STATUS_LABELS: Record<string, string> = {
  pending: '排队中',
  running: '执行中',
  success: '成功',
  partial: '部分成功',
  failed: '失败',
};
const statusLabel = (v?: string) => (v ? STATUS_LABELS[v] ?? v : '-');
const statusType = (v?: string) =>
  v === 'success' ? 'success' : v === 'failed' ? 'danger' : v === 'partial' ? 'warning' : 'info';

const durationText = computed(() => {
  const start = inspection.value?.startedAt;
  const end = inspection.value?.finishedAt;
  if (!start || !end) return '-';
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
});

const OUTCOME_LABELS: Record<string, string> = {
  responded: '有响应',
  'no-response': '无响应',
  skipped: '已跳过',
  refused: '已拒绝',
  ok: '提交成功',
  'error-shown': '出现错误提示',
  'no-request': '未发请求',
  'no-feedback': '无反馈',
  'error-no-feedback': '错误无反馈',
  'request-failed': '请求失败',
  unobservable: '不可观测',
};

const REASON_LABELS: Record<string, string> = {
  globally_disabled: '交互巡检全局关闭',
  route_unmatched: '页面路径未匹配',
  route_mismatch: '页面路径不一致',
  submit_disabled: '项目未启用表单提交',
  submit_pending: '提交步骤尚未接入（历史记录）',
  step_limit: '超出步骤上限',
  dangerous_selector: '选择器命中危险动作',
  element_not_found: '未找到元素',
  not_visible: '元素不可见',
  disabled: '元素处于禁用状态',
  covered_by_overlay: '元素被遮挡',
  click_failed: '点击失败',
  probe_error: '探针执行失败',
  page_closed: '页面已关闭',
  previous_step_navigated: '上一步发生导航',
  navigation_after_submit: '提交后整页导航，反馈不可观测',
  'no-write-request': '窗口内无写请求',
};

const outcomeLabel = (value: string) => OUTCOME_LABELS[value] ?? value;
const reasonLabel = (value: string) => REASON_LABELS[value] ?? value;
const interactionLogOf = (row: PageResultDto): InteractionStepLog[] => row.interactionLog ?? [];
const executedCount = (row: PageResultDto) =>
  interactionLogOf(row).filter((step) => step.outcome !== 'skipped' && step.outcome !== 'refused').length;

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const data = await inspectionsApi.get(route.params.id as string);
    inspection.value = data.inspection;
    pages.value = data.pages;
  } catch {
    errorMsg.value = '无法连接服务或接口返回异常，请检查后端服务后重试。';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.section-gap {
  margin-top: var(--uiai-space-5);
}

.log-panel {
  padding: var(--uiai-space-3) var(--uiai-space-4);
  background: var(--uiai-surface-subtle);
}

.log-panel__title {
  margin: 0 0 var(--uiai-space-2);
  font: var(--uiai-font-caption);
  font-weight: 600;
  color: var(--uiai-text-2);
}

.log-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.log-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--uiai-space-2);
  padding: var(--uiai-space-1) 0;
  font: var(--uiai-font-caption);
}

.log-step {
  min-width: 28px;
  color: var(--uiai-text-3);
}

.log-label {
  font: var(--uiai-font-mono);
  color: var(--uiai-text);
}

.log-reason {
  color: var(--uiai-danger);
}

.log-duration {
  font: var(--uiai-font-caption);
}

.log-empty {
  margin: 0;
  font: var(--uiai-font-caption);
}

.thumb {
  width: 120px;
  height: 68px;
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-xs);
}
</style>
