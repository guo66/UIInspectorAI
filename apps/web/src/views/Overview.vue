<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h2 class="page-title">概览</h2>
        <p class="page-desc">平台整体巡检情况</p>
      </div>
      <el-button :loading="loading" @click="load">刷新</el-button>
    </div>

    <div class="stats">
      <div v-for="card in statCards" :key="card.label" class="stat-card">
        <div class="stat-icon" :style="{ background: card.bg, color: card.color }">
          <el-icon><component :is="card.icon" /></el-icon>
        </div>
        <div class="stat-body">
          <div class="stat-label">{{ card.label }}</div>
          <div class="stat-value" :style="{ color: card.valueColor }">{{ card.value }}</div>
        </div>
      </div>
    </div>

    <div class="grid mt16">
      <section class="panel">
        <header class="panel-header">异常严重度分布</header>
        <div class="panel-body">
          <div v-show="hasIssues" ref="chartRef" class="chart"></div>
          <el-empty v-if="!hasIssues" description="暂无异常数据" :image-size="72" />
        </div>
      </section>

      <section class="panel">
        <header class="panel-header">
          最近巡检
          <router-link to="/inspections" class="panel-link">全部</router-link>
        </header>
        <div class="panel-body no-pad">
          <el-table :data="stats?.recentInspections ?? []" empty-text="暂无巡检记录" size="small">
            <el-table-column label="项目" min-width="150">
              <template #default="{ row }">{{ row.projectName ?? '-' }}</template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <el-tag size="small" :type="statusType(row.status)" effect="light">{{ statusLabel(row.status) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="页面" width="90">
              <template #default="{ row }">
                <span class="muted">{{ row.passedPages }}/{{ row.totalPages }}</span>
              </template>
            </el-table-column>
            <el-table-column label="异常" width="70">
              <template #default="{ row }">
                <span :class="{ 'text-danger': row.issueCount > 0 }">{{ row.issueCount }}</span>
              </template>
            </el-table-column>
            <el-table-column label="时间" min-width="140">
              <template #default="{ row }">
                <span class="muted">{{ shortTime(row.startedAt) }}</span>
              </template>
            </el-table-column>
            <el-table-column width="80" align="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="router.push(`/inspections/${row.id}`)">查看</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </section>
    </div>

    <section class="panel mt16">
      <header class="panel-header">运行环境</header>
      <div class="panel-body env">
        <div class="env-item">
          <span class="env-key">服务</span>
          <el-tag size="small" :type="health?.status === 'ok' ? 'success' : 'danger'" effect="light">
            {{ health?.status ?? '-' }}
          </el-tag>
        </div>
        <div class="env-item">
          <span class="env-key">数据库</span>
          <span>{{ health?.db ? '已连接' : '未连接' }}</span>
        </div>
        <div class="env-item">
          <span class="env-key">AI 诊断</span>
          <span>{{ health?.ai.provider }}{{ health?.ai.hasApiKey ? '' : '（无 Key，降级）' }}</span>
        </div>
        <div class="env-item">
          <span class="env-key">浏览器</span>
          <span>{{ health?.browser.channel }}</span>
        </div>
        <div class="env-item">
          <span class="env-key">白名单</span>
          <span class="muted">{{ (health?.allowedHosts ?? []).join(' · ') }}</span>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue';
import { useRouter } from 'vue-router';
import * as echarts from 'echarts';
import { Folder, VideoPlay, Warning, WarningFilled } from '@element-plus/icons-vue';
import type { OverviewStats } from '@shared';
import { statsApi } from '@/api/reports';
import { systemApi, type HealthPayload } from '@/api/projects';
import { toastError } from '@/api/client';

const router = useRouter();
const stats = ref<OverviewStats | null>(null);
const health = ref<HealthPayload | null>(null);
const loading = ref(false);
const chartRef = ref<HTMLDivElement>();
let chart: echarts.ECharts | null = null;

const hasIssues = computed(() => (stats.value?.issueCount ?? 0) > 0);

const SEVERITY_COLORS: Record<string, string> = { high: '#ef4444', medium: '#f59e0b', low: '#94a3b8' };
const SEVERITY_LABELS: Record<string, string> = { high: '高危', medium: '中危', low: '低危' };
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
const shortTime = (iso?: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : '-');

interface StatCard {
  label: string;
  value: number | string;
  icon: Component;
  bg: string;
  color: string;
  valueColor?: string;
}

