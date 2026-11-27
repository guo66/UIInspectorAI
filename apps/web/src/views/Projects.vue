<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1 class="page-title">项目管理</h1>
        <p class="page-desc">新增或编辑项目会进入独立配置页：填地址、配登录、自动发现页面与交互。</p>
      </div>
      <el-button type="primary" @click="create">新增项目</el-button>
    </header>

    <div class="card">
      <div class="table-toolbar">
        <span class="table-toolbar__meta">共 {{ projects.length }} 个项目</span>
        <div class="table-toolbar__actions">
          <el-button :loading="loading" @click="load">刷新</el-button>
        </div>
      </div>

      <ErrorState
        v-if="failed"
        title="项目列表加载失败"
        description="无法连接服务或接口返回异常，请检查后端服务后重试。"
        :loading="loading"
        @retry="load"
      />
      <LoadingState v-else-if="loading && projects.length === 0" :rows="5" label="正在加载项目列表" />
      <el-table v-else :data="projects" row-key="id">
        <el-table-column label="项目名称" :min-width="compact ? 150 : 180" :fixed="compact ? false : 'left'">
          <template #default="{ row }">
            <span class="truncate" :title="row.name">{{ row.name }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="访问地址" min-width="220">
          <template #default="{ row }">
            <span class="mono truncate" :title="row.baseUrl">{{ row.baseUrl }}</span>
          </template>
        </el-table-column>
        <el-table-column label="登录方式" width="110">
          <template #default="{ row }">
            <el-tag size="small" type="info" effect="plain">{{ loginTypeLabel(row.loginType) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="巡检页面" width="100">
          <template #default="{ row }">{{ row.routes.length }} 个</template>
        </el-table-column>
        <el-table-column v-if="!compact" label="增强配置" width="120">
          <template #default="{ row }">
            <el-tag v-if="enhancementCount(row)" size="small" type="primary" effect="light">
              {{ enhancementCount(row) }} 项
            </el-tag>
            <span v-else class="muted">未配置</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="密码" width="96">
          <template #default="{ row }">
            <el-tag v-if="row.hasPassword" size="small" type="success" effect="light">已配置</el-tag>
            <span v-else class="muted">-</span>
          </template>
        </el-table-column>
        <el-table-column label="最近巡检" min-width="170">
          <template #default="{ row }">
            <template v-if="row.lastInspectionStatus">
              <el-tag size="small" :type="statusType(row.lastInspectionStatus)">{{ statusLabel(row.lastInspectionStatus) }}</el-tag>
              <span class="muted inline-hint">{{ formatShortTime(row.lastInspectionAt) }}</span>
            </template>
            <span v-else class="muted">未巡检</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" :width="compact ? 108 : 132" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="edit(row)">配置</el-button>
            <el-button link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div class="table-state">
            <EmptyState
              title="还没有项目"
              description="新增被巡检系统后即可配置登录、发现页面并发起巡检。"
              action-text="新增项目"
              @action="create"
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
import { ElMessage, ElMessageBox } from 'element-plus';
import type { ProjectDto } from '@shared';
import { projectsApi } from '@/api/projects';
import { toastError } from '@/api/client';
import { useCompactColumns } from '@/composables/useCompactColumns';
import { formatShortTime } from '@/utils/time';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';

const router = useRouter();
const projects = ref<ProjectDto[]>([]);
const loading = ref(false);
const failed = ref(false);
const compact = useCompactColumns();

const LOGIN_LABELS: Record<string, string> = { form: '表单登录', cookie: 'Cookie', none: '免登录' };
const STATUS_LABELS: Record<string, string> = {
  pending: '排队中',
  running: '执行中',
  success: '成功',
  partial: '部分成功',
  failed: '失败',
};

const loginTypeLabel = (value: string) => LOGIN_LABELS[value] ?? value;
const statusLabel = (value: string) => STATUS_LABELS[value] ?? value;
const statusType = (value: string) =>
  value === 'success' ? 'success' : value === 'failed' ? 'danger' : value === 'partial' ? 'warning' : 'info';

/** 列表只统计已配置的增强项，空配置不显示徽标 */
function enhancementCount(row: ProjectDto): number {
  const steps = row.interactionConfig?.steps?.length ?? 0;
  const expectations = row.apiExpectations?.length ?? 0;
  const submitOn = row.interactionConfig?.submitEnabled ? 1 : 0;
  const visualOff = row.visualConfig && row.visualConfig.enabled === false ? 1 : 0;
  return steps + expectations + submitOn + visualOff;
}

async function load() {
  loading.value = true;
  failed.value = false;
  try {
    projects.value = await projectsApi.list();
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}

function create(): void {
  void router.push({ name: 'project-create' });
}

function edit(row: ProjectDto): void {
  void router.push({ name: 'project-edit', params: { id: row.id } });
}

async function remove(row: ProjectDto) {
  try {
    await ElMessageBox.confirm(`确认删除项目「${row.name}」？其巡检记录也会一并删除。`, '删除确认', {
      type: 'warning',
    });
  } catch {
    return;
  }
  try {
    await projectsApi.remove(row.id);
    ElMessage.success('已删除');
    await load();
  } catch (err) {
    toastError(err);
  }
}

onMounted(load);
</script>
