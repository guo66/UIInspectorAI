<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1 class="page-title">报告列表</h1>
        <p class="page-desc">选择一次巡检记录查看完整报告并导出</p>
      </div>
    </header>

    <div class="card">
      <div class="table-toolbar">
        <span class="table-toolbar__meta">共 {{ inspections.length }} 份可查看报告</span>
        <div class="table-toolbar__actions">
          <el-button :loading="loading" @click="load">刷新</el-button>
        </div>
      </div>

      <ErrorState
        v-if="errorMsg"
        title="报告列表加载失败"
        description="无法连接服务或接口返回异常，请检查后端服务后重试。"
        :loading="loading"
        @retry="load"
      />
      <LoadingState v-else-if="loading && inspections.length === 0" :rows="5" label="正在加载报告列表" />
      <el-table v-else :data="inspections" row-key="id">
        <el-table-column label="项目" :min-width="compact ? 150 : 180">
          <template #default="{ row }">
            <span class="truncate" :title="row.projectName ?? ''">{{ row.projectName ?? '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="statusType(row.status)" effect="light">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="页面通过率" min-width="150">
          <template #default="{ row }">
            <div class="pass-rate">
              <span class="pass-rate__track" aria-hidden="true">
                <span class="pass-rate__fill" :class="passFillClass(row)" :style="{ width: `${passPercent(row)}%` }" />
              </span>
              <span class="pass-rate__text">{{ row.passedPages }}/{{ row.totalPages }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="异常" width="90">
          <template #default="{ row }">
            <span v-if="row.issueCount === 0" class="muted">0</span>
            <span v-else class="text-danger">{{ row.issueCount }}</span>
          </template>
        </el-table-column>
        <el-table-column label="高危" width="90">
          <template #default="{ row }">
            <el-tag v-if="row.highCount" size="small" type="danger" effect="light">{{ row.highCount }}</el-tag>
            <span v-else class="muted">0</span>
          </template>
        </el-table-column>
        <el-table-column label="开始时间" min-width="150">
          <template #default="{ row }">
            <span class="muted">{{ formatShortTime(row.startedAt) }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="生成时间" min-width="150">
          <template #default="{ row }">
            <!-- 报告在巡检结束时生成，故生成时间取 finishedAt；未结束则为空 -->
            <span class="muted" :title="row.finishedAt ? '报告于巡检结束时生成' : ''">
              {{ row.finishedAt ? formatShortTime(row.finishedAt) : '-' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="110" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="router.push(`/reports/${row.id}`)">查看报告</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div class="table-state">
            <EmptyState
              title="暂无可查看报告"
              description="完成一次巡检后，报告会出现在这里并可导出 JSON。"
              action-text="去发起巡检"
              @action="router.push('/inspections')"
            />
          </div>
        </template>
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { InspectionDto } from '@shared';
import { inspectionsApi } from '@/api/inspections';
import { useCompactColumns } from '@/composables/useCompactColumns';
import { formatShortTime } from '@/utils/time';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';

const router = useRouter();
const inspections = ref<InspectionDto[]>([]);
const loading = ref(false);
const errorMsg = ref('');
const compact = useCompactColumns();

const STATUS_LABELS: Record<string, string> = {
  pending: '排队中',
  running: '执行中',
  success: '成功',
  partial: '部分成功',
  failed: '失败',
};
const statusLabel = (v: string) => STATUS_LABELS[v] ?? v;
const statusType = (v: string) =>
  v === 'success' ? 'success' : v === 'failed' ? 'danger' : v === 'partial' ? 'warning' : 'info';

function passPercent(row: InspectionDto): number {
  if (!row.totalPages) return 0;
  return Math.round((row.passedPages / row.totalPages) * 100);
}

function passFillClass(row: InspectionDto): string {
  const ratio = passPercent(row);
  if (ratio >= 100) return '';
  return ratio === 0 ? 'pass-rate__fill--none' : 'pass-rate__fill--partial';
}

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    inspections.value = await inspectionsApi.list({ limit: 50 });
  } catch {
    errorMsg.value = '无法连接服务或接口返回异常，请检查后端服务后重试。';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>
