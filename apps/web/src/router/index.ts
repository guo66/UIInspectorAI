import { createRouter, createWebHistory } from 'vue-router';
import AppLayout from '@/layouts/AppLayout.vue';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      component: AppLayout,
      children: [
        {
          path: '',
          name: 'overview',
          component: () => import('@/views/Overview.vue'),
          meta: { title: '概览' },
        },
        {
          path: 'projects',
          name: 'projects',
          component: () => import('@/views/Projects.vue'),
          meta: { title: '项目管理' },
        },
        {
          path: 'projects/new',
          name: 'project-create',
          component: () => import('@/views/ProjectEdit.vue'),
          meta: { title: '新增项目' },
        },
        {
          path: 'projects/:id/edit',
          name: 'project-edit',
          component: () => import('@/views/ProjectEdit.vue'),
          meta: { title: '编辑项目' },
        },
        {
          path: 'inspections',
          name: 'inspections',
          component: () => import('@/views/Inspections.vue'),
          meta: { title: '巡检任务' },
        },
        {
          path: 'inspections/:id',
          name: 'inspection-detail',
          component: () => import('@/views/InspectionDetail.vue'),
          meta: { title: '巡检结果' },
        },
        {
          path: 'issues',
          name: 'issues',
          component: () => import('@/views/Issues.vue'),
          meta: { title: '异常列表' },
        },
        {
          path: 'reports',
          name: 'reports',
          component: () => import('@/views/ReportList.vue'),
          // 列表与详情必须区分：列表 h1 为「报告列表」，详情 h1 为「巡检报告」，
          // 侧栏与 document.title 都取 meta.title，因此这里用列表名，避免导航与页面对不上
          meta: { title: '报告列表' },
        },
        {
          path: 'reports/:id',
          name: 'report',
          component: () => import('@/views/Report.vue'),
          meta: { title: '巡检报告' },
        },
      ],
    },
  ],
});

router.afterEach((to) => {
  const title = (to.meta?.title as string | undefined) ?? '';
  document.title = title ? `${title} · UI Inspector AI` : 'UI Inspector AI';
});

export default router;
