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
          meta: { title: '巡检报告' },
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
