<template>
  <div class="layout">
    <!-- 桌面与平板：常驻侧栏；<768 由抽屉替代 -->
    <aside v-if="!isMobile" class="sidebar" :class="{ 'is-rail': isRail }" data-testid="sidebar">
      <router-link to="/" class="brand" aria-label="UI Inspector AI 概览">
        <span class="brand-mark" aria-hidden="true">UI</span>
        <span v-if="!isRail" class="brand-text">
          <span class="brand-name">UI Inspector AI</span>
          <span class="brand-sub">页面巡检与诊断</span>
        </span>
      </router-link>

      <nav class="nav" aria-label="主导航">
        <router-link
          v-for="item in menus"
          :key="item.path"
          :to="item.path"
          class="nav-item"
          :class="{ active: isActive(item.path) }"
          :aria-current="isActive(item.path) ? 'page' : undefined"
          :aria-label="isRail ? item.label : undefined"
          :title="isRail ? item.label : undefined"
        >
          <el-icon class="nav-icon" aria-hidden="true"><component :is="item.icon" /></el-icon>
          <span v-if="!isRail" class="nav-label">{{ item.label }}</span>
        </router-link>
      </nav>

      <div class="sidebar-foot">
        <span v-if="!isRail">v0.1.0 · {{ envLabel }}</span>
      </div>
    </aside>

    <!-- <768：抽屉导航，Esc 关闭，打开后焦点落在首个菜单项 -->
    <el-drawer
      v-if="isMobile"
      v-model="drawerVisible"
      class="nav-drawer"
      direction="ltr"
      size="264px"
      title="导航"
      :trap-focus="true"
      :destroy-on-close="true"
      append-to-body
    >
      <div ref="drawerNavRef" class="drawer-nav" data-testid="drawer">
        <nav class="nav" aria-label="主导航">
          <router-link
            v-for="item in menus"
            :key="item.path"
            :to="item.path"
            class="nav-item drawer-nav-item"
            :class="{ active: isActive(item.path) }"
            :aria-current="isActive(item.path) ? 'page' : undefined"
            @click="drawerVisible = false"
          >
            <el-icon class="nav-icon" aria-hidden="true"><component :is="item.icon" /></el-icon>
            <span class="nav-label">{{ item.label }}</span>
          </router-link>
        </nav>
        <div class="drawer-foot">v0.1.0 · {{ envLabel }}</div>
      </div>
    </el-drawer>

    <div class="body">
      <header class="topbar" data-testid="topbar">
        <button
          v-if="isMobile"
          type="button"
          class="menu-button"
          data-testid="menu-button"
          aria-label="打开导航菜单"
          aria-haspopup="dialog"
          :aria-expanded="drawerVisible ? 'true' : 'false'"
          @click="drawerVisible = true"
        >
          <el-icon aria-hidden="true"><Menu /></el-icon>
        </button>

        <nav class="breadcrumb" aria-label="面包屑">
          <ol class="breadcrumb-list">
            <li v-for="(crumb, index) in breadcrumbs" :key="`${crumb.label}-${index}`" class="breadcrumb-item">
              <router-link v-if="crumb.to && index < breadcrumbs.length - 1" :to="crumb.to" class="breadcrumb-link">
                {{ crumb.label }}
              </router-link>
              <span
                v-else
                class="breadcrumb-current"
                :aria-current="index === breadcrumbs.length - 1 ? 'page' : undefined"
              >
                {{ crumb.label }}
              </span>
              <span v-if="index < breadcrumbs.length - 1" class="breadcrumb-sep" aria-hidden="true">/</span>
            </li>
          </ol>
        </nav>

        <div class="topbar-right">
          <span class="health" :class="`health--${healthState}`" :aria-label="healthLabel" role="status">
            <span class="health-dot" aria-hidden="true"></span>
            <span class="health-text">{{ healthText }}</span>
          </span>
        </div>
      </header>

      <main class="content">
        <router-view />
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { DataBoard, Document, Folder, Menu, VideoPlay } from '@element-plus/icons-vue';
import { systemApi, type HealthPayload } from '@/api/projects';

const route = useRoute();

const menus = [
  { path: '/', label: '概览', icon: DataBoard },
  { path: '/projects', label: '项目管理', icon: Folder },
  { path: '/inspections', label: '巡检任务', icon: VideoPlay },
  // 异常列表不进入主导航，仍可从巡检报告的「看证据」进入
  // 列表页导航名与 h1 一致：/reports 的 h1 是「报告列表」，详情 /reports/:id 才是「巡检报告」
  { path: '/reports', label: '报告列表', icon: Document },
];

function isActive(path: string): boolean {
  if (path === '/') return route.path === '/';
  return route.path === path || route.path.startsWith(`${path}/`);
}

/* ------------------------------ 响应式壳层 ------------------------------ */

