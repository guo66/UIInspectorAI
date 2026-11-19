<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h2 class="page-title">异常列表</h2>
        <p class="page-desc">规则引擎检测出的页面异常，按严重度排序</p>
      </div>
      <div class="actions">
        <el-select v-model="severity" placeholder="严重度" clearable style="width: 130px" @change="load">
          <el-option label="高危" value="high" />
          <el-option label="中危" value="medium" />
          <el-option label="低危" value="low" />
        </el-select>
        <el-select v-model="type" placeholder="异常类型" clearable style="width: 170px" @change="load">
          <el-option v-for="(label, key) in TYPE_LABELS" :key="key" :label="label" :value="key" />
        </el-select>
        <el-button @click="load">刷新</el-button>
      </div>
    </div>

    <el-card shadow="never">
      <el-table :data="issues" v-loading="loading" empty-text="暂无异常" @row-click="openDetail">
        <el-table-column prop="title" label="异常标题" min-width="260" />
        <el-table-column label="类型" width="150">
          <template #default="{ row }">
            <el-tag size="small" type="info" effect="plain">{{ TYPE_LABELS[row.type] ?? row.type }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="严重度" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="row.severity === 'high' ? 'danger' : row.severity === 'medium' ? 'warning' : 'info'"
              :effect="row.severity === 'high' ? 'dark' : 'light'">
              {{ SEVERITY_LABELS[row.severity] }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="项目" min-width="180">
          <template #default="{ row }">{{ row.projectName ?? '-' }}</template>
        </el-table-column>
        <el-table-column label="页面" min-width="200">
          <template #default="{ row }">
            <span class="mono">{{ shortPath(row.url) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="AI 诊断" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="row.aiStatus === 'done' ? 'success' : row.aiStatus === 'failed' ? 'danger' : 'info'" effect="plain">
              {{ AI_LABELS[row.aiStatus] ?? row.aiStatus }}
            </el-tag>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-drawer v-model="drawerVisible" title="异常详情" size="720px">
      <template v-if="detail">
        <el-descriptions :column="1" border size="small">
          <el-descriptions-item label="标题">{{ detail.title }}</el-descriptions-item>
          <el-descriptions-item label="类型">
            {{ TYPE_LABELS[detail.type] ?? detail.type }}
            <el-tag size="small" style="margin-left: 8px"
              :type="detail.severity === 'high' ? 'danger' : detail.severity === 'medium' ? 'warning' : 'info'">
              {{ SEVERITY_LABELS[detail.severity] }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="页面">
            <span class="mono">{{ detail.url }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="元素">
            <span class="mono">{{ detail.selector ?? '-' }}</span>
            <span v-if="detail.elementText" class="muted"> · {{ detail.elementText }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="描述">{{ detail.description }}</el-descriptions-item>
        </el-descriptions>

        <div v-if="detail.screenshotUrl" class="shot-block">
          <div class="block-title">页面截图</div>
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

        <div class="block-title">原始证据</div>
        <pre class="evidence">{{ JSON.stringify(detail.evidence, null, 2) }}</pre>

        <el-collapse v-if="consoleLog.length || networkLog.length" class="mt12">
          <el-collapse-item :title="`Console 证据（${consoleLog.length} 条）`" name="console">
            <pre class="evidence">{{ consoleText }}</pre>
          </el-collapse-item>
          <el-collapse-item :title="`Network 证据（${networkLog.length} 条）`" name="network">
            <pre class="evidence">{{ networkText }}</pre>
          </el-collapse-item>
        </el-collapse>

        <template v-if="detail.diagnosis">
          <div class="block-title">AI 诊断</div>
          <el-card shadow="never">
            <p><b>根因：</b>{{ detail.diagnosis.rootCause ?? '-' }}</p>
            <p><b>建议：</b>{{ detail.diagnosis.suggestion ?? '-' }}</p>
            <p class="muted">置信度 {{ detail.diagnosis.confidence }} · 模型 {{ detail.diagnosis.model ?? '-' }}</p>
          </el-card>
        </template>
        <el-alert
          v-else
          type="info"
          :closable="false"
          show-icon
          title="尚未进行 AI 诊断（阶段 4 交付）"
        />
      </template>
      <el-skeleton v-else :rows="6" animated />
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { ConsoleEntry, IssueDto, NetworkEntry } from '@shared';
import { issuesApi, pagesApi, type IssueDetail } from '@/api/issues';
import { toastError } from '@/api/client';

const route = useRoute();
const issues = ref<IssueDto[]>([]);
const loading = ref(false);
const severity = ref<string>('');
const type = ref<string>('');
const drawerVisible = ref(false);
const detail = ref<IssueDetail | null>(null);
const consoleLog = ref<ConsoleEntry[]>([]);
const networkLog = ref<NetworkEntry[]>([]);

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
  try {
    issues.value = await issuesApi.list({
      severity: severity.value || undefined,
      type: type.value || undefined,
      limit: 200,
    });
  } catch (err) {
    toastError(err);
  } finally {
    loading.value = false;
  }
}

async function openDetail(row: IssueDto) {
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
  } catch (err) {
    toastError(err);
  }
}

onMounted(async () => {
  await load();
  const focus = route.query.focus;
  if (typeof focus === 'string' && focus) await openDetailById(focus);
});
</script>

<style scoped>
.actions {
  display: flex;
  gap: 10px;
  align-items: center;
}

.shot-block {
  margin-top: 16px;
}

.block-title {
  font-size: 13px;
  font-weight: 600;
  margin: 16px 0 8px;
}

.shot {
  width: 100%;
  max-height: 320px;
  border: 1px solid var(--uiai-border);
  border-radius: 4px;
}

.bbox-hint {
  margin-top: 6px;
  font-size: 12px;
  color: #909399;
}

.mt12 {
  margin-top: 12px;
}

.evidence {
  background: #f7f8fa;
  border: 1px solid var(--uiai-border);
  border-radius: 4px;
  padding: 10px;
  font-size: 12px;
  max-height: 240px;
  overflow: auto;
  white-space: pre-wrap;
}
</style>
