import type { App, Component } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import { RouteRegistry } from '@/router/core/route-registry'
import { registerApplicationViewModules } from '@/router/core/component-loader'
import { setupAfterEachGuard } from '@/router/guards/after-each'
import { useMenuStore } from '@/store/modules/menu'
import { useUserStore } from '@/store/modules/user'
import { useWorktabStore } from '@/store/modules/worktab'
import type { AppRouteRecord } from '@/types/router'
import { staff, identity, restore, clearIdentity, signOut } from '@fishing/api/account'
import { fishing } from '@fishing/api/client'
import { sections, sectionPath } from '@fishing/domain/catalog'

export const HOME_PAGE_PATH = '/overview'
registerApplicationViewModules(
  'fishing',
  '/src/views',
  import.meta.glob<{ default: Component }>('/src/views/*/index.vue')
)
export const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [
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
      meta: { title: '账号安全', isHideTab: true }
    },
    {
      name: 'Exception404',
      path: '/:pathMatch(.*)*',
      component: () => import('@/views/exception/404/index.vue'),
      meta: { title: '找不到页面', isHideTab: true }
    }
  ]
})
function menus(pages: string[]): AppRouteRecord[] {
  const result: AppRouteRecord[] = [
    {
      name: 'Overview',
      path: HOME_PAGE_PATH,
      component: '/fishing/overview',
      meta: { title: '工作台', icon: 'ri:dashboard-line', fixedTab: true }
    }
  ]
  for (const [group, title, icon] of [
    ['community', '社区管理', 'ri:chat-1-line'],
    ['waters', '钓位与水域', 'ri:map-pin-line'],
    ['system', '管理与安全', 'ri:settings-3-line']
  ]) {
    const children = Object.entries(sections)
      .filter(([id, s]) => s.group === group && pages.includes(id))
      .map(([id, s]) => ({
        name: 'Fishing_' + id,
        path: sectionPath(id),
        component: '/fishing/catalog',
        meta: { title: s.title, section: id, icon: s.icon, keepAlive: false }
      }))
    if (group === 'system')
      children.push({
        name: 'Security',
        path: '/system/security',
        component: '/fishing/security',
        meta: {
          title: '账号安全',
          icon: 'ri:shield-check-line',
          section: 'security',
          keepAlive: false
        }
      })
    if (children.length)
      result.push({
        name: 'Group_' + group,
        path: '/' + group,
        redirect: children[0].path,
        component: '/index/index',
        meta: { title, icon },
        children
      })
  }
  return result
}
let reset = () => {}
export async function logout() {
  try {
    await signOut()
  } finally {
    reset()
    await router.replace('/auth/login')
  }
}
export function initRouter(app: App<Element>) {
  const registry = new RouteRegistry(router),
    menu = useMenuStore(),
    user = useUserStore()
  let loaded = false
  reset = () => {
    registry.unregister()
    menu.setMenuList([])
    useWorktabStore().clearAll()
    user.setUserInfo({})
    user.setLoginStatus(false)
    user.clearDictionaryCache()
  }
  const expire = () => {
    clearIdentity()
    reset()
    void router.replace('/auth/login?expired=1')
  }
  window.addEventListener('fishing-access-changed', expire)
  let rechecking = false
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !staff.value || rechecking) return
    rechecking = true
    const before = staff.value
    try {
      await restore()
      if (staff.value && before.owner !== staff.value.owner) location.reload()
    } catch {
      expire()
    } finally {
      rechecking = false
    }
  })
  fishing.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && identity.value)
      setTimeout(() => {
        if (identity.value) expire()
      }, 0)
  })
  router.beforeEach(async (to) => {
    if (!loaded) {
      loaded = true
      try {
        await restore()
      } catch {
        clearIdentity()
        reset()
        return '/auth/login?expired=1'
      }
    }
    if (!identity.value) return to.name === 'Login' ? true : '/auth/login'
    if (!staff.value) return to.name === 'Account' ? true : '/auth/account'
    if (!registry.isRegistered()) {
      const info = staff.value
      user.setUserInfo({ userId: info.id, nickName: info.name, platformSuper: false })
      user.setLoginStatus(true)
      const routes = menus(info.pages)
      menu.setMenuList(routes)
      registry.register(routes)
      useWorktabStore().validateWorktabs(router)
      return to.name === 'Login' || to.path === '/' ? HOME_PAGE_PATH : to.fullPath
    }
    if (to.path === '/' || to.name === 'Login') return HOME_PAGE_PATH
    if (to.name === 'Account') return '/system/security'
    return true
  })
  setupAfterEachGuard(router)
  app.use(router)
}