const mobileQuery = window.matchMedia('(max-width: 767px)');
const railQuery = window.matchMedia('(max-width: 1199px)');
const isMobile = ref(mobileQuery.matches);
const isRail = ref(railQuery.matches);
const drawerVisible = ref(false);
const drawerNavRef = ref<HTMLElement>();

function syncBreakpoints() {
  isMobile.value = mobileQuery.matches;
  isRail.value = railQuery.matches && !mobileQuery.matches;
  if (!isMobile.value) drawerVisible.value = false;
}

watch(drawerVisible, async (open) => {
  if (!open) return;
  await nextTick();
  // 抽屉打开后焦点落到首个菜单项，键盘用户可直接用 Tab 顺序浏览
  const firstItem = drawerNavRef.value?.querySelector<HTMLElement>('.nav-item');
  firstItem?.focus();
});

watch(
  () => route.fullPath,
  async () => {
    drawerVisible.value = false;
    await nextTick();
    // 路由切换后焦点回到页面标题，读屏用户从新页面标题开始阅读
    const heading = document.querySelector<HTMLElement>('h1');
    if (!heading) return;
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: false });
  },
);

/* ------------------------------ 面包屑 ------------------------------ */

interface Crumb {
  label: string;
  to?: string;
}

const breadcrumbs = computed<Crumb[]>(() => {
  const name = route.name as string | undefined;
  switch (name) {
    // 详情页只显示上级模块，当前页名由内容区 h1 承担（需求验收 2 / 范围 11①）
    case 'inspection-detail':
      return [{ label: '巡检任务', to: '/inspections' }];
    // 报告详情上方为上级列表页「报告列表」，与本页 h1「巡检报告」区分（设计 §5.1 裁定）
    case 'report':
      return [{ label: '报告列表', to: '/reports' }];
    case 'project-create':
    case 'project-edit':
      return [{ label: '项目管理', to: '/projects' }];
    case 'projects':
    case 'inspections':
    case 'issues':
    case 'reports':
    case 'overview':
    default:
      // 根页与列表页：只显示产品名，不重复当前页标题
      return [{ label: 'UI Inspector AI' }];
  }
});

/* ------------------------------ 系统状态 ------------------------------ */

const health = ref<HealthPayload | null>(null);
const healthFailed = ref(false);
let healthTimer: number | undefined;

const healthState = computed(() => {
  if (healthFailed.value) return 'down';
  if (!health.value) return 'pending';
  return health.value.status === 'ok' && health.value.db ? 'ok' : 'down';
});

const healthText = computed(() => {
  if (healthState.value === 'pending') return '连接中';
  return healthState.value === 'ok' ? '服务正常' : '服务异常';
});

const healthLabel = computed(() =>
  healthState.value === 'ok'
    ? '系统状态：服务正常，数据库已连接'
    : healthState.value === 'pending'
      ? '系统状态：正在检查服务连接'
      : '系统状态：服务异常，请检查后端服务与数据库连接',
);

const envLabel = computed(() => {
  const env = health.value?.env;
  if (env === 'production') return '生产';
  if (env === 'test') return '测试';
  return '开发';
});

async function loadHealth() {
  try {
    health.value = await systemApi.health();
    healthFailed.value = false;
  } catch {
    health.value = null;
    healthFailed.value = true;
  }
}

onMounted(() => {
  void loadHealth();
  healthTimer = window.setInterval(() => void loadHealth(), 60_000);
  mobileQuery.addEventListener('change', syncBreakpoints);
  railQuery.addEventListener('change', syncBreakpoints);
});

onBeforeUnmount(() => {
  if (healthTimer) window.clearInterval(healthTimer);
  mobileQuery.removeEventListener('change', syncBreakpoints);
  railQuery.removeEventListener('change', syncBreakpoints);
});
</script>

<style scoped>
.layout {
  display: flex;
  height: 100vh;
  background: var(--uiai-bg);
}

/* ------------------------------ 侧栏 ------------------------------ */

.sidebar {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  width: var(--uiai-sidebar-width);
  background: var(--uiai-surface);
  border-right: 1px solid var(--uiai-border);
}

.brand {
  display: flex;
  align-items: center;
  gap: var(--uiai-space-3);
  padding: var(--uiai-space-5) var(--uiai-space-5) var(--uiai-space-4);
  text-decoration: none;
}

.brand-mark {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: var(--uiai-radius-sm);
  background: var(--uiai-primary);
  color: var(--uiai-surface);
  font-size: var(--uiai-font-caption-size);
  font-weight: var(--uiai-font-weight-semibold);
  letter-spacing: 0.02em;
}

.brand-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.brand-name {
  font-size: var(--uiai-font-body-size);
  font-weight: var(--uiai-font-weight-semibold);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text);
}

.brand-sub {
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-3);
}

