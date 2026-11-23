<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1 class="page-title">概览</h1>
        <p class="page-desc">平台巡检与异常的整体情况</p>
      </div>
      <el-button :loading="loading" @click="reload">刷新</el-button>
    </header>

    <!-- 首屏请求失败：整页错误态，提供重试 -->
    <div v-if="fatalError" class="card error-card">
      <ErrorState
        :title="fatalError.title"
        :description="fatalError.description"
        :loading="loading"
        @retry="reload"
      />
    </div>

    <template v-else>
      <!-- 刷新失败但已有数据：保留内容，局部提示 -->
      <el-alert
        v-if="refreshError"
        class="refresh-alert"
        type="error"
        :closable="true"
        show-icon
        @close="refreshError = null"
      >
        <template #title>刷新失败：{{ refreshError }}，当前显示上一次成功获取的数据。</template>
      </el-alert>

      <!-- KPI：13px 标签 + 28px 数值 + 13px 上下文行 -->
      <section class="kpi-grid" aria-label="关键指标">
        <template v-if="loading && !stats">
          <div v-for="index in 4" :key="index" class="kpi-card card">
            <LoadingState variant="card" :rows="3" label="正在加载指标" />
          </div>
        </template>
        <template v-else>
          <article v-for="card in kpiCards" :key="card.key" class="kpi-card card">
            <div class="kpi-head">
              <span class="kpi-label">{{ card.label }}</span>
              <el-icon class="kpi-icon" aria-hidden="true"><component :is="card.icon" /></el-icon>
            </div>
            <p class="kpi-value">{{ card.value }}</p>
            <div class="kpi-meta">
              <p class="kpi-context">{{ card.context }}</p>
              <!-- 趋势区四卡等高：有足够历史数据画完整 7 日柱，无数据留弱文案占位 -->
              <div class="kpi-trend">
                <div v-if="card.spark" class="kpi-spark" aria-hidden="true">
                  <span v-for="(item, index) in card.spark" :key="index" class="spark-slot">
                    <span
                      class="spark-bar"
                      :class="{ 'spark-bar--today': index === card.spark.length - 1 }"
                      :style="{ height: sparkHeight(item, card.spark) }"
                    />
                  </span>
                </div>
                <span v-else class="kpi-trend-note">{{ card.note ?? '暂无历史数据' }}</span>
              </div>
            </div>
            <p v-if="card.change !== null" class="kpi-change">
              <span aria-hidden="true">{{ card.change > 0 ? '↑' : card.change < 0 ? '↓' : '→' }}</span>
              {{ changeLabel(card.change) }}
            </p>
            <p v-else class="kpi-change kpi-change--empty" aria-hidden="true"></p>
          </article>
        </template>
      </section>

      <!-- 主区：图表 5 列 / 最近巡检 7 列，等高 -->
      <div class="main-grid">
        <section class="card panel" aria-labelledby="severity-heading">
          <header class="card-head">
            <h2 id="severity-heading" class="card-title">异常严重度分布</h2>
          </header>
          <div class="panel-body">
            <p class="panel-caption">按严重度统计当前全部异常</p>
            <template v-if="loading && !stats">
              <LoadingState variant="page" :rows="4" label="正在加载图表" />
            </template>
            <div v-else-if="!hasIssues" class="empty-slot">
              <EmptyState
                :icon="PieChart"
                title="暂无异常数据"
                description="最近巡检未发现异常，完成一次巡检后这里会显示严重度分布。"
              />
            </div>
            <template v-else>
              <div class="donut">
                <div
                  ref="chartRef"
                  class="chart"
                  role="img"
                  :aria-label="chartLabel"
                ></div>
                <div class="donut-center" aria-hidden="true">
                  <span class="donut-total">{{ totalIssues }}</span>
                  <span class="donut-label">异常总数</span>
                </div>
              </div>
              <ul class="legend">
                <li v-for="item in severityItems" :key="item.severity" class="legend-item">
                  <span class="legend-dot" :class="`legend-dot--${item.severity}`" aria-hidden="true" />
                  <span class="legend-name">{{ item.label }}</span>
                  <span class="legend-value">{{ item.count }}</span>
                </li>
              </ul>
            </template>
          </div>
        </section>

        <section class="card panel" aria-labelledby="recent-heading">
          <header class="card-head">
            <h2 id="recent-heading" class="card-title">最近巡检</h2>
            <router-link to="/inspections" class="panel-link">全部巡检</router-link>
          </header>
          <div class="panel-body panel-body--flush">
            <template v-if="loading && !stats">
              <LoadingState variant="table" :rows="5" label="正在加载最近巡检" />
            </template>
            <el-table v-else :data="recentInspections" class="recent-table">
              <el-table-column label="项目" min-width="140" show-overflow-tooltip>
                <template #default="{ row }">
                  <span class="cell-strong">{{ row.projectName ?? '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column label="状态" width="104">
                <template #default="{ row }">
                  <el-tag size="small" :type="statusType(row.status)">{{ statusLabel(row.status) }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="通过" width="88">
                <template #default="{ row }">
                  <span class="cell-num">{{ row.passedPages }}/{{ row.totalPages }}</span>
                </template>
              </el-table-column>
              <el-table-column label="异常" width="72">
                <template #default="{ row }">
                  <span class="cell-num" :class="{ 'text-danger': row.issueCount > 0 }">{{ row.issueCount }}</span>
                </template>
              </el-table-column>
              <el-table-column label="开始时间" width="132">
                <template #default="{ row }">
                  <span class="muted" :title="row.startedAt ?? ''">{{ shortTime(row.startedAt) }}</span>
                </template>
              </el-table-column>
              <el-table-column width="72" align="right">
                <template #default="{ row }">
                  <el-button link type="primary" @click="router.push(`/inspections/${row.id}`)">查看</el-button>
                </template>
              </el-table-column>
              <template #empty>
                <EmptyState
                  :icon="Document"
                  title="暂无巡检记录"
                  description="发起一次巡检后，这里会显示最近执行结果。"
                  action-text="前往巡检任务"
                  @action="router.push('/inspections')"
                />
              </template>
            </el-table>
          </div>
        </section>
      </div>

      <!-- 环境区：内联状态项 -->
      <section class="card env-card" aria-labelledby="env-heading">
        <header class="card-head">
          <h2 id="env-heading" class="card-title">运行环境</h2>
        </header>
        <div class="env-list">
          <div class="env-item">
            <span class="env-key">服务</span>
            <span class="env-value">{{ health ? (health.status === 'ok' ? '正常' : '异常') : '未知' }}</span>
            <span
              class="env-dot"
              :class="health?.status === 'ok' ? 'env-dot--ok' : 'env-dot--down'"
              aria-hidden="true"
            />
          </div>
          <div class="env-item">
            <span class="env-key">数据库</span>
            <span class="env-value">{{ health ? (health.db ? '已连接' : '未连接') : '未知' }}</span>
            <span class="env-dot" :class="health?.db ? 'env-dot--ok' : 'env-dot--down'" aria-hidden="true" />
          </div>
          <div class="env-item">
            <span class="env-key">AI 诊断</span>
            <span class="env-value">
              {{ health?.ai.provider ?? '未知' }}{{ health && !health.ai.hasApiKey ? '（未配置 Key，降级）' : '' }}
            </span>
            <span
              class="env-dot"
              :class="health?.ai.hasApiKey ? 'env-dot--ok' : 'env-dot--warn'"
              aria-hidden="true"
            />
          </div>
          <div class="env-item">
            <span class="env-key">浏览器</span>
            <span class="env-value">{{ health?.browser.channel ?? '未知' }}</span>
            <span class="env-dot env-dot--idle" aria-hidden="true" />
          </div>
          <div class="env-item env-item--wide">
            <span class="env-key">白名单</span>
            <span class="env-value mono">{{ (health?.allowedHosts ?? []).join(' · ') || '未知' }}</span>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, type Component } from 'vue';
import { useRouter } from 'vue-router';
import * as echarts from 'echarts';
import { Document, Folder, PieChart, VideoPlay, Warning, WarningFilled } from '@element-plus/icons-vue';
import type { InspectionDto, OverviewStats } from '@shared';
import { statsApi } from '@/api/reports';
import { inspectionsApi } from '@/api/inspections';
import { systemApi, type HealthPayload } from '@/api/projects';
import { ApiError } from '@/api/client';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';
import { buildSevenDaySummary, compareWithPrevious, shareOfTotal } from '@/utils/kpi';

const router = useRouter();

const SEVERITY_ORDER = ['high', 'medium', 'low'] as const;
const SEVERITY_LABELS: Record<string, string> = { high: '高危', medium: '中危', low: '低危' };

const stats = ref<OverviewStats | null>(null);
const health = ref<HealthPayload | null>(null);
const inspections = ref<InspectionDto[]>([]);
const loading = ref(false);
const refreshError = ref<string | null>(null);
const fatalError = ref<{ title: string; description: string } | null>(null);
const chartRef = ref<HTMLDivElement>();
let chart: echarts.ECharts | null = null;

const recentInspections = computed(() => stats.value?.recentInspections ?? []);
const totalIssues = computed(() => stats.value?.issueCount ?? 0);
const hasIssues = computed(() => totalIssues.value > 0);

const severityItems = computed(() => {
  const distribution = stats.value?.severityDistribution ?? [];
  return SEVERITY_ORDER.map((severity) => {
    const found = distribution.find((item) => item.severity === severity);
    const count = found?.count ?? 0;
    return { severity, count, label: SEVERITY_LABELS[severity] };
  }).filter((item) => item.count > 0);
});

const chartLabel = computed(
  () => `异常严重度分布：${severityItems.value.map((item) => `${item.label} ${item.count} 条`).join('，')}`,
);

const summary = computed(() => buildSevenDaySummary(inspections.value));
const last7Days = computed(() => summary.value.current);

const highShare = computed(() => shareOfTotal(stats.value?.highIssueCount ?? 0, totalIssues.value));

interface KpiCard {
  key: string;
  label: string;
  value: string;
  context: string;
  icon: Component;
  spark?: number[];
  note?: string;
  change: number | null;
}

/** 近 7 日有记录的天数：少于 2 天时柱状趋势不成形，改用弱文案占位 */
function activeDays(series: number[]): number {
  return series.filter((value) => value > 0).length;
}

const kpiCards = computed<KpiCard[]>(() => {
  const overview = stats.value;
  const days = summary.value.days;
  const taskSeries = days.map((day) => day.count);
  const issueSeries = days.map((day) => day.issueCount);
  const partialNote = (count: number) => (count === 1 ? '近 7 天仅 1 天有记录' : '暂无历史数据');
  return [
    {
      key: 'projects',
      label: '项目数量',
      value: formatCount(overview?.projectCount),
      context: '累计注册项目',
      icon: Folder,
      change: null,
    },
    {
      key: 'inspections',
      label: '巡检任务',
      value: formatCount(overview?.inspectionCount),
      context: `近 7 天 ${last7Days.value.count} 次`,
      icon: VideoPlay,
      spark: activeDays(taskSeries) >= 2 ? taskSeries : undefined,
      note: partialNote(activeDays(taskSeries)),
      change: compareWithPrevious(last7Days.value.count, summary.value.previous.count),
    },
    {
      key: 'issues',
      label: '发现异常',
      value: formatCount(overview?.issueCount),
      context: `其中高危 ${overview?.highIssueCount ?? 0} 条`,
      icon: Warning,
      spark: activeDays(issueSeries) >= 2 ? issueSeries : undefined,
      note: partialNote(activeDays(issueSeries)),
      change: compareWithPrevious(last7Days.value.issueCount, summary.value.previous.issueCount),
    },
    {
      key: 'high-issues',
      label: '高危异常',
      value: formatCount(overview?.highIssueCount),
      context: highShare.value === null ? '占全部异常 —' : `占全部异常 ${highShare.value}%`,
      icon: WarningFilled,
      change: null,
    },
  ];
});

const STATUS_LABELS: Record<string, string> = {
  pending: '排队中',
  running: '执行中',
  success: '成功',
  partial: '部分成功',
  failed: '失败',
};

function formatCount(value: number | undefined): string {
  return value === undefined ? '—' : String(value);
}

/** 环比文案：无对比值时不渲染，0 变化显示持平 */
function changeLabel(change: number): string {
  if (change === 0) return '较前 7 天持平';
  return `较前 7 天 ${change > 0 ? '+' : ''}${change}%`;
}

function sparkHeight(value: number, series: number[]): string {
  const max = Math.max(1, ...series);
  return `${Math.max(8, Math.round((value / max) * 100))}%`;
}

const statusLabel = (value: string) => STATUS_LABELS[value] ?? value;
const statusType = (value: string) =>
  value === 'success' ? 'success' : value === 'failed' ? 'danger' : value === 'partial' ? 'warning' : 'info';
/** 列表展示用短时间：按浏览器本地时区显示 MM-DD HH:mm */
function shortTime(iso?: string | null): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 读取 :root 上的设计令牌，图表颜色与页面保持一致 */
function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function renderChart() {
  if (!hasIssues.value) {
    chart?.dispose();
    chart = null;
    return;
  }
  if (!chartRef.value) return;
  if (!chart) {
    chart = echarts.init(chartRef.value);
    resizeObserver?.disconnect();
    resizeObserver = new ResizeObserver(() => chart?.resize());
    resizeObserver.observe(chartRef.value);
  }

  const colors: Record<string, string> = {
    high: cssVar('--uiai-danger', '#b42318'),
    medium: cssVar('--uiai-warning', '#b54708'),
    low: cssVar('--uiai-info', '#475467'),
  };
  const textColor = cssVar('--uiai-text-3', '#667085');
  const surface = cssVar('--uiai-surface', '#ffffff');

  chart.setOption(
    {
      // 扇区不显示外挂标签，图例由页面统一渲染一份
      tooltip: {
        trigger: 'item',
        backgroundColor: surface,
        borderColor: cssVar('--uiai-border', '#e4e7ec'),
        textStyle: { color: cssVar('--uiai-text', '#101828'), fontSize: 13 },
        formatter: '{b}：{c} 条（{d}%）',
      },
      series: [
        {
          type: 'pie',
          radius: ['62%', '84%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: false,
          label: { show: false },
          labelLine: { show: false },
          itemStyle: { borderColor: surface, borderWidth: 2 },
          emphasis: { scale: false },
          data: severityItems.value.map((item) => ({
            name: item.label,
            value: item.count,
            itemStyle: { color: colors[item.severity] ?? textColor },
          })),
        },
      ],
    },
    true,
  );
  chart.resize();
}

function describeError(error: unknown): { title: string; description: string } {
  if (error instanceof ApiError && error.code === 'NETWORK') {
    return {
      title: '无法连接到服务',
      description: '网络请求未到达后端服务，请确认服务已启动、端口与代理配置正确后重试。',
    };
  }
  const message = error instanceof ApiError ? error.message : String(error);
  return { title: '概览数据加载失败', description: `接口返回错误：${message}。可重试，若持续失败请检查后端日志。` };
}

async function load() {
  loading.value = true;
  refreshError.value = null;
  try {
    const [overview, list] = await Promise.all([
      statsApi.overview(),
      inspectionsApi.list({ limit: 50 }).catch(() => [] as InspectionDto[]),
    ]);
    stats.value = overview;
    inspections.value = list;
    fatalError.value = null;
    await nextTick();
    renderChart();
  } catch (error) {
    const described = describeError(error);
    if (stats.value) {
      refreshError.value = described.description;
    } else {
      fatalError.value = described;
    }
  } finally {
    loading.value = false;
  }
}

async function loadHealth() {
  try {
    health.value = await systemApi.health();
  } catch {
    health.value = null;
  }
}

async function reload() {
  await Promise.all([load(), loadHealth()]);
}

let resizeObserver: ResizeObserver | null = null;

onMounted(async () => {
  await reload();
  if (chartRef.value) {
    resizeObserver = new ResizeObserver(() => chart?.resize());
    resizeObserver.observe(chartRef.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  chart?.dispose();
  chart = null;
});
</script>

<style scoped>
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--uiai-space-5);
}

.kpi-card {
  display: flex;
  flex-direction: column;
  gap: var(--uiai-space-2);
  padding: var(--uiai-space-5);
}

.kpi-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--uiai-space-2);
}

.kpi-label {
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-3);
}