const statCards = computed<StatCard[]>(() => [
  {
    label: '项目数量',
    value: stats.value?.projectCount ?? '-',
    icon: Folder,
    bg: '#eef2ff',
    color: '#4f46e5',
  },
  {
    label: '巡检任务',
    value: stats.value?.inspectionCount ?? '-',
    icon: VideoPlay,
    bg: '#ecfdf5',
    color: '#10b981',
  },
  {
    label: '发现异常',
    value: stats.value?.issueCount ?? '-',
    icon: Warning,
    bg: '#fff7ed',
    color: '#f59e0b',
  },
  {
    label: '高危异常',
    value: stats.value?.highIssueCount ?? '-',
    icon: WarningFilled,
    bg: '#fef2f2',
    color: '#ef4444',
    valueColor: '#ef4444',
  },
]);

function renderChart() {
  if (!chartRef.value || !stats.value) return;
  if (!chart) chart = echarts.init(chartRef.value);
  const data = stats.value.severityDistribution
    .filter((item) => item.count > 0)
    .map((item) => ({
      name: SEVERITY_LABELS[item.severity] ?? item.severity,
      value: item.count,
      itemStyle: { color: SEVERITY_COLORS[item.severity] },
    }));

  chart.setOption({
    tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
    legend: { bottom: 0, icon: 'circle', itemWidth: 8, itemHeight: 8, textStyle: { color: '#6b7280' } },
    series: [
      {
        type: 'pie',
        radius: ['52%', '72%'],
        center: ['50%', '44%'],
        itemStyle: { borderColor: '#fff', borderWidth: 3, borderRadius: 6 },
        label: { formatter: '{b}\n{c}', color: '#6b7280', fontSize: 12, lineHeight: 18 },
        labelLine: { length: 8, length2: 10, lineStyle: { color: '#d1d5db' } },
        data,
      },
    ],
  });
}

async function load() {
  loading.value = true;
  try {
    const [overview, healthInfo] = await Promise.all([statsApi.overview(), systemApi.health()]);
    stats.value = overview;
    health.value = healthInfo;
    await nextTick();
    if (hasIssues.value) renderChart();
  } catch (err) {
    toastError(err);
  } finally {
    loading.value = false;
  }
}

function onResize() {
  chart?.resize();
}

watch(hasIssues, async (has) => {
  await nextTick();
  if (has) renderChart();
});

onMounted(async () => {
  await load();
  window.addEventListener('resize', onResize);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize);
  chart?.dispose();
  chart = null;
});
</script>

<style scoped>
.stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.stat-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px 20px;
  background: var(--uiai-surface);
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius);
  box-shadow: var(--uiai-shadow-sm);
  transition: box-shadow 0.18s ease, transform 0.18s ease;
}

.stat-card:hover {
  box-shadow: 0 4px 16px rgba(17, 24, 39, 0.06);
}

.stat-icon {
  width: 42px;
  height: 42px;
  flex-shrink: 0;
  border-radius: 11px;
  display: grid;
  place-items: center;
  font-size: 20px;
}

.stat-label {
  font-size: 12.5px;
  color: var(--uiai-text-tertiary);
}

.stat-value {
  margin-top: 2px;
  font-size: 26px;
  font-weight: 650;
  line-height: 1.15;
  letter-spacing: -0.02em;
}

.grid {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  gap: 16px;
  align-items: start;
}

.panel {
  background: var(--uiai-surface);
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius);
  box-shadow: var(--uiai-shadow-sm);
  overflow: hidden;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 15px 20px;
  font-size: 14px;
  font-weight: 600;
  border-bottom: 1px solid var(--uiai-border-soft);
}

.panel-link {
  font-size: 12.5px;
  font-weight: 400;
  color: var(--uiai-accent);
  text-decoration: none;
}

.panel-body {
  padding: 20px;
}

.panel-body.no-pad {
  padding: 0;
}

.chart {
  height: 250px;
}

.mt16 {
  margin-top: 16px;
}

.text-danger {
  color: var(--uiai-danger);
  font-weight: 600;
}

.env {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 32px;
}

.env-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.env-key {
  color: var(--uiai-text-tertiary);
  font-size: 12.5px;
}

@media (max-width: 1280px) {
  .stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .grid {
    grid-template-columns: 1fr;
  }
}
</style>
