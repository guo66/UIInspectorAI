<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h2 class="page-title">巡检报告</h2>
        <p class="page-desc">选择一次巡检记录查看完整报告</p>
      </div>
      <el-button :loading="loading" @click="load">刷新</el-button>
    </div>

    <el-card shadow="never">
      <el-table :data="inspections" v-loading="loading" empty-text="暂无巡检记录">
        <el-table-column label="项目" min-width="200">
          <template #default="{ row }">{{ row.projectName ?? '-' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="statusType(row.status)" effect="light">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="页面" width="110">
          <template #default="{ row }">{{ row.passedPages }}/{{ row.totalPages }} 成功</template>
        </el-table-column>
        <el-table-column label="异常" width="90">
          <template #default="{ row }">{{ row.issueCount }}</template>
        </el-table-column>
        <el-table-column label="高危" width="90">
          <template #default="{ row }">{{ row.highCount }}</template>
        </el-table-column>
        <el-table-column label="开始时间" min-width="160">
          <template #default="{ row }">{{ shortTime(row.startedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="110" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="router.push(`/reports/${row.id}`)">查看报告</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { InspectionDto } from '@shared';
import { inspectionsApi } from '@/api/inspections';
import { toastError } from '@/api/client';

const router = useRouter();
const inspections = ref<InspectionDto[]>([]);
const loading = ref(false);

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
const shortTime = (iso?: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : '-');

async function load() {
  loading.value = true;
  try {
    inspections.value = await inspectionsApi.list({ limit: 50 });
  } catch (err) {
    toastError(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>