.kpi-icon {
  color: var(--uiai-text-disabled);
  font-size: var(--uiai-font-title-size);
}

.kpi-value {
  margin: 0;
  font-size: var(--uiai-font-display-size);
  line-height: 34px;
  font-weight: var(--uiai-font-weight-semibold);
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--uiai-text);
}

.kpi-meta {
  display: flex;
  flex-direction: column;
  gap: var(--uiai-space-1);
  min-height: calc(var(--uiai-space-5) + var(--uiai-font-caption-line) + var(--uiai-space-1));
}

.kpi-context {
  margin: 0;
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-3);
}

/* 趋势区：四卡统一 24px 高，画完整 7 日柱或显示弱文案占位 */
.kpi-trend {
  display: flex;
  align-items: center;
  height: var(--uiai-space-5);
}

.kpi-spark {
  display: flex;
  align-items: flex-end;
  gap: var(--uiai-space-1);
  height: 100%;
}

.spark-slot {
  display: flex;
  align-items: flex-end;
  width: var(--uiai-space-1);
  height: 100%;
  border-radius: var(--uiai-radius-xs);
  background: var(--uiai-bg);
}

.spark-bar {
  width: 100%;
  min-height: var(--uiai-space-1);
  border-radius: var(--uiai-radius-xs);
  background: var(--uiai-primary-subtle-hover);
}

