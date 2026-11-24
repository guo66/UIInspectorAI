<template>
  <div class="page">
    <header class="page-header page-header--with-back">
      <div class="page-head-main">
        <el-button class="page-back" @click="router.back()">返回</el-button>
        <div>
          <h1 class="page-title">巡检报告</h1>
          <p class="page-desc">
            {{ report?.inspection.projectName ?? '-' }} ·
            {{ formatShortTime(report?.inspection.startedAt) }} 发起 ·
            生成于 {{ formatShortTime(report?.generatedAt) }}
          </p>
        </div>
      </div>
      <el-button type="primary" :disabled="!id" @click="exportReport">导出 JSON</el-button>
    </header>

    <div v-if="errorMsg" class="card">
      <ErrorState title="报告加载失败" :description="errorMsg" :loading="loading" @retry="load" />
    </div>

    <LoadingState v-else-if="loading && !report" variant="page" :rows="6" label="正在加载报告" />

    <template v-else>
      <section class="summary-strip" aria-label="报告摘要">
        <div class="summary-cell">
          <span class="summary-label">巡检状态</span>
          <span class="summary-value">
            <el-tag v-if="report" :type="statusType(report.inspection.status)" effect="light">
              {{ statusLabel(report.inspection.status) }}
            </el-tag>
            <span v-else class="muted">-</span>
          </span>
        </div>
        <div class="summary-cell">
          <span class="summary-label">页面通过率</span>
          <span class="summary-value">
            {{ report?.inspection.passedPages ?? 0 }}/{{ report?.inspection.totalPages ?? 0 }}
          </span>
        </div>
        <div class="summary-cell">
          <span class="summary-label">异常总数</span>
          <span class="summary-value">{{ report?.summary.totalIssues ?? 0 }}</span>
        </div>
        <div class="summary-cell">
          <span class="summary-label">高危异常</span>
          <span class="summary-value">{{ report?.inspection.highCount ?? 0 }}</span>
        </div>
      </section>

      <div class="report-grid section-gap">
        <div class="report-main">
          <section class="card">
            <div class="section-head">
              <h2 class="section-head__title">页面巡检结果</h2>
              <span class="section-head__meta">共 {{ report?.pages?.length ?? 0 }} 个页面</span>
            </div>
            <el-table :data="report?.pages ?? []" row-key="id">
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
              <el-table-column label="耗时" width="100">
                <template #default="{ row }">
                  <span class="muted">{{ row.loadMs ? row.loadMs + ' ms' : '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column label="异常" width="80">
                <template #default="{ row }">
                  <el-tag v-if="row.issueCount > 0" size="small" type="danger" effect="light">{{ row.issueCount }}</el-tag>
                  <span v-else class="muted">0</span>
                </template>
              </el-table-column>
              <el-table-column label="地址" min-width="220">
                <template #default="{ row }">
                  <span class="mono truncate" :title="row.url">{{ row.url }}</span>
                </template>
              </el-table-column>
              <el-table-column label="失败原因" min-width="180">
                <template #default="{ row }">
                  <span v-if="row.error" class="text-danger truncate" :title="row.error">{{ row.error }}</span>
                  <span v-else class="muted">-</span>
                </template>
              </el-table-column>
              <template #empty>
                <div class="table-state">
                  <EmptyState title="没有页面结果" description="本次巡检未采集到页面数据。" />
                </div>
              </template>
            </el-table>
          </section>

          <section class="card">
            <div class="section-head">
              <h2 class="section-head__title">异常清单</h2>
              <span class="section-head__meta">
                共 {{ report?.summary.totalIssues ?? 0 }} 条 · 高危 {{ report?.inspection.highCount ?? 0 }}
              </span>
            </div>
            <div v-if="!severityGroups.length" class="table-state">
              <EmptyState title="未发现异常" description="本次巡检未检测到规则命中的异常。" />
            </div>
            <div v-else>
              <div v-for="group in severityGroups" :key="group.severity" class="severity-group">
                <div class="severity-group__head">
                  <span class="severity" :class="`severity--${group.severity}`">
                    <span class="severity__dot" aria-hidden="true" />
                    {{ SEVERITY_LABELS[group.severity] }}
                  </span>
                  <span class="muted">{{ group.items.length }} 条</span>
                </div>
                <el-table :data="group.items" row-key="id">
                  <el-table-column label="异常标题" min-width="240">
                    <template #default="{ row }">
                      <span class="truncate" :title="row.title">{{ row.title }}</span>
                    </template>
                  </el-table-column>
                  <el-table-column label="类型" width="140">
                    <template #default="{ row }">
                      <el-tag size="small" type="info" effect="plain">{{ TYPE_LABELS[row.type] ?? row.type }}</el-tag>
                    </template>
                  </el-table-column>
                  <el-table-column label="页面" min-width="160">
                    <template #default="{ row }">
                      <span class="mono truncate" :title="row.url">{{ shortPath(row.url) }}</span>
                    </template>
                  </el-table-column>
                  <el-table-column label="AI 诊断" width="110">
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
                  <el-table-column label="操作" width="96" fixed="right">
                    <template #default="{ row }">
                      <el-button link type="primary" @click="router.push(`/issues?focus=${row.id}`)">看证据</el-button>
                    </template>
                  </el-table-column>
                </el-table>
              </div>
            </div>
          </section>

          <section class="card">
            <div class="section-head">
              <h2 class="section-head__title">AI 诊断</h2>
              <span class="section-head__meta">
                已诊断 {{ report?.summary.diagnosedCount ?? 0 }} 条 · 失败 {{ report?.summary.aiFailedCount ?? 0 }} 条
              </span>
            </div>
            <div class="card-body">
              <dl class="meta-list meta-list--inline">
                <div class="meta-list__row">
                  <dt class="meta-list__key">覆盖率</dt>
                  <dd class="meta-list__value">{{ aiCoverageText }}</dd>
                </div>
              </dl>
              <p class="muted">
                逐条根因与修复建议在异常详情中查看（异常清单「看证据」入口）。
              </p>
            </div>
          </section>

          <section class="card">
            <div class="section-head">
              <h2 class="section-head__title">附录 · 统计</h2>
              <span class="section-head__meta">按类型与页面分布</span>
            </div>
            <div class="card-body">
              <div class="appendix-block">
                <span class="summary-label">按类型</span>
                <div class="tag-row">
                  <el-tag v-for="item in report?.summary.byType ?? []" :key="item.type" type="info" effect="plain">
                    {{ TYPE_LABELS[item.type] ?? item.type }} {{ item.count }}
                  </el-tag>
                  <span v-if="!report?.summary.byType?.length" class="muted">无</span>
                </div>
              </div>
              <div class="appendix-block">
                <span class="summary-label">按页面</span>
                <div class="tag-row">
                  <el-tag v-for="item in report?.summary.byPage ?? []" :key="item.url + item.routeName" type="info" effect="plain">
                    {{ item.routeName ?? item.url }} {{ item.count }}
                  </el-tag>
                  <span v-if="!report?.summary.byPage?.length" class="muted">无</span>
                </div>
              </div>
            </div>
          </section>
        </div>

        <aside class="report-aside">
          <section class="card">
            <div class="section-head"><h2 class="section-head__title">项目信息</h2></div>
            <dl class="meta-list">
              <div class="meta-list__row">
                <dt class="meta-list__key">项目</dt>
                <dd class="meta-list__value">{{ report?.inspection.projectName ?? '-' }}</dd>
              </div>
              <div class="meta-list__row">
                <dt class="meta-list__key">巡检 ID</dt>
                <dd class="meta-list__value mono">{{ id }}</dd>
              </div>
              <div class="meta-list__row">
                <dt class="meta-list__key">状态</dt>
                <dd class="meta-list__value">{{ statusLabel(report?.inspection.status) }}</dd>
              </div>
            </dl>
          </section>

          <section class="card">
            <div class="section-head"><h2 class="section-head__title">时间</h2></div>
            <dl class="meta-list">
              <div class="meta-list__row">
                <dt class="meta-list__key">开始</dt>
                <dd class="meta-list__value">{{ formatDateTime(report?.inspection.startedAt) }}</dd>
              </div>
              <div class="meta-list__row">
                <dt class="meta-list__key">结束</dt>
                <dd class="meta-list__value">{{ formatDateTime(report?.inspection.finishedAt) }}</dd>
              </div>
              <div class="meta-list__row">
                <dt class="meta-list__key">生成</dt>
                <dd class="meta-list__value">{{ formatDateTime(report?.generatedAt) }}</dd>
              </div>
            </dl>
          </section>

          <section class="card">
            <div class="section-head"><h2 class="section-head__title">导出说明</h2></div>
            <div class="card-body">
              <p class="muted">
                导出内容为本次巡检的完整 JSON（巡检信息、页面结果、异常与 AI 诊断），文件名含巡检 ID，可用于归档或二次分析。
              </p>
              <el-button :disabled="!id" @click="exportReport">导出 JSON</el-button>
            </div>
          </section>
        </aside>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { reportsApi, type ReportPayload } from '@/api/reports';
import { formatDateTime, formatShortTime } from '@/utils/time';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';

const route = useRoute();
const router = useRouter();
const id = computed(() => route.params.id as string | undefined);
const report = ref<ReportPayload | null>(null);
const loading = ref(false);
const errorMsg = ref('');

const SEVERITY_LABELS: Record<string, string> = { high: '高危', medium: '中危', low: '低危' };
const TYPE_LABELS: Record<string, string> = {
  blank: '白屏',
  overflow: '水平溢出',
  'main-area': '主区域尺寸',
  'out-of-viewport': '元素超出视口',
  overlap: '元素遮挡',
  'image-broken': '破图',
  'console-error': 'Console 错误',
  'network-error': '接口异常',
};
const AI_LABELS: Record<string, string> = {
  none: '未诊断',
  pending: '诊断中',
  done: '已诊断',
  failed: '失败',
  skipped: '已跳过',
};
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

/** 异常清单按严重度分组（高→中→低），空组不渲染 */
const severityGroups = computed(() => {
  const issues = report.value?.issues ?? [];
  return (['high', 'medium', 'low'] as const)
    .map((severity) => ({ severity, items: issues.filter((issue) => issue.severity === severity) }))
    .filter((group) => group.items.length > 0);
});

const aiCoverageText = computed(() => {
  const diagnosed = report.value?.summary.diagnosedCount ?? 0;
  const total = report.value?.summary.totalIssues ?? 0;
  if (total === 0) return '本次无异常需要诊断';
  return `${diagnosed}/${total}`;
});

const shortPath = (url: string) => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

function exportReport() {
  if (!id.value) return;
  window.open(reportsApi.exportUrl(id.value), '_blank');
  ElMessage.success('已开始下载报告 JSON');
}

async function load() {
  if (!id.value) return;
  loading.value = true;
  errorMsg.value = '';
  try {
    report.value = await reportsApi.get(id.value);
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

.appendix-block + .appendix-block {
  margin-top: var(--uiai-space-3);
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--uiai-space-2);
  margin-top: var(--uiai-space-2);
}

.meta-list--inline {
  padding: 0;
}

@media print {
  .page-header :deep(.el-button) {
    display: none;
  }
}
</style>
