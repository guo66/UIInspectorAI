<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1 class="page-title">巡检任务</h1>
        <p class="page-desc">选择项目发起巡检，实时查看执行进度</p>
      </div>
      <div class="header-actions">
        <el-select v-model="selectedProjectId" placeholder="选择项目" filterable class="project-select">
          <el-option v-for="p in projects" :key="p.id" :label="p.name" :value="p.id" />
        </el-select>
        <el-button type="primary" :disabled="!selectedProjectId || running" :loading="starting" @click="start">
          开始巡检
        </el-button>
      </div>
    </header>

    <div v-if="progress" class="card progress-card">
      <div class="progress-head">
        <div class="progress-head__main">
          <el-tag :type="statusType(progress.status)" effect="light">{{ statusLabel(progress.status) }}</el-tag>
          <span class="progress-count">{{ progress.donePages }} / {{ progress.totalPages }} 页</span>
          <span v-if="progress.currentPage" class="progress-current" :title="progress.currentPage">
            当前：{{ progress.currentPage }}
          </span>
        </div>
        <span class="muted">{{ progress.status === 'running' || progress.status === 'pending' ? '巡检执行中' : '巡检已结束' }}</span>
      </div>
      <el-progress
        :percentage="percent"
        :status="progress.status === 'failed' ? 'exception' : progress.status === 'running' ? undefined : 'success'"
        :stroke-width="8"
        :show-text="false"
      />
    </div>

    <div class="card">
      <div class="table-toolbar">
        <span class="table-toolbar__meta">共 {{ inspections.length }} 条巡检记录</span>
        <div class="table-toolbar__actions">
          <el-button :loading="loading" @click="loadInspections">刷新</el-button>
        </div>
      </div>

      <ErrorState
        v-if="failed"
        title="巡检记录加载失败"
        description="无法连接服务或接口返回异常，请检查后端服务后重试。"
        :loading="loading"
        @retry="loadInspections"
      />
      <LoadingState v-else-if="loading && inspections.length === 0" :rows="5" label="正在加载巡检记录" />
      <el-table v-else :data="inspections" row-key="id">
        <el-table-column label="项目" :min-width="compact ? 150 : 180" :fixed="compact ? false : 'left'">
          <template #default="{ row }">
            <div class="project-cell">
              <span class="truncate" :title="row.projectName ?? ''">{{ row.projectName ?? '-' }}</span>
              <el-tag v-if="row.kind === 'adhoc'" size="small" type="info" effect="plain">单页</el-tag>
            </div>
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
        <el-table-column label="异常 / 高危" width="130">
          <template #default="{ row }">
            <span v-if="row.issueCount === 0" class="muted">0</span>
            <template v-else>
              <span class="text-danger">{{ row.issueCount }}</span>
              <el-tag v-if="row.highCount" size="small" type="danger" effect="light" class="inline-hint">
                高危 {{ row.highCount }}
              </el-tag>
            </template>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="开始时间" min-width="150">
          <template #default="{ row }">
            <span class="muted">{{ formatShortTime(row.startedAt) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" :width="compact ? 96 : 110" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.id)">查看结果</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div class="table-state">
            <EmptyState
              v-if="projects.length === 0"
              title="尚未选择项目"
              description="先在项目管理中新增被巡检系统，再回到这里发起巡检。"
              action-text="去新增项目"
              @action="goProjects"
            />
            <EmptyState
              v-else
              title="还没有巡检记录"
              description="选择上方项目并点击「开始巡检」，执行完成后记录会出现在这里。"
            />
          </div>
        </template>
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import type { InspectionDto, InspectionProgress, ProjectDto } from '@shared';
import { projectsApi } from '@/api/projects';
import { inspectionsApi } from '@/api/inspections';
import { useCompactColumns } from '@/composables/useCompactColumns';
import { formatShortTime } from '@/utils/time';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';

const router = useRouter();
const projects = ref<ProjectDto[]>([]);
const inspections = ref<InspectionDto[]>([]);
const selectedProjectId = ref<string>('');
const loading = ref(false);
const failed = ref(false);
const starting = ref(false);
const progress = ref<InspectionProgress | null>(null);
const activeInspectionId = ref<string | null>(null);
const compact = useCompactColumns();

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

function passPercent(row: InspectionDto): number {
  if (!row.totalPages) return 0;
  return Math.round((row.passedPages / row.totalPages) * 100);
}

function passFillClass(row: InspectionDto): string {
  const ratio = passPercent(row);
  if (ratio >= 100) return '';
  return ratio === 0 ? 'pass-rate__fill--none' : 'pass-rate__fill--partial';
}

async function loadProjects() {
  try {
    projects.value = await projectsApi.list();
    if (!selectedProjectId.value && projects.value.length > 0) {
      selectedProjectId.value = projects.value[0].id;
    }
  } catch {
    // 项目下拉失败不单独弹提示：记录列表的错误态负责主反馈，避免重复打扰
  }
}

async function loadInspections() {
  loading.value = true;
  failed.value = false;
  try {
    inspections.value = await inspectionsApi.list({ limit: 50 });
  } catch {
    failed.value = true;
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
  } catch {
    stopPolling();
    failed.value = true;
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
  } catch {
    failed.value = true;
  } finally {
    starting.value = false;
  }
}

function openDetail(id: string) {
  router.push(`/inspections/${id}`);
}

function goProjects() {
  router.push('/projects');
}

onMounted(async () => {
  await Promise.all([loadProjects(), loadInspections()]);
});

onBeforeUnmount(stopPolling);
</script>

<style scoped>
.header-actions {
  display: flex;
  gap: var(--uiai-space-3);
  align-items: center;
}

.project-select {
  width: 240px;
}

.progress-card {
  margin-bottom: var(--uiai-space-5);
}

.project-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
</style>