.spark-bar--today {
  background: var(--uiai-primary);
}

.kpi-trend-note {
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-disabled);
}

.kpi-change {
  margin: 0;
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-2);
}

.kpi-change--empty {
  min-height: var(--uiai-font-caption-line);
}

.main-grid {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  gap: var(--uiai-space-5);
  align-items: stretch;
  margin-top: var(--uiai-space-5);
}

.panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.panel-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--uiai-space-3);
  padding: var(--uiai-space-4) var(--uiai-space-5) var(--uiai-space-5);
}

.panel-body--flush {
  padding: var(--uiai-space-3) 0 0;
}

.panel-caption {
  margin: 0;
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-3);
}

.panel-link {
  font-size: var(--uiai-font-caption-size);
  color: var(--uiai-primary);
  text-decoration: none;
}

.panel-link:hover {
  color: var(--uiai-primary-hover);
  text-decoration: underline;
}

.donut {
  position: relative;
  flex: 1;
  min-height: 280px;
}

.chart {
  width: 100%;
  height: 100%;
}

.donut-center {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--uiai-space-1);
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.donut-total {
  font-size: var(--uiai-font-display-size);
  line-height: 34px;
  font-weight: var(--uiai-font-weight-semibold);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
  color: var(--uiai-text);
}

.donut-label {
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-3);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--uiai-space-2) var(--uiai-space-5);
  margin: 0;
  padding: 0;
  list-style: none;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: var(--uiai-space-2);
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-2);
}

