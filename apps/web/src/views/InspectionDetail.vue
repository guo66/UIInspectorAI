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
import type { InspectionDto, PageResultDto } from '@shared';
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

.thumb {
  width: 120px;
  height: 68px;
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-xs);
}
</style>
