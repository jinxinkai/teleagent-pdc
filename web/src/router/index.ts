import { createRouter, createWebHistory } from 'vue-router';
import { useSession } from '@/stores/session';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: { public: true, title: '登录' },
    },
    {
      path: '/',
      name: 'overview',
      component: () => import('@/views/OverviewView.vue'),
      meta: { title: '总览' },
    },
    {
      path: '/accounts/:id/:tab?',
      name: 'account',
      component: () => import('@/views/AccountView.vue'),
      meta: { title: '账号详情' },
    },
    {
      path: '/logs',
      name: 'logs',
      component: () => import('@/views/LogsView.vue'),
      meta: { title: '日志' },
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('@/views/SettingsView.vue'),
      meta: { title: '设置' },
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('@/views/NotFoundView.vue'),
      meta: { title: '页面不存在' },
    },
  ],
  scrollBehavior(to, from, saved) {
    if (saved) return saved;
    if (to.path === from.path && to.hash === from.hash) return false;
    return { top: 0, behavior: 'smooth' };
  },
});

router.beforeEach(async (to) => {
  const session = useSession();
  if (!session.state.ready) await session.refresh();
  if (to.meta.public) {
    if (to.name === 'login' && session.state.authenticated) {
      const redirect = typeof to.query.redirect === 'string' ? to.query.redirect : '/';
      return redirect.startsWith('/') ? redirect : '/';
    }
    return true;
  }
  if (!session.state.authenticated) {
    return { name: 'login', query: { redirect: to.fullPath } };
  }
  return true;
});

router.afterEach((to) => {
  const title = typeof to.meta.title === 'string' ? to.meta.title : '';
  document.title = title ? `${title} · TeleAgent PDC` : 'TeleAgent PDC';
});

export default router;
