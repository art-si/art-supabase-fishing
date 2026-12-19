import type { RouteRecordRaw } from 'vue-router'
import FishingRouteError from '@fishing/views/exception/route-error.vue'

export const staticRoutes: RouteRecordRaw[] = [
  {
    name: 'Login',
    path: '/auth/login',
    component: () => import('@fishing/views/auth/login/index.vue'),
    meta: { title: '登录', isHideTab: true }
  },
  {
    name: 'Account',
    path: '/auth/account',
    component: () => import('@fishing/views/security/index.vue'),
    meta: { title: '账号与安全', isHideTab: true }
  },
  {
    name: 'Exception500',
    path: '/500',
    // Keep recovery available even when loading a business chunk failed.
    component: FishingRouteError,
    meta: { title: '页面加载失败', isHideTab: true }
  },
  {
    name: 'Exception404',
    path: '/:pathMatch(.*)*',
    component: () => import('@/views/exception/404/index.vue'),
    meta: { title: '找不到页面', isHideTab: true }
  }
]
