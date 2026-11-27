<template>
  <div class="page">
    <header class="page-header page-header--with-back">
      <div class="page-head-main">
        <el-button class="page-back" @click="router.push('/inspections')">返回列表</el-button>
        <div>
          <h1 class="page-title">巡检结果</h1>
          <p class="page-desc">
            <el-tag v-if="inspection?.kind === 'adhoc'" size="small" type="info" effect="plain" class="kind-tag">
              单页巡检
            </el-tag>
            <el-tag v-if="inspection?.planVersion" size="small" effect="plain" class="kind-tag">
              方案 v{{ inspection.planVersion }}
            </el-tag>
            {{ inspection?.projectName ?? '-' }} · 开始于 {{ formatShortTime(inspection?.startedAt) }} ·
            耗时 {{ durationText }}
          </p>
        </div>
      </div>
      <div class="page-head-actions">
        <el-button v-if="failureCount > 0" @click="failureDialogVisible = true">
          查看失败原因（{{ failureCount }}）
        </el-button>
        <el-button type="primary" @click="openReport">查看报告</el-button>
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
        <el-table v-else :data="sortedPages" row-key="id">
          <el-table-column type="expand" width="44">
            <template #default="{ row }">
              <div class="log-panel">
                <template v-if="interactionLogOf(row).length">
                  <h3 class="log-panel__title">交互步骤（{{ interactionLogOf(row).length }} 步）</h3>
                  <ol class="log-list">
                    <li v-for="step in interactionLogOf(row)" :key="step.stepIndex" class="log-item">
                      <span class="log-step">#{{ step.stepIndex + 1 }}</span>
                      <span class="log-label">{{ step.label || step.selector }}</span>
                      <el-tag size="small" :type="step.outcome === 'responded' || step.outcome === 'ok' ? 'success' : step.outcome === 'skipped' || step.outcome === 'refused' ? 'info' : 'danger'" effect="light">
                        {{ outcomeLabel(step.outcome) }}
                      </el-tag>
                      <span v-if="step.reason" class="log-reason">原因：{{ reasonLabel(step.reason) }}</span>
                      <span v-else-if="step.durationMs !== undefined" class="muted log-duration">{{ step.durationMs }} ms</span>
                    </li>
                  </ol>
                </template>
                <p v-else class="muted log-empty">本页未执行交互步骤（未配置、全局关闭或页面路径未匹配）。</p>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="页面" min-width="140">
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
          <el-table-column label="异常类型" width="160">
            <template #default="{ row }">
              <div v-if="pageTypes(row).length" class="issue-types" :title="pageTypes(row).map(issueTypeLabel).join('、')">
                <div class="issue-types__tags">
                  <el-tag
                    v-for="type in pageTypes(row).slice(0, 2)"
                    :key="type"
                    size="small"
                    type="danger"
                    class="issue-type-tag"
                  >
                    {{ issueTypeLabel(type) }}
                  </el-tag>
                  <span v-if="pageTypes(row).length > 2" class="muted">+{{ pageTypes(row).length - 2 }}</span>
                </div>
              </div>
              <span v-else class="muted">-</span>
            </template>
          </el-table-column>
          <el-table-column label="交互" width="104">
            <template #default="{ row }">
              <template v-if="interactionLogOf(row).length">
                <el-tag size="small" type="info" effect="plain">
                  {{ executedCount(row) }}/{{ interactionLogOf(row).length }} 执行
                </el-tag>
              </template>
              <span v-else class="muted">-</span>
            </template>
          </el-table-column>
          <el-table-column label="路由" min-width="200">
            <template #default="{ row }">
              <span class="mono truncate" :title="row.url">{{ routeUrl(row.url) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="截图 / 失败原因" min-width="160">
            <template #default="{ row }">
              <el-button
                v-if="row.error"
                link
                type="primary"
                :aria-label="`查看失败原因：${row.routeName ?? row.url}`"
                @click="failureDialogVisible = true"
              >
                查看失败原因
              </el-button>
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
          <el-table-column label="查看证据" width="96">
            <template #default="{ row }">
              <el-button
                v-if="pageIssues(row).length"
                link
                type="primary"
                :aria-label="`查看证据：${row.routeName ?? row.url}`"
                @click="openEvidence(row)"
              >
                查看证据
              </el-button>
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

      <el-dialog v-model="failureDialogVisible" title="失败原因" width="720px" append-to-body>
        <ul v-if="failureCount > 0" class="failure-list">
          <li v-if="inspection?.error" class="failure-item">
            <div class="failure-item__head">
              <span class="failure-item__page">巡检级失败</span>
              <el-tag size="small" effect="plain">{{ classifyFailure(inspection.error).label }}</el-tag>
            </div>
            <pre class="failure-text">{{ inspection.error }}</pre>
          </li>
          <li v-for="page in failedPages" :key="page.id" class="failure-item">
            <div class="failure-item__head">
              <span class="failure-item__page">{{ page.routeName ?? page.url }}</span>
              <el-tag size="small" effect="plain">{{ classifyFailure(page.error).label }}</el-tag>
            </div>
            <pre class="failure-text">{{ page.error ?? '-' }}</pre>
          </li>
        </ul>

        <p v-else class="muted">本次巡检没有失败记录。</p>

        <template #footer>
          <el-button @click="failureDialogVisible = false">关闭</el-button>
          <el-button type="primary" @click="openReport">查看巡检报告</el-button>
        </template>
      </el-dialog>

      <el-drawer v-model="evidenceDrawerVisible" title="异常证据" size="720px" append-to-body>
        <template v-if="evidencePage">
          <div class="evidence-head">
            <span class="evidence-page">{{ evidencePage.routeName ?? evidencePage.url }}</span>
            <span class="muted">共 {{ evidenceIssues.length }} 条异常</span>
          </div>
          <LoadingState v-if="evidenceLoading" :rows="4" label="正在加载异常证据" />
          <template v-else>
            <article v-for="issue in evidenceDetails" :key="issue.id" class="evidence-item">
              <div class="evidence-item__head">
                <span class="severity" :class="`severity--${issue.severity}`">
                  <span class="severity__dot" aria-hidden="true" />
                  {{ severityLabel(issue.severity) }}
                </span>
                <el-tag size="small" type="danger" class="issue-type-tag">{{ issueTypeLabel(issue.type) }}</el-tag>
                <span v-if="issue.title !== issueTypeLabel(issue.type)" class="evidence-item__title">
                  {{ issue.title }}
                </span>
              </div>
              <p class="evidence-item__desc">{{ issue.description }}</p>
              <dl v-if="issue.selector || issue.elementText" class="evidence-meta">
                <div v-if="issue.selector" class="evidence-meta__row">
                  <dt>选择器</dt>
                  <dd class="mono">{{ issue.selector }}</dd>
                </div>
                <div v-if="issue.elementText" class="evidence-meta__row">
                  <dt>元素文本</dt>
                  <dd>{{ issue.elementText }}</dd>
                </div>
              </dl>
              <el-image
                v-if="issue.screenshotUrl"
                :src="issue.screenshotUrl"
                :preview-src-list="[issue.screenshotUrl]"
                fit="contain"
                class="evidence-shot"
                preview-teleported
              />
              <details class="evidence-raw">
                <summary>原始证据</summary>
                <pre>{{ stringifyEvidence(issue.evidence) }}</pre>
              </details>
              <el-button link type="primary" @click="openIssueEvidence(issue.id)">查看完整证据</el-button>
            </article>
            <p v-if="evidenceDetails.length === 0" class="muted">
              未能加载该页异常的详细数据，请到异常列表中查看。
            </p>
          </template>
        </template>
      </el-drawer>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ISSUE_TYPE_LABELS, SEVERITY_LABELS } from '@shared';
import type { InspectionDto, InteractionStepLog, IssueDto, PageResultDto } from '@shared';
import { inspectionsApi } from '@/api/inspections';
import { issuesApi, type IssueDetail } from '@/api/issues';
import { formatShortTime } from '@/utils/time';
import { classifyFailure } from '@/utils/failure';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';

const route = useRoute();
const router = useRouter();
const inspection = ref<InspectionDto | null>(null);
const pages = ref<PageResultDto[]>([]);
const issues = ref<IssueDto[]>([]);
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

const failureDialogVisible = ref(false);
const failedPages = computed(() => pages.value.filter((page) => page.status === 'failed'));
const failureCount = computed(() => failedPages.value.length + (inspection.value?.error ? 1 : 0));

const evidenceDrawerVisible = ref(false);
const evidencePage = ref<PageResultDto | null>(null);
const evidenceIssues = ref<IssueDto[]>([]);
const evidenceDetails = ref<IssueDetail[]>([]);
const evidenceLoading = ref(false);

const pageIssueIndex = computed(() => {
  const map = new Map<string, { types: string[]; issues: IssueDto[] }>();
  for (const issue of issues.value) {
    const entry = map.get(issue.pageResultId) ?? { types: [], issues: [] };
    entry.issues.push(issue);
    if (!entry.types.includes(issue.type)) entry.types.push(issue.type);
    map.set(issue.pageResultId, entry);
  }
  return map;
});
const pageTypes = (row: PageResultDto): string[] => pageIssueIndex.value.get(row.id)?.types ?? [];
const pageIssues = (row: PageResultDto): IssueDto[] => pageIssueIndex.value.get(row.id)?.issues ?? [];
/** 有异常的页面在前，异常多的更靠前；异常数相同保持采集顺序 */
const sortedPages = computed(() =>
  [...pages.value].sort((a, b) => pageIssues(b).length - pageIssues(a).length),
);
const issueTypeLabel = (type: string) => ISSUE_TYPE_LABELS[type as keyof typeof ISSUE_TYPE_LABELS] ?? type;
const severityLabel = (severity: string) => SEVERITY_LABELS[severity as keyof typeof SEVERITY_LABELS] ?? severity;
const stringifyEvidence = (evidence: Record<string, unknown>) => JSON.stringify(evidence, null, 2);

/** 路由地址：保留路径与 hash 路由（SPA），去掉协议、主机与查询参数 */
function routeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.hash.split('?')[0]}`;
  } catch {
    return url;
  }
}

async function openEvidence(row: PageResultDto) {
  evidencePage.value = row;
  evidenceIssues.value = pageIssues(row);
  evidenceDetails.value = [];
  evidenceDrawerVisible.value = true;
  evidenceLoading.value = true;
  try {
    evidenceDetails.value = await Promise.all(evidenceIssues.value.map((issue) => issuesApi.get(issue.id)));
  } catch {
    evidenceDetails.value = [];
  } finally {
    evidenceLoading.value = false;
  }
}

function openIssueEvidence(issueId: string) {
  evidenceDrawerVisible.value = false;
  router.push(`/issues?focus=${issueId}`);
}

function openReport() {
  if (!inspection.value) return;
  failureDialogVisible.value = false;
  router.push(`/reports/${inspection.value.id}`);
}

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

const outcomeLabel = (value: string) => OUTCOME_LABELS[value] ?? value;
const reasonLabel = (value: string) => REASON_LABELS[value] ?? value;
const interactionLogOf = (row: PageResultDto): InteractionStepLog[] => row.interactionLog ?? [];
const executedCount = (row: PageResultDto) =>
  interactionLogOf(row).filter((step) => step.outcome !== 'skipped' && step.outcome !== 'refused').length;

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const id = route.params.id as string;
    const [detail, issueList] = await Promise.all([
      inspectionsApi.get(id),
      // 异常类型列依赖报告中的异常清单；异常接口失败不阻塞页面结果展示
      issuesApi.list({ inspectionId: id, limit: 500 }).catch(() => [] as IssueDto[]),
    ]);
    inspection.value = detail.inspection;
    pages.value = detail.pages;
    issues.value = issueList;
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

.kind-tag {
  margin-right: 6px;
  vertical-align: middle;
}

.page-head-actions {
  display: flex;
  flex: none;
  gap: var(--uiai-space-2);
}

.issue-types {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--uiai-space-1);
}

.issue-types__tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--uiai-space-1);
}

/* 异常类型按用户要求使用 danger 实底白字，作为标签口径的登记例外 */
.issue-type-tag {
  background-color: var(--uiai-danger);
  border-color: var(--uiai-danger);
  color: var(--uiai-surface);
}

.evidence-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--uiai-space-3);
  margin-bottom: var(--uiai-space-4);
}

.evidence-page {
  font: var(--uiai-font-title);
  color: var(--uiai-text);
}

.evidence-item {
  padding: var(--uiai-space-4) 0;
  border-bottom: 1px solid var(--uiai-border-soft);
}

.evidence-item:last-child {
  border-bottom: 0;
}

.evidence-item__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--uiai-space-2);
}

.evidence-item__title {
  font: var(--uiai-font-body);
  font-weight: var(--uiai-font-weight-medium);
  color: var(--uiai-text);
}

.evidence-item__desc {
  margin: var(--uiai-space-2) 0 0;
  font: var(--uiai-font-body);
  color: var(--uiai-text-2);
}

.evidence-meta {
  display: flex;
  flex-direction: column;
  gap: var(--uiai-space-1);
  margin: var(--uiai-space-2) 0 0;
}

.evidence-meta__row {
  display: flex;
  gap: var(--uiai-space-2);
  font: var(--uiai-font-caption);
}

.evidence-meta dt {
  flex: none;
  color: var(--uiai-text-3);
}

.evidence-meta dd {
  min-width: 0;
  margin: 0;
  color: var(--uiai-text-2);
  overflow-wrap: anywhere;
}

.evidence-shot {
  display: block;
  width: 100%;
  max-height: 220px;
  margin-top: var(--uiai-space-3);
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-sm);
}

.evidence-raw {
  margin-top: var(--uiai-space-2);
  font: var(--uiai-font-caption);
  color: var(--uiai-text-2);
}

.evidence-raw summary {
  cursor: pointer;
  color: var(--uiai-text-3);
}

.evidence-raw pre {
  max-height: 260px;
  margin: var(--uiai-space-2) 0 0;
  padding: var(--uiai-space-3);
  overflow: auto;
  background: var(--uiai-surface-subtle);
  border-radius: var(--uiai-radius-sm);
  font: var(--uiai-font-mono);
  white-space: pre-wrap;
  word-break: break-all;
}

.failure-list {
  display: flex;
  flex-direction: column;
  gap: var(--uiai-space-4);
  margin: 0;
  padding: 0;
  list-style: none;
}

.failure-item__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--uiai-space-3);
}

.failure-item__page {
  font: var(--uiai-font-body);
  font-weight: var(--uiai-font-weight-medium);
  color: var(--uiai-text);
}

.failure-text {
  margin: var(--uiai-space-2) 0 0;
  padding: var(--uiai-space-3) var(--uiai-space-4);
  border-radius: var(--uiai-radius-sm);
  background: var(--uiai-surface-subtle);
  font: var(--uiai-font-mono);
  color: var(--uiai-text-2);
  white-space: pre-wrap;
  word-break: break-all;
}

.log-panel {
  padding: var(--uiai-space-3) var(--uiai-space-4);
  background: var(--uiai-surface-subtle);
}

.log-panel__title {
  margin: 0 0 var(--uiai-space-2);
  font: var(--uiai-font-caption);
  font-weight: 600;
  color: var(--uiai-text-2);
}

.log-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.log-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--uiai-space-2);
  padding: var(--uiai-space-1) 0;
  font: var(--uiai-font-caption);
}

.log-step {
  min-width: 28px;
  color: var(--uiai-text-3);
}

.log-label {
  font: var(--uiai-font-mono);
  color: var(--uiai-text);
}

.log-reason {
  color: var(--uiai-danger);
}

.log-duration {
  font: var(--uiai-font-caption);
}

.log-empty {
  margin: 0;
  font: var(--uiai-font-caption);
}

.thumb {
  width: 120px;
  height: 68px;
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-xs);
}
</style>
