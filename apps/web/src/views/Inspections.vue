<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h2 class="page-title">巡检任务</h2>
        <p class="page-desc">选择项目发起巡检，实时查看执行进度</p>
      </div>
      <div class="actions">
        <el-select v-model="selectedProjectId" placeholder="选择项目" style="width: 240px" filterable>
          <el-option v-for="p in projects" :key="p.id" :label="p.name" :value="p.id" />
        </el-select>
        <el-button type="primary" :disabled="!selectedProjectId || running" :loading="starting" @click="start">
          开始巡检
        </el-button>
      </div>
    </div>

    <el-card v-if="progress" shadow="never" class="progress-card">
      <div class="progress-head">
        <div>
          <span class="strong">{{ progress.status === 'running' ? '巡检执行中' : '巡检已结束' }}</span>
          <span class="muted" style="margin-left: 8px">
            {{ progress.donePages }} / {{ progress.totalPages }} 页
            <template v-if="progress.currentPage">· 当前：{{ progress.currentPage }}</template>
          </span>
        </div>
        <el-tag :type="statusType(progress.status)" effect="dark">{{ statusLabel(progress.status) }}</el-tag>
      </div>
      <el-progress
        :percentage="percent"
        :status="progress.status === 'failed' ? 'exception' : progress.status === 'running' ? undefined : 'success'"
        :stroke-width="14"
      />
    </el-card>

    <el-card shadow="never">
      <el-table :data="inspections" v-loading="loading" empty-text="暂无巡检记录">
        <el-table-column label="项目" min-width="180">
          <template #default="{ row }">{{ row.projectName ?? '-' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="statusType(row.status)" effect="plain">
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="页面" width="120">
          <template #default="{ row }">
            <span class="muted">{{ row.passedPages }}/{{ row.totalPages }} 成功</span>
          </template>
        </el-table-column>
        <el-table-column label="异常 / 高危" width="120">
          <template #default="{ row }">
            <span v-if="row.issueCount === 0" class="muted">0</span>
            <template v-else>
              <el-tag size="small" type="danger" effect="plain">{{ row.issueCount }}</el-tag>
              <el-tag v-if="row.highCount" size="small" type="danger" effect="dark" style="margin-left: 4px">
                {{ row.highCount }}
              </el-tag>
            </template>
          </template>
        </el-table-column>
        <el-table-column label="开始时间" min-width="160">
          <template #default="{ row }">{{ shortTime(row.startedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="110" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.id)">查看结果</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import type { InspectionDto, InspectionProgress, ProjectDto } from '@shared';
import { projectsApi } from '@/api/projects';
import { inspectionsApi } from '@/api/inspections';
import { toastError } from '@/api/client';

const router = useRouter();
const projects = ref<ProjectDto[]>([]);
const inspections = ref<InspectionDto[]>([]);
const selectedProjectId = ref<string>('');
const loading = ref(false);
const starting = ref(false);
const progress = ref<InspectionProgress | null>(null);
const activeInspectionId = ref<string | null>(null);

let timer: number | undefined;

const percent = computed(() => {
  if (!progress.value || progress.value.totalPages === 0) return 0;
  return Math.round((progress.value.donePages / progress.value.totalPages) * 100);
});
const running = computed(() => progress.value?.status === 'running' || progress.value?.status === 'pending');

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

function shortTime(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 16).replace('T', ' ') : '-';
}

async function loadProjects() {
  try {
    projects.value = await projectsApi.list();
    if (!selectedProjectId.value && projects.value.length > 0) {
      selectedProjectId.value = projects.value[0].id;
    }
  } catch (err) {
    toastError(err);
  }
}

async function loadInspections() {
  loading.value = true;
  try {
    inspections.value = await inspectionsApi.list({ limit: 50 });
  } catch (err) {
    toastError(err);
  } finally {
    loading.value = false;
  }
}

function stopPolling() {
  if (timer) {
    window.clearInterval(timer);
    timer = undefined;
  }
}

async function poll(id: string) {
  try {
    const p = await inspectionsApi.progress(id);
    progress.value = p;
    if (p.status !== 'running' && p.status !== 'pending') {
      stopPolling();
      await loadInspections();
      if (p.status === 'success') ElMessage.success('巡检完成，未发现异常');
      else if (p.status === 'partial') ElMessage.warning('巡检完成（部分页面失败）');
      else ElMessage.error('巡检失败');
      router.push(`/inspections/${id}`);
    }
  } catch (err) {
    stopPolling();
    toastError(err);
  }
}

async function start() {
  if (!selectedProjectId.value) return;
  starting.value = true;
  try {
    const { inspectionId } = await inspectionsApi.start(selectedProjectId.value);
    activeInspectionId.value = inspectionId;
    progress.value = {
      id: inspectionId,
      status: 'pending',
      totalPages: 0,
      donePages: 0,
      currentPage: null,
      issueCount: 0,
      highCount: 0,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    stopPolling();
    timer = window.setInterval(() => void poll(inspectionId), 1000);
    void poll(inspectionId);
    await loadInspections();
  } catch (err) {
    toastError(err);
  } finally {
    starting.value = false;
  }
}

function openDetail(id: string) {
  router.push(`/inspections/${id}`);
}

onMounted(async () => {
  await Promise.all([loadProjects(), loadInspections()]);
});

onBeforeUnmount(stopPolling);
</script>

<style scoped>
.actions {
  display: flex;
  gap: 10px;
  align-items: center;
}

.progress-card {
  margin-bottom: 16px;
}

.progress-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.strong {
  font-weight: 600;
}
</style>
