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
            <el-option v-for="(label, key) in ISSUE_TYPE_LABELS" :key="key" :label="label" :value="key" />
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
        <el-table-column v-if="!compact" label="类型" width="172">
          <template #default="{ row }">
            <el-tag size="small" type="info" effect="plain">{{ typeLabel(row.type) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="严重度" width="100">
          <template #default="{ row }">
            <span class="severity" :class="`severity--${row.severity}`">
              <span class="severity__dot" aria-hidden="true" />
              {{ severityLabel(row.severity) }}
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
          <el-descriptions :column="1" border size="small" label-width="88px">
            <el-descriptions-item label="标题">{{ detail.title }}</el-descriptions-item>
            <el-descriptions-item label="类型">
              {{ typeLabel(detail.type) }}
              <span class="severity" :class="`severity--${detail.severity}`">
                <span class="severity__dot" aria-hidden="true" />
                {{ severityLabel(detail.severity) }}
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

          <template v-if="visualEvidence">
            <h3 class="evidence-title">视觉差异区域（{{ visualEvidence.clusters.length }} 处）</h3>
            <p class="evidence-hint">
              差异像素占比 {{ formatRatio(visualEvidence.ratio) }}（阈值 {{ formatRatio(visualEvidence.threshold) }}，像素容差
              {{ visualEvidence.pixelTolerance }}）
              <template v-if="visualEvidence.baselineWidth">
                · 基线尺寸 {{ visualEvidence.baselineWidth }}×{{ visualEvidence.baselineHeight }}
              </template>
            </p>
            <ul class="cluster-list">
              <li v-for="(cluster, index) in visualEvidence.clusters" :key="index" class="cluster">
                <div class="cluster__meta">
                  <span class="cluster__title">区域 {{ index + 1 }}</span>
                  <span class="mono muted">
                    x={{ cluster.bbox.x }} y={{ cluster.bbox.y }} {{ cluster.bbox.width }}×{{ cluster.bbox.height }} ·
                    {{ cluster.pixels }} px
                  </span>
                </div>
                <el-image
                  v-if="cropUrl(cluster.cropIndex ?? index)"
                  :src="cropUrl(cluster.cropIndex ?? index) as string"
                  :preview-src-list="[cropUrl(cluster.cropIndex ?? index) as string]"
                  fit="contain"
                  class="cluster__crop"
                  preview-teleported
                >
                  <template #error>
                    <span class="muted cluster__crop-fallback">该区域没有裁剪图</span>
                  </template>
                </el-image>
                <span v-else class="muted">该区域没有裁剪图</span>
              </li>
            </ul>
          </template>

          <template v-if="interactionEvidence">
            <h3 class="evidence-title">交互信号</h3>
            <div class="signal-grid">
              <span
                v-for="signal in SIGNALS"
                :key="signal.key"
                class="signal"
                :class="{ 'signal--on': Boolean(interactionEvidence.signals?.[signal.key]) }"
              >
                {{ signal.label }}：{{ interactionEvidence.signals?.[signal.key] ? '有' : '无' }}
              </span>
            </div>
            <dl class="kv">
              <dt>步骤</dt>
              <dd>
                #{{ interactionEvidence.stepIndex + 1 }}
                <template v-if="interactionEvidence.label"> · {{ interactionEvidence.label }}</template>
                <template v-if="interactionEvidence.stepType">（{{ interactionEvidence.stepType === 'submit' ? '表单提交' : '点击' }}）</template>
              </dd>
              <dt>页面路径</dt>
              <dd class="mono">{{ interactionEvidence.routePath ?? '-' }}</dd>
              <dt>结果</dt>
              <dd>{{ outcomeLabel(interactionEvidence.outcome) }}</dd>
              <template v-if="stepLog?.reason">
                <dt>拒绝/跳过原因</dt>
                <dd>{{ reasonLabel(stepLog.reason) }}</dd>
              </template>
              <template v-if="interactionEvidence.request">
                <dt>提交请求</dt>
                <dd class="mono">
                  {{ interactionEvidence.request.method ?? 'GET' }} {{ interactionEvidence.request.url }}
                  <template v-if="interactionEvidence.request.status"> → HTTP {{ interactionEvidence.request.status }}</template>
                  <template v-else-if="interactionEvidence.request.failure"> → 失败 {{ interactionEvidence.request.failure }}</template>
                </dd>
              </template>
              <template v-if="interactionEvidence.feedback?.text">
                <dt>可见反馈</dt>
                <dd>{{ interactionEvidence.feedback.text }}</dd>
              </template>
            </dl>
          </template>

          <template v-if="apiEvidence">
            <h3 class="evidence-title">接口结构命中字段</h3>
            <p class="evidence-hint">
              <span class="mono">{{ apiEvidence.method }} {{ apiEvidence.url }}</span>
              · HTTP {{ apiEvidence.status }}
              <template v-if="apiEvidence.expectation"> · 期望「{{ apiEvidence.expectation }}」</template>
            </p>
            <el-table v-if="apiEvidence.mismatches?.length" :data="apiEvidence.mismatches" size="small" class="mismatch-table">
              <el-table-column prop="path" label="字段路径" min-width="160">
                <template #default="{ row }"><span class="mono">{{ row.path }}</span></template>
              </el-table-column>
              <el-table-column prop="expected" label="期望类型" width="110" />
              <el-table-column prop="actual" label="实际" width="110" />
            </el-table>
            <p v-else class="muted">该接口未命中字段级差异。</p>
            <template v-if="apiEvidence.bodyPreview">
              <h4 class="evidence-title evidence-title--sub">
                响应预览{{ apiEvidence.bodyTruncated ? '（已截断）' : '' }}
              </h4>
              <pre class="evidence">{{ apiEvidence.bodyPreview }}</pre>
            </template>
          </template>

          <el-collapse class="evidence-collapse">
            <el-collapse-item :title="`原始证据 JSON（${evidenceKindLabel}）`" name="raw">
              <pre class="evidence">{{ JSON.stringify(detail.evidence, null, 2) }}</pre>
            </el-collapse-item>
            <el-collapse-item v-if="consoleLog.length" :title="`Console 证据（${consoleLog.length} 条）`" name="console">
              <pre class="evidence">{{ consoleText }}</pre>
            </el-collapse-item>
            <el-collapse-item v-if="networkLog.length" :title="`Network 证据（${networkLog.length} 条）`" name="network">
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
import {
  ISSUE_TYPE_LABELS,
  SEVERITY_LABELS,
  type ConsoleEntry,
  type InteractionStepLog,
  type IssueDto,
  type NetworkEntry,
} from '@shared';
import {
  issuesApi,
  pagesApi,
  type ApiStructureEvidence,
  type InteractionEvidence,
  type IssueDetail,
  type VisualDiffEvidence,
} from '@/api/issues';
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
const pageLog = ref<InteractionStepLog[]>([]);
const compact = useCompactColumns();

const hasFilter = computed(() => Boolean(severity.value || type.value));

const AI_LABELS: Record<string, string> = {
  none: '未诊断',
  pending: '诊断中',
  done: '已诊断',
  failed: '诊断失败',
  skipped: '已跳过',
};

const SIGNALS = [
  { key: 'domChanged', label: 'DOM 变化' },
  { key: 'networkSent', label: '网络请求' },
  { key: 'routeChanged', label: '路由变化' },
  { key: 'visibleFeedback', label: '可见反馈' },
] as const;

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

const evidenceObj = computed<Record<string, unknown>>(() => detail.value?.evidence ?? {});
const evidenceKind = computed(() => String(evidenceObj.value.kind ?? ''));

const visualEvidence = computed<VisualDiffEvidence | null>(() =>
  evidenceKind.value === 'visual-diff' ? (evidenceObj.value as unknown as VisualDiffEvidence) : null,
);

const interactionEvidence = computed<InteractionEvidence | null>(() =>
  evidenceKind.value === 'interaction' || evidenceKind.value === 'form-submit'
    ? (evidenceObj.value as unknown as InteractionEvidence)
    : null,
);

const apiEvidence = computed<ApiStructureEvidence | null>(() =>
  evidenceKind.value === 'api-structure' ? (evidenceObj.value as unknown as ApiStructureEvidence) : null,
);

/** 本异常对应步骤在整页交互日志中的记录，用于展示拒绝/跳过原因 */
const stepLog = computed<InteractionStepLog | null>(() => {
  const index = interactionEvidence.value?.stepIndex;
  if (index === undefined) return null;
  return pageLog.value.find((entry) => entry.stepIndex === index) ?? null;
});

const evidenceKindLabel = computed(() => {
  const kind = evidenceKind.value;
  if (kind === 'visual-diff') return '视觉差异';
  if (kind === 'interaction') return '交互信号';
  if (kind === 'form-submit') return '表单提交';
  if (kind === 'api-structure') return '接口结构';
  return kind || '规则输出';
});

const severityLabel = (value: string) =>
  SEVERITY_LABELS[value as keyof typeof SEVERITY_LABELS] ?? value;
const typeLabel = (value: string) => ISSUE_TYPE_LABELS[value as keyof typeof ISSUE_TYPE_LABELS] ?? value;
const outcomeLabel = (value?: string) => (value ? OUTCOME_LABELS[value] ?? value : '-');
const reasonLabel = (value?: string) => (value ? REASON_LABELS[value] ?? value : '-');
const formatRatio = (value: number) => `${(value * 100).toFixed(2)}%`;

/** 视觉差异裁剪图：仅前 3 个聚类有图，其余返回 null 由模板降级为文本 */
function cropUrl(index: number): string | null {
  const pageResultId = detail.value?.pageResultId;
  if (!pageResultId || index > 2) return null;
  return `/api/files/visual-diff/${pageResultId}/${index}`;
}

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
  pageLog.value = [];
  try {
    detail.value = await issuesApi.get(id);
    if (detail.value?.pageResultId) {
      const page = await pagesApi.get(detail.value.pageResultId);
      consoleLog.value = page.consoleLog ?? [];
      networkLog.value = page.networkLog ?? [];
      pageLog.value = page.interactionLog ?? [];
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

.evidence-title--sub {
  margin-top: var(--uiai-space-3);
}

.evidence-hint {
  margin: 0 0 var(--uiai-space-3);
  font: var(--uiai-font-caption);
  color: var(--uiai-text-3);
}

.cluster-list {
  margin: 0 0 var(--uiai-space-3);
  padding: 0;
  list-style: none;
}

.cluster {
  padding: var(--uiai-space-3);
  margin-bottom: var(--uiai-space-2);
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-sm);
  background: var(--uiai-surface-subtle);
}

.cluster__meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--uiai-space-2);
  align-items: baseline;
  margin-bottom: var(--uiai-space-2);
}

.cluster__title {
  font: var(--uiai-font-caption);
  font-weight: 600;
  color: var(--uiai-text-2);
}

.cluster__crop {
  max-width: 100%;
  max-height: 160px;
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-xs);
}

.cluster__crop-fallback {
  display: block;
  padding: var(--uiai-space-3);
  font: var(--uiai-font-caption);
}

.signal-grid {
  display: flex;
  flex-wrap: wrap;
  gap: var(--uiai-space-2);
  margin-bottom: var(--uiai-space-3);
}

.signal {
  padding: 2px var(--uiai-space-2);
  font: var(--uiai-font-caption);
  color: var(--uiai-text-3);
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-xs);
}

.signal--on {
  color: var(--uiai-primary);
  border-color: var(--uiai-border-soft);
  background: var(--uiai-primary-subtle);
}

.kv {
  margin: 0 0 var(--uiai-space-3);
}

.kv dt {
  font: var(--uiai-font-caption);
  font-weight: 600;
  color: var(--uiai-text-2);
}

.kv dd {
  margin: var(--uiai-space-1) 0 var(--uiai-space-2);
  font: var(--uiai-font-body);
  color: var(--uiai-text);
  word-break: break-all;
}

.mismatch-table {
  margin-bottom: var(--uiai-space-3);
}

.evidence-collapse {
  margin-top: var(--uiai-space-4);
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
