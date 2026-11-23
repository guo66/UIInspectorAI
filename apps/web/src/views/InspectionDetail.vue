<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h2 class="page-title">巡检结果</h2>
        <p class="page-desc">
          {{ inspection?.projectName ?? '-' }} · 开始于 {{ shortTime(inspection?.startedAt) }}
        </p>
      </div>
      <el-button @click="router.push('/inspections')">返回列表</el-button>
    </div>

    <el-row :gutter="16" class="mb16">
      <el-col :span="6">
        <el-card shadow="never"><div class="k">状态</div>
          <el-tag :type="statusType(inspection?.status)" effect="light">{{ statusLabel(inspection?.status) }}</el-tag>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="never"><div class="k">页面</div>
          <div class="v">{{ inspection?.passedPages }}/{{ inspection?.totalPages }} 成功</div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="never"><div class="k">异常</div>
          <div class="v">{{ inspection?.issueCount ?? 0 }}</div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="never"><div class="k">耗时</div>
          <div class="v">{{ durationText }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-alert
      v-if="inspection?.error"
      type="error"
      :closable="false"
      show-icon
      :title="inspection.error"
      class="mb16"
    />

    <el-card shadow="never">
      <template #header>页面巡检明细</template>
      <el-table :data="pages" v-loading="loading" empty-text="暂无页面结果">
        <el-table-column label="页面" min-width="160">
          <template #default="{ row }">{{ row.routeName ?? '-' }}</template>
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
          <template #default="{ row }">{{ row.loadMs ? row.loadMs + ' ms' : '-' }}</template>
        </el-table-column>
        <el-table-column label="异常数" width="90">
          <template #default="{ row }">
            <el-tag v-if="row.issueCount > 0" size="small" type="danger" effect="light">{{ row.issueCount }}</el-tag>
            <span v-else class="muted">0</span>
          </template>
        </el-table-column>
        <el-table-column label="地址" min-width="220">
          <template #default="{ row }"><span class="mono">{{ row.url }}</span></template>
        </el-table-column>
        <el-table-column label="失败原因 / 截图" min-width="260">
          <template #default="{ row }">
            <span v-if="row.error" class="err">{{ row.error }}</span>
            <el-image
              v-else-if="row.screenshotUrl"
              :src="row.screenshotUrl"
              :preview-src-list="[row.screenshotUrl]"
              fit="cover"
              class="thumb"
              preview-teleported
            />
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { InspectionDto, PageResultDto } from '@shared';
import { inspectionsApi } from '@/api/inspections';
import { toastError } from '@/api/client';

const route = useRoute();
const router = useRouter();
const inspection = ref<InspectionDto | null>(null);
const pages = ref<PageResultDto[]>([]);
const loading = ref(false);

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

function shortTime(iso?: string | null) {
  return iso ? iso.slice(0, 19).replace('T', ' ') : '-';
}

onMounted(async () => {
  loading.value = true;
  try {
    const data = await inspectionsApi.get(route.params.id as string);
    inspection.value = data.inspection;
    pages.value = data.pages;
  } catch (err) {
    toastError(err);
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.k {
  color: #909399;
  font-size: 12px;
  margin-bottom: 8px;
}

.v {
  font-size: 18px;
  font-weight: 600;
}

.mb16 {
  margin-bottom: 16px;
}

.thumb {
  width: 160px;
  height: 100px;
  border: 1px solid var(--uiai-border);
  border-radius: 4px;
}

.err {
  color: #dc2626;
  font-size: 12px;
}
</style>
