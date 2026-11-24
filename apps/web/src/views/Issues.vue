<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1 class="page-title">异常列表</h1>
        <p class="page-desc">规则引擎检测出的页面异常，按严重度排序</p>
      </div>
    </header>

    <div class="card">
      <div class="table-toolbar">
        <span class="table-toolbar__meta">共 {{ issues.length }} 条异常</span>
        <div class="table-toolbar__actions">
          <el-select v-model="severity" placeholder="严重度" clearable class="filter-severity" @change="load">
            <el-option label="高危" value="high" />
            <el-option label="中危" value="medium" />
            <el-option label="低危" value="low" />
          </el-select>
          <el-select v-model="type" placeholder="异常类型" clearable class="filter-type" @change="load">
            <el-option v-for="(label, key) in TYPE_LABELS" :key="key" :label="label" :value="key" />
          </el-select>
          <el-button :loading="loading" @click="load">刷新</el-button>
        </div>
      </div>

      <ErrorState
        v-if="failed"
        title="异常列表加载失败"
        description="无法连接服务或接口返回异常，请检查后端服务后重试。"
        :loading="loading"
        @retry="load"
      />
      <LoadingState v-else-if="loading && issues.length === 0" :rows="5" label="正在加载异常列表" />
      <el-table v-else :data="issues" row-key="id" class="issues-table" @row-click="openDetail">
        <el-table-column label="异常标题" :min-width="compact ? 180 : 260" :fixed="compact ? false : 'left'">
          <template #default="{ row }">
            <span class="truncate" :title="row.title">{{ row.title }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="类型" width="150">
          <template #default="{ row }">
            <el-tag size="small" type="info" effect="plain">{{ TYPE_LABELS[row.type] ?? row.type }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="严重度" width="100">
          <template #default="{ row }">
            <span class="severity" :class="`severity--${row.severity}`">
              <span class="severity__dot" aria-hidden="true" />
              {{ SEVERITY_LABELS[row.severity] ?? row.severity }}
            </span>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="项目" min-width="160">
          <template #default="{ row }">
            <span class="truncate" :title="row.projectName ?? ''">{{ row.projectName ?? '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="页面" min-width="180">
          <template #default="{ row }">
            <span class="mono truncate" :title="row.url">{{ shortPath(row.url) }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="AI 诊断" width="110">
          <template #default="{ row }">
            <el-tag
              size="small"
              effect="plain"
              :type="row.aiStatus === 'done' ? 'success' : row.aiStatus === 'failed' ? 'danger' : 'info'"
            >
              {{ AI_LABELS[row.aiStatus] ?? row.aiStatus }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" :width="compact ? 80 : 88" fixed="right">
          <template #default="{ row }">
            <!-- 行本身可点开抽屉；按钮阻止冒泡，避免按钮点击同时触发 row-click 造成重复请求 -->
            <el-button link type="primary" @click.stop="openDetail(row)">查看</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div class="table-state">
            <EmptyState
              v-if="hasFilter"
              title="没有符合条件的异常"
              description="当前严重度与类型组合下没有结果，可清除筛选查看全部异常。"
              action-text="清除筛选"
              @action="clearFilter"
            />
            <EmptyState
              v-else
              title="暂无异常"
              description="完成一次巡检后，规则引擎检测出的异常会出现在这里。"
            />
          </div>
        </template>
      </el-table>
    </div>

    <el-drawer v-model="drawerVisible" title="异常详情" size="720px">
      <template v-if="detail">
        <section class="drawer-section">
          <h2 class="drawer-section__title">摘要</h2>
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item label="标题">{{ detail.title }}</el-descriptions-item>
            <el-descriptions-item label="类型">
              {{ TYPE_LABELS[detail.type] ?? detail.type }}
              <span class="severity" :class="`severity--${detail.severity}`">
                <span class="severity__dot" aria-hidden="true" />
                {{ SEVERITY_LABELS[detail.severity] }}
              </span>
            </el-descriptions-item>
            <el-descriptions-item label="项目">{{ detail.projectName ?? '-' }}</el-descriptions-item>
            <el-descriptions-item label="页面">
              <span class="mono">{{ detail.url }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="元素">
              <span class="mono">{{ detail.selector ?? '-' }}</span>
              <span v-if="detail.elementText" class="muted"> · {{ detail.elementText }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="描述">{{ detail.description }}</el-descriptions-item>
            <el-descriptions-item label="检测时间">{{ formatDateTime(detail.createdAt) }}</el-descriptions-item>
          </el-descriptions>
        </section>

        <section class="drawer-section">
          <h2 class="drawer-section__title">证据</h2>
          <div v-if="detail.screenshotUrl" class="shot-block">
            <el-image
              :src="detail.screenshotUrl"
              :preview-src-list="[detail.screenshotUrl]"
              fit="contain"
              class="shot"
              preview-teleported
            />
            <div v-if="detail.bbox" class="bbox-hint">
              异常位置：x={{ detail.bbox.x }} y={{ detail.bbox.y }} w={{ detail.bbox.width }} h={{ detail.bbox.height }}
            </div>
          </div>
          <p v-else class="muted">该异常没有关联截图。</p>

          <h3 class="evidence-title">规则输出</h3>
          <pre class="evidence">{{ JSON.stringify(detail.evidence, null, 2) }}</pre>

          <el-collapse v-if="consoleLog.length || networkLog.length">
            <el-collapse-item :title="`Console 证据（${consoleLog.length} 条）`" name="console">
              <pre class="evidence">{{ consoleText }}</pre>
            </el-collapse-item>
            <el-collapse-item :title="`Network 证据（${networkLog.length} 条）`" name="network">
              <pre class="evidence">{{ networkText }}</pre>
            </el-collapse-item>
          </el-collapse>
        </section>

        <section class="drawer-section">
          <h2 class="drawer-section__title">AI 诊断</h2>
          <template v-if="detail.diagnosis">
            <dl class="diagnosis">
              <dt>根因</dt>
              <dd>{{ detail.diagnosis.rootCause ?? '-' }}</dd>
              <dt>修复建议</dt>
              <dd>{{ detail.diagnosis.suggestion ?? '-' }}</dd>
            </dl>
            <p class="muted">
              置信度 {{ detail.diagnosis.confidence }} · 模型 {{ detail.diagnosis.model ?? '-' }}
            </p>
          </template>
          <el-alert v-else type="info" :closable="false" show-icon title="尚未进行 AI 诊断（阶段 4 交付）" />
        </section>
      </template>
      <LoadingState v-else variant="card" :rows="6" label="正在加载异常详情" />
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { ConsoleEntry, IssueDto, NetworkEntry } from '@shared';
import { issuesApi, pagesApi, type IssueDetail } from '@/api/issues';
import { useCompactColumns } from '@/composables/useCompactColumns';
import { formatDateTime } from '@/utils/time';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';

const route = useRoute();
const issues = ref<IssueDto[]>([]);
const loading = ref(false);
const failed = ref(false);
const severity = ref<string>('');
const type = ref<string>('');
const drawerVisible = ref(false);
const detail = ref<IssueDetail | null>(null);
const consoleLog = ref<ConsoleEntry[]>([]);
const networkLog = ref<NetworkEntry[]>([]);
const compact = useCompactColumns();

const hasFilter = computed(() => Boolean(severity.value || type.value));

const consoleText = computed(() =>
  consoleLog.value.length
    ? consoleLog.value
        .map((entry, index) => `${index + 1}. [${entry.type}] ${entry.text}${entry.url ? ` (${entry.url})` : ''}`)
        .join('\n')
    : '（无）',
);

const networkText = computed(() =>
  networkLog.value.length
    ? networkLog.value
        .map((entry, index) => {
          const status = entry.status ? `HTTP ${entry.status}` : `失败 ${entry.failure ?? ''}`;
          return `${index + 1}. ${entry.method ?? 'GET'} ${entry.url} → ${status}`;
        })
        .join('\n')
    : '（无）',
);

const TYPE_LABELS: Record<string, string> = {
  blank: '白屏/主体缺失',
  overflow: '水平溢出',
  'main-area': '主区域尺寸异常',
  'out-of-viewport': '元素超出视口',
  overlap: '元素遮挡',
  'image-broken': '图片加载失败',
  'console-error': 'Console 错误',
  'network-error': '接口/请求异常',
};
const SEVERITY_LABELS: Record<string, string> = { high: '高危', medium: '中危', low: '低危' };
const AI_LABELS: Record<string, string> = {
  none: '未诊断',
  pending: '诊断中',
  done: '已诊断',
  failed: '诊断失败',
  skipped: '已跳过',
};

const shortPath = (url: string) => {
  try {
    const u = new URL(url);
    return u.pathname;
  } catch {
    return url;
  }
};

async function load() {
  loading.value = true;
  failed.value = false;
  try {
    issues.value = await issuesApi.list({
      severity: severity.value || undefined,
      type: type.value || undefined,
      limit: 200,
    });
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}

function clearFilter() {
  severity.value = '';
  type.value = '';
  void load();
}

async function openDetail(row: IssueDto) {
  // 行点击与操作列「查看」可能各触发一次，同一条已打开时不重复请求
  if (drawerVisible.value && detail.value?.id === row.id) return;
  await openDetailById(row.id);
}

async function openDetailById(id: string) {
  drawerVisible.value = true;
  detail.value = null;
  consoleLog.value = [];
  networkLog.value = [];
  try {
    detail.value = await issuesApi.get(id);
    if (detail.value?.pageResultId) {
      const page = await pagesApi.get(detail.value.pageResultId);
      consoleLog.value = page.consoleLog ?? [];
      networkLog.value = page.networkLog ?? [];
    }
  } catch {
    drawerVisible.value = false;
  }
}

onMounted(async () => {
  await load();
  const focus = route.query.focus;
  if (typeof focus === 'string' && focus) await openDetailById(focus);
});
</script>

<style scoped>
.filter-severity {
  width: 130px;
}

.filter-type {
  width: 170px;
}

@media (max-width: 767px) {
  /* 窄屏筛选控件各占一半宽度，与刷新按钮换行右对齐 */
  .filter-severity,
  .filter-type {
    width: calc(50% - var(--uiai-space-1));
  }
}

.issues-table :deep(.el-table__row) {
  cursor: pointer;
}

.shot-block {
  margin-bottom: var(--uiai-space-4);
}

.shot {
  width: 100%;
  max-height: 320px;
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-xs);
}

.bbox-hint {
  margin-top: var(--uiai-space-2);
  font: var(--uiai-font-caption);
  color: var(--uiai-text-3);
}

.evidence-title {
  margin: var(--uiai-space-4) 0 var(--uiai-space-2);
  font: var(--uiai-font-caption);
  font-weight: 600;
  color: var(--uiai-text-2);
}

.evidence {
  margin: 0;
  padding: var(--uiai-space-3);
  max-height: 240px;
  overflow: auto;
  background: var(--uiai-surface-subtle);
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-xs);
  font: var(--uiai-font-mono);
  white-space: pre-wrap;
}

.diagnosis {
  margin: 0 0 var(--uiai-space-2);
}

.diagnosis dt {
  font: var(--uiai-font-caption);
  font-weight: 600;
  color: var(--uiai-text-2);
}

.diagnosis dd {
  margin: var(--uiai-space-1) 0 var(--uiai-space-3);
  font: var(--uiai-font-body);
  color: var(--uiai-text);
}
</style>