.legend-dot {
  width: var(--uiai-space-2);
  height: var(--uiai-space-2);
  border-radius: var(--uiai-radius-xs);
}

.legend-dot--high {
  background: var(--uiai-danger);
}

.legend-dot--medium {
  background: var(--uiai-warning);
}

.legend-dot--low {
  background: var(--uiai-info);
}

.legend-value {
  font-variant-numeric: tabular-nums;
  color: var(--uiai-text);
  font-weight: var(--uiai-font-weight-medium);
}

.cell-strong {
  color: var(--uiai-text);
  font-weight: var(--uiai-font-weight-regular);
}

.cell-num {
  font-variant-numeric: tabular-nums;
}

.env-card {
  margin-top: var(--uiai-space-5);
}

.env-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--uiai-space-2) var(--uiai-space-6);
  padding: var(--uiai-space-4) var(--uiai-space-5) var(--uiai-space-5);
}

.env-item {
  display: inline-flex;
  align-items: center;
  gap: var(--uiai-space-2);
  font-size: var(--uiai-font-body-size);
  line-height: var(--uiai-font-body-line);
}

.env-item--wide {
  flex-wrap: wrap;
}

.env-key {
  font-size: var(--uiai-font-caption-size);
  color: var(--uiai-text-3);
}

.env-value {
  color: var(--uiai-text-2);
}

.env-dot {
  width: var(--uiai-space-2);
  height: var(--uiai-space-2);
  border-radius: var(--uiai-radius-round);
}

.env-dot--ok {
  background: var(--uiai-success);
}

.env-dot--warn {
  background: var(--uiai-warning);
}

.env-dot--down {
  background: var(--uiai-danger);
}

.env-dot--idle {
  background: var(--uiai-text-disabled);
}

.refresh-alert {
  margin-bottom: var(--uiai-space-5);
}

.error-card {
  padding: var(--uiai-space-6) 0;
}

/* 空数据时图表占位保持最小高度，卡片不塌陷 */
.empty-slot {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-height: 280px;
}

@media (max-width: 1199px) {
  .kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--uiai-space-4);
  }

  .main-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--uiai-space-4);
  }
}

@media (max-width: 767px) {
  .kpi-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .page {
    padding: var(--uiai-space-4);
  }

  .donut {
    min-height: 220px;
  }

  .env-list {
    gap: var(--uiai-space-2) var(--uiai-space-4);
  }
}
</style>
