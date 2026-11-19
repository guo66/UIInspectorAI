<template>
  <div class="page report-page" v-loading="loading">
    <div class="page-header">
      <div>
        <h2 class="page-title">巡检报告</h2>
        <p class="page-desc">
          {{ report?.inspection.projectName ?? '-' }} ·
          {{ shortTime(report?.inspection.startedAt) }} 发起 ·
          生成于 {{ shortTime(report?.generatedAt) }}
        </p>
      </div>
      <el-space>
        <el-button @click="router.back()">返回</el-button>
        <el-button type="primary" :disabled="!id" @click="exportReport">导出 JSON</el-button>
      </el-space>
    </div>

    <el-row :gutter="16">
      <el-col :span="6">
        <el-card shadow="never" class="kpi">
          <div class="k">巡检状态</div>
          <div class="v">
            <el-tag :type="statusType(report?.inspection.status)" effect="dark">
              {{ statusLabel(report?.inspection.status) }}
            </el-tag>
          </div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="never" class="kpi">
          <div class="k">页面通过率</div>
          <div class="v">{{ report?.inspection.passedPages ?? 0 }}/{{ report?.inspection.totalPages ?? 0 }}</div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="never" class="kpi">
          <div class="k">异常总数</div>
          <div class="v">{{ report?.summary.totalIssues ?? 0 }}</div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="never" class="kpi danger">
          <div class="k">高危异常</div>
          <div class="v">{{ report?.inspection.highCount ?? 0 }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" class="mt16">
      <template #header>页面巡检结果</template>
      <el-table :data="report?.pages ?? []" size="small" empty-text="无页面结果">
        <el-table-column label="页面" min-width="150">
          <template #default="{ row }">{{ row.routeName ?? '-' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'success' ? 'success' : 'danger'" effect="plain">
              {{ row.status === 'success' ? '成功' : '失败' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="耗时" width="100">
          <template #default="{ row }">{{ row.loadMs ? row.loadMs + ' ms' : '-' }}</template>
        </el-table-column>
        <el-table-column label="异常" width="80">
          <template #default="{ row }">
            <el-tag v-if="row.issueCount > 0" size="small" type="danger" effect="plain">{{ row.issueCount }}</el-tag>
            <span v-else class="muted">0</span>
          </template>
        </el-table-column>
        <el-table-column label="地址" min-width="240">
          <template #default="{ row }"><span class="mono">{{ row.url }}</span></template>
        </el-table-column>
        <el-table-column label="失败原因" min-width="200">
          <template #default="{ row }"><span class="err">{{ row.error ?? '' }}</span></template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-row :gutter="16" class="mt16">
      <el-col :span="12">
        <el-card shadow="never">
          <template #header>异常统计 · 按严重度</template>
          <el-space wrap size="large">
            <el-tag v-for="item in report?.summary.bySeverity ?? []" :key="item.severity" :type="severityTag(item.severity)" effect="dark">
              {{ SEVERITY_LABELS[item.severity] }} {{ item.count }}
            </el-tag>
          </el-space>
          <div class="sub-title">按类型</div>
          <el-space wrap>
            <el-tag v-for="item in report?.summary.byType ?? []" :key="item.type" type="info" effect="plain">
              {{ TYPE_LABELS[item.type] ?? item.type }} {{ item.count }}
            </el-tag>
            <span v-if="!report?.summary.byType.length" class="muted">无</span>
          </el-space>
          <div class="sub-title">AI 诊断覆盖</div>
          <span>已诊断 {{ report?.summary.diagnosedCount ?? 0 }} 条，失败 {{ report?.summary.aiFailedCount ?? 0 }} 条</span>
        </el-card>
      </el-col>
      <el-col :span="12">
        <el-card shadow="never">
          <template #header>异常分布 · 按页面</template>
          <div v-for="item in report?.summary.byPage ?? []" :key="item.url + item.routeName" class="page-row">
            <span class="page-name">{{ item.routeName ?? item.url }}</span>
            <el-progress
              :percentage="percentOf(item.count)"
              :stroke-width="10"
              :format="() => `${item.count} 条`"
              status="exception"
            />
          </div>
          <span v-if="!report?.summary.byPage.length" class="muted">无异常</span>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" class="mt16">
      <template #header>重点异常与 AI 诊断</template>
      <el-table :data="topIssues" empty-text="未发现异常" size="small">
        <el-table-column label="严重度" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="severityTag(row.severity)" :effect="row.severity === 'high' ? 'dark' : 'light'">
              {{ SEVERITY_LABELS[row.severity] }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="title" label="异常" min-width="220" />
        <el-table-column label="页面" width="130">
          <template #default="{ row }">
            <span class="mono">{{ shortPath(row.url) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="AI 诊断状态" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="row.aiStatus === 'done' ? 'success' : row.aiStatus === 'failed' ? 'danger' : 'info'" effect="plain">
              {{ AI_LABELS[row.aiStatus] ?? row.aiStatus }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="100">
          <template #default="{ row }">
            <el-button link type="primary" @click="router.push(`/issues?focus=${row.id}`)">看证据</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { reportsApi, type ReportPayload } from '@/api/reports';
import { toastError } from '@/api/client';

const route = useRoute();
const router = useRouter();
const id = computed(() => route.params.id as string | undefined);
const report = ref<ReportPayload | null>(null);
const loading = ref(false);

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
const severityTag = (v: string) => (v === 'high' ? 'danger' : v === 'medium' ? 'warning' : 'info');
const shortTime = (iso?: string | null) => (iso ? iso.slice(0, 19).replace('T', ' ') : '-');
const shortPath = (url: string) => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

const topIssues = computed(() => {
  const issues = [...(report.value?.issues ?? [])];
  const rank: Record<string, number> = { high: 0, medium: 1, low: 2 };
  return issues.sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9)).slice(0, 10);
});

const percentOf = (count: number) => {
  const max = Math.max(1, ...(report.value?.summary.byPage ?? []).map((p) => p.count));
  return Math.round((count / max) * 100);
};

function exportReport() {
  if (!id.value) return;
  window.open(reportsApi.exportUrl(id.value), '_blank');
  ElMessage.success('已开始下载报告 JSON');
}

onMounted(async () => {
  if (!id.value) return;
  loading.value = true;
  try {
    report.value = await reportsApi.get(id.value);
  } catch (err) {
    toastError(err);
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.kpi .k {
  color: #909399;
  font-size: 12px;
  margin-bottom: 8px;
}

.kpi .v {
  font-size: 22px;
  font-weight: 700;
}

.kpi.danger .v {
  color: #f56c6c;
}

.mt16 {
  margin-top: 16px;
}

.sub-title {
  font-size: 12px;
  color: #909399;
  margin: 14px 0 8px;
}

.page-row {
  margin-bottom: 10px;
}

.page-name {
  font-size: 12px;
  color: #606266;
}

.err {
  color: #dc2626;
  font-size: 12px;
}

@media print {
  .page-header :deep(.el-space) {
    display: none;
  }
}
</style>
