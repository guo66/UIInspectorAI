<template>
  <section class="form-section">
    <h2 class="form-section__title">视觉基线</h2>
    <p class="form-hint">
      基线是每个页面的比对基准。首次巡检成功页会自动建立基线；此处可用历史成功截图人工覆盖，覆盖后立即生效。
    </p>

    <div class="baseline-toolbar">
      <el-select
        v-model="overrideRoutePath"
        placeholder="选择要覆盖基线的页面"
        class="baseline-toolbar__route"
        :disabled="baselinesLoading || candidateLoading"
      >
        <el-option v-for="route in routes" :key="route.path" :label="routeOptionLabel(route)" :value="route.path" />
      </el-select>
      <el-button
        type="primary"
        :loading="overrideLoading"
        :disabled="!overrideRoutePath || candidates.length === 0"
        @click="applyOverride"
      >
        用所选巡检截图覆盖
      </el-button>
      <el-button :loading="baselinesLoading" @click="reload">刷新</el-button>
    </div>

    <el-select
      v-if="overrideRoutePath"
      v-model="selectedPageResultId"
      placeholder="选择该页面的成功巡检截图"
      class="baseline-toolbar__shot"
      :loading="candidateLoading"
      :disabled="candidateLoading || candidates.length === 0"
    >
      <el-option
        v-for="candidate in candidates"
        :key="candidate.pageResultId"
        :label="candidateLabel(candidate)"
        :value="candidate.pageResultId"
      />
    </el-select>
    <p v-if="overrideRoutePath && !candidateLoading && candidates.length === 0" class="form-hint">
      {{ candidateHint }}
    </p>

    <ErrorState
      v-if="failed"
      title="基线列表加载失败"
      description="无法连接服务或接口返回异常，请检查后端服务后重试。"
      :loading="baselinesLoading"
      @retry="reload"
    />
    <LoadingState v-else-if="baselinesLoading && baselines.length === 0" :rows="3" label="正在加载基线列表" />
    <el-table v-else :data="baselines" row-key="id" size="small" class="baseline-table">
      <el-table-column label="预览" width="108">
        <template #default="{ row }">
          <el-image
            :src="baselineImageUrl(row)"
            fit="cover"
            class="baseline-thumb"
            :preview-src-list="[baselineImageUrl(row)]"
            preview-teleported
          />
        </template>
      </el-table-column>
      <el-table-column label="页面" min-width="150">
        <template #default="{ row }">
          <div class="baseline-route">
            <span class="truncate" :title="row.routePath">{{ row.routeName ?? row.routePath }}</span>
            <span class="mono muted truncate" :title="row.routePath">{{ row.routePath }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="尺寸" width="96">
        <template #default="{ row }">{{ row.width }}×{{ row.height }}</template>
      </el-table-column>
      <el-table-column label="来源" width="104">
        <template #default="{ row }">
          <el-tag size="small" :type="row.source === 'manual' ? 'warning' : 'info'" effect="light">
            {{ row.source === 'manual' ? '人工覆盖' : '自动建立' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="更新时间" width="130">
        <template #default="{ row }">
          <span class="muted">{{ formatShortTime(row.updatedAt) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="" width="64" align="right">
        <template #default="{ row }">
          <el-button link type="danger" @click="removeBaseline(row)">删除</el-button>
        </template>
      </el-table-column>
      <template #empty>
        <div class="table-state table-state--compact">
          <EmptyState
            dense
            title="还没有基线"
            description="完成一次成功的巡检后，各页面会自动建立基线；也可用历史成功截图人工覆盖。"
          />
        </div>
      </template>
    </el-table>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { VisualBaselineDto } from '@shared';
import { baselinesApi } from '@/api/projects';
import { inspectionsApi } from '@/api/inspections';
import { ApiError, toastError } from '@/api/client';
import { formatShortTime } from '@/utils/time';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';

interface Candidate {
  pageResultId: string;
  label: string;
  capturedAt: string;
}

const props = defineProps<{
  projectId: string;
  routes: { name: string; path: string }[];
  /** 父组件保存成功后递增，用于刷新基线（routes 可能已变化） */
  refreshKey?: number;
}>();

const baselines = ref<VisualBaselineDto[]>([]);
const baselinesLoading = ref(false);
const failed = ref(false);
const overrideRoutePath = ref('');
const selectedPageResultId = ref('');
const candidates = ref<Candidate[]>([]);
const candidateLoading = ref(false);
const candidateHint = ref('');
const overrideLoading = ref(false);

const routeOptionLabel = (route: { name: string; path: string }) =>
  route.name ? `${route.name}（${route.path}）` : route.path;

const candidateLabel = (candidate: Candidate) => `${candidate.label} · ${formatShortTime(candidate.capturedAt)}`;

/**
 * 基线图片 URL 附带 `?v=<updatedAt>`：覆盖后同一路由的图片地址变化，
 * 避免浏览器命中旧缓存导致仍显示上一版基线（设计 §6-7）。
 */
function baselineImageUrl(baseline: VisualBaselineDto): string {
  const separator = baseline.imageUrl.includes('?') ? '&' : '?';
  return `${baseline.imageUrl}${separator}v=${encodeURIComponent(baseline.updatedAt)}`;
}

async function loadBaselines() {
  baselinesLoading.value = true;
  failed.value = false;
  try {
    baselines.value = await baselinesApi.list(props.projectId);
  } catch {
    failed.value = true;
  } finally {
    baselinesLoading.value = false;
  }
}

async function loadCandidates() {
  candidates.value = [];
  candidateHint.value = '';
  selectedPageResultId.value = '';
  if (!overrideRoutePath.value) return;

  candidateLoading.value = true;
  try {
    const [latest] = await inspectionsApi.list({ projectId: props.projectId, limit: 1 });
    if (!latest) {
      candidateHint.value = '该项目还没有巡检记录，请先完成一次巡检后再覆盖基线。';
      return;
    }
    const data = await inspectionsApi.get(latest.id);
    const matched = data.pages
      .filter((page) => page.status === 'success' && page.screenshotUrl)
      .map((page) => ({
        pageResultId: page.id,
        label: page.routeName ?? page.url,
        capturedAt: latest.finishedAt ?? latest.startedAt ?? '',
      }));
    candidates.value = matched;
    if (matched.length === 0) {
      candidateHint.value = '最近一次巡检没有成功的页面截图，请先完成一次成功巡检后再覆盖基线。';
    } else if (matched.length === 1) {
      selectedPageResultId.value = matched[0].pageResultId;
    }
  } catch (error) {
    candidateHint.value =
      error instanceof ApiError ? `读取巡检记录失败：${error.message}` : '读取巡检记录失败，请稍后重试。';
  } finally {
    candidateLoading.value = false;
  }
}

async function applyOverride() {
  if (!overrideRoutePath.value || !selectedPageResultId.value) return;
  overrideLoading.value = true;
  try {
    await baselinesApi.upsert(props.projectId, {
      routePath: overrideRoutePath.value,
      pageResultId: selectedPageResultId.value,
    });
    ElMessage.success('基线已覆盖，下一次巡检即按新基线比对');
    await loadBaselines();
  } catch (error) {
    if (error instanceof ApiError) {
      // 服务端会说明具体原因（页面不属于该项目/截图缺失/页面路径不一致），直接展示以便处理
      ElMessage.error(error.message);
    } else {
      toastError(error);
    }
  } finally {
    overrideLoading.value = false;
  }
}

async function removeBaseline(baseline: VisualBaselineDto) {
  try {
    await ElMessageBox.confirm(
      `确认删除「${baseline.routeName ?? baseline.routePath}」的基线？删除后下一次巡检会自动重建。`,
      '删除基线',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await baselinesApi.remove(props.projectId, baseline.id);
    ElMessage.success('基线已删除');
    await loadBaselines();
  } catch (error) {
    toastError(error);
  }
}

async function reload() {
  await loadBaselines();
  if (overrideRoutePath.value) await loadCandidates();
}

watch(overrideRoutePath, () => {
  void loadCandidates();
});

watch(
  () => props.refreshKey,
  () => {
    void reload();
  },
);

void loadBaselines();
</script>

<style scoped>
.baseline-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--uiai-space-2);
  align-items: center;
  margin-bottom: var(--uiai-space-2);
}

.baseline-toolbar__route {
  width: 260px;
}

.baseline-toolbar__shot {
  width: 100%;
  max-width: 420px;
  margin-bottom: var(--uiai-space-3);
}

.baseline-thumb {
  width: 92px;
  height: 54px;
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-xs);
  background: var(--uiai-surface-subtle);
}

.baseline-route {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.table-state--compact {
  padding: var(--uiai-space-4) 0;
}

@media (max-width: 767px) {
  .baseline-toolbar__route {
    width: 100%;
  }
}
</style>
