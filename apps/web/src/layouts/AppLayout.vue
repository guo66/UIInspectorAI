<template>
  <div class="layout">
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-mark">UI</div>
        <div class="brand-text">
          <div class="brand-name">UI Inspector AI</div>
          <div class="brand-sub">页面巡检与诊断</div>
        </div>
      </div>

      <nav class="nav">
        <router-link
          v-for="item in menus"
          :key="item.path"
          :to="item.path"
          class="nav-item"
          :class="{ active: isActive(item.path) }"
        >
          <el-icon class="nav-icon"><component :is="item.icon" /></el-icon>
          <span>{{ item.label }}</span>
        </router-link>
      </nav>

      <div class="sidebar-foot">v0.1.0 · MVP</div>
    </aside>

    <div class="body">
      <header class="topbar">
        <div class="topbar-title">{{ pageTitle }}</div>
        <div class="topbar-right">
          <span class="pill">规则引擎 · AI 诊断</span>
        </div>
      </header>
      <main class="content">
        <router-view />
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { DataBoard, Document, Folder, VideoPlay, Warning } from '@element-plus/icons-vue';

const route = useRoute();

const menus = [
  { path: '/', label: '概览', icon: DataBoard },
  { path: '/projects', label: '项目管理', icon: Folder },
  { path: '/inspections', label: '巡检任务', icon: VideoPlay },
  { path: '/issues', label: '异常列表', icon: Warning },
  { path: '/reports', label: '巡检报告', icon: Document },
];

const pageTitle = computed(() => (route.meta?.title as string | undefined) ?? '');

function isActive(path: string): boolean {
  if (path === '/') return route.path === '/';
  return route.path === path || route.path.startsWith(`${path}/`);
}
</script>

<style scoped>
.layout {
  display: flex;
  height: 100vh;
  background: var(--uiai-bg);
}

/* ------------------------------ 侧边栏 ------------------------------ */

.sidebar {
  width: 232px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  padding: 20px 0 14px;
  background: var(--uiai-surface);
  border-right: 1px solid var(--uiai-border);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 20px 20px;
}

.brand-mark {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  font-size: 12.5px;
  font-weight: 700;
  color: #fff;
  letter-spacing: 0.02em;
  background: linear-gradient(135deg, #6366f1, #4f46e5);
  box-shadow: 0 4px 12px rgba(79, 70, 229, 0.28);
}

.brand-name {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.3;
}

.brand-sub {
  margin-top: 2px;
  font-size: 11px;
  color: var(--uiai-text-tertiary);
}

.nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0 12px;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  padding: 0 12px;
  border-radius: 9px;
  font-size: 13.5px;
  color: #5b6472;
  text-decoration: none;
  transition: background 0.15s ease, color 0.15s ease;
}

.nav-item:hover {
  background: #f5f6f8;
  color: var(--uiai-text);
}

.nav-item.active {
  background: #eef2ff;
  color: #4338ca;
  font-weight: 600;
}

.nav-icon {
  font-size: 16px;
}

.sidebar-foot {
  margin-top: auto;
  padding: 14px 20px 0;
  font-size: 11px;
  color: #b6bcc7;
}

/* ------------------------------- 主区 ------------------------------- */

.body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.topbar {
  height: 60px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 28px;
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: saturate(180%) blur(8px);
  border-bottom: 1px solid var(--uiai-border);
}

.topbar-title {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.pill {
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11.5px;
  color: var(--uiai-text-secondary);
  background: #f5f6f8;
  border: 1px solid var(--uiai-border);
}

.content {
  flex: 1;
  overflow: auto;
}
</style>