.nav {
  display: flex;
  flex-direction: column;
  gap: var(--uiai-space-1);
  padding: 0 var(--uiai-space-3);
}

.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--uiai-space-3);
  height: 40px;
  padding: 0 var(--uiai-space-3);
  border-radius: var(--uiai-radius-sm);
  color: var(--uiai-text-2);
  font-size: var(--uiai-font-caption-size);
  text-decoration: none;
  transition: background-color var(--uiai-motion-fast) var(--uiai-motion-ease),
    color var(--uiai-motion-fast) var(--uiai-motion-ease);
}

.nav-item:hover {
  background: var(--uiai-row-hover);
  color: var(--uiai-text);
}

.nav-item.active {
  background: var(--uiai-primary-subtle);
  color: var(--uiai-primary);
  font-weight: var(--uiai-font-weight-medium);
}

/* 选中态左侧 3px 主色指示条 */
.nav-item.active::before {
  content: '';
  position: absolute;
  top: var(--uiai-space-2);
  bottom: var(--uiai-space-2);
  left: 0;
  width: 3px;
  border-radius: var(--uiai-radius-round);
  background: var(--uiai-primary);
}

.nav-icon {
  font-size: var(--uiai-font-title-size);
}

.sidebar-foot {
  margin-top: auto;
  padding: var(--uiai-space-4) var(--uiai-space-5);
  border-top: 1px solid var(--uiai-border-soft);
  font-size: var(--uiai-font-caption-size);
  color: var(--uiai-text-3);
}

/* 768–1199：72px 图标栏 */
.sidebar.is-rail .brand {
  justify-content: center;
  padding: var(--uiai-space-5) 0 var(--uiai-space-4);
}

.sidebar.is-rail .nav {
  padding: 0 var(--uiai-space-2);
}

.sidebar.is-rail .nav-item {
  justify-content: center;
  padding: 0;
}

.sidebar.is-rail .sidebar-foot {
  padding: var(--uiai-space-4) 0;
  text-align: center;
}

/* ------------------------------ 抽屉导航 ------------------------------ */

.drawer-nav {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.drawer-nav-item {
  height: 44px;
}

.drawer-foot {
  margin-top: auto;
  padding-top: var(--uiai-space-5);
  font-size: var(--uiai-font-caption-size);
  color: var(--uiai-text-3);
}

/* ------------------------------ 主区与顶栏 ------------------------------ */

.body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.topbar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--uiai-space-3);
  height: var(--uiai-topbar-height);
  padding: 0 var(--uiai-space-5);
  background: var(--uiai-surface-translucent);
  backdrop-filter: saturate(180%) blur(8px);
  border-bottom: 1px solid var(--uiai-border);
}

.menu-button {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-sm);
  background: var(--uiai-surface);
  color: var(--uiai-text-2);
  font-size: var(--uiai-font-title-size);
  cursor: pointer;
}

.menu-button:hover {
  background: var(--uiai-row-hover);
  color: var(--uiai-text);
}

.breadcrumb-list {
  display: flex;
  align-items: center;
  gap: var(--uiai-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
  min-width: 0;
}

.breadcrumb-item {
  display: flex;
  align-items: center;
  gap: var(--uiai-space-2);
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  white-space: nowrap;
}

.breadcrumb-link {
  color: var(--uiai-text-3);
  text-decoration: none;
}

.breadcrumb-link:hover {
  color: var(--uiai-primary);
}

.breadcrumb-current {
  color: var(--uiai-text);
  font-weight: var(--uiai-font-weight-medium);
}

.breadcrumb-sep {
  color: var(--uiai-text-disabled);
}

.topbar-right {
  display: flex;
  margin-left: auto;
  align-items: center;
  gap: var(--uiai-space-2);
}

.health {
  display: inline-flex;
  align-items: center;
  gap: var(--uiai-space-2);
  font-size: var(--uiai-font-caption-size);
  line-height: var(--uiai-font-caption-line);
  color: var(--uiai-text-2);
}

.health-dot {
  width: var(--uiai-space-2);
  height: var(--uiai-space-2);
  border-radius: var(--uiai-radius-round);
  background: var(--uiai-text-disabled);
}

.health--ok .health-dot {
  background: var(--uiai-success);
}

.health--down .health-dot {
  background: var(--uiai-danger);
}

.health--down .health-text {
  color: var(--uiai-danger);
}

.content {
  flex: 1;
  overflow: auto;
  scrollbar-gutter: stable;
}

@media (max-width: 1199px) {
  .sidebar {
    width: var(--uiai-sidebar-rail-width);
  }
}

@media (max-width: 767px) {
  .topbar {
    height: 56px;
    padding: 0 var(--uiai-space-4);
  }

  .content {
    scrollbar-gutter: auto;
  }
}
</style>
