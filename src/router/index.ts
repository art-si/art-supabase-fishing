import { nextTick, type App, type Component } from 'vue'
import { loadingService } from '@/utils/ui/loading'
import { createRouter, createWebHashHistory } from 'vue-router'
import { RouteRegistry } from '@/router/core/route-registry'
import { registerApplicationViewModules } from '@/router/core/component-loader'
import { setupAfterEachGuard } from '@/router/guards/after-each'
import {
  setupRouteErrorRecovery,
  retryRouteWithFreshDocument
} from '@/router/guards/error-recovery'
import { resolveRouteInitializationTarget } from '@/router/guards/route-initialization'
import ArtException from '@/components/core/views/exception/art-exception.vue'
import unavailableImage from '@imgs/svg/500.svg'
import { useMenuStore } from '@/store/modules/menu'
import { useUserStore } from '@/store/modules/user'
import { useWorktabStore } from '@/store/modules/worktab'
import type { AppRouteRecord } from '@/types/router'
import { staff, identity, pendingMail, restore, clearIdentity, signOut } from '@fishing/api/account'
import { fishing } from '@fishing/api/client'
import { resetDictionaries, loadDictionaries } from '@fishing/api/dictionaries'
import { sections, sectionPath, sectionTarget, workspaces } from '@fishing/domain/catalog'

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
      meta: { title: '账号与安全', isHideTab: true }
    },
    {
      name: 'Exception500',
      path: '/500',
      component: ArtException,
      meta: { title: '页面加载失败', isHideTab: true },
      props: (route) => ({
        btnEvents: () =>
          retryRouteWithFreshDocument(resolveRouteInitializationTarget(route.query.redirect)),
        secondaryBtnEvents: logout,
        data: {
          title: '500',
          heading: '暂时无法打开管理页面',
          statusLabel: '页面加载失败',
          desc: '钓友集管理后台可能刚刚更新，或者网络连接已中断。',
          hint: '请检查网络后重试，无需重复提交登录密码。',
          btnText: '重新打开页面',
          secondaryBtnText: '退出登录',
          supportText: '多次重试仍无法打开时，请联系站点管理员。',
          visualLabel: '钓友集社区管理',
          icon: 'ri:server-line',
          primaryIcon: 'ri:restart-line',
          secondaryIcon: 'ri:logout-box-r-line',
          tone: 'danger',
          imgUrl: unavailableImage
        }
      })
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
  for (const { id, title, icon, tabs } of workspaces) {
    if (!tabs.some((key) => pages.includes(key))) continue
    result.push({
      name: 'Fishing_' + id,
      path: sectionPath(id),
      component: '/fishing/catalog',
      meta: { title, icon, section: id, keepAlive: false }
    })
  }
  const group = 'system'
  const title = '管理与安全',
    icon = 'ri:settings-3-line'
  const children = Object.entries(sections)
    .filter(([id, s]) => s.group === group && pages.includes(id))
    .map(([id, s]) => ({
      name: 'Fishing_' + id,
      path: sectionPath(id),
      component: '/fishing/catalog',
      meta: { title: s.title, section: id, icon: s.icon, keepAlive: false }
    }))
  if (staff.value?.owner)
    children.push({
      name: 'FishingDictionaries',
      path: '/system/dictionaries',
      component: '/fishing/dictionaries',
      meta: {
        title: '业务字典',
        section: 'dictionaries',
        icon: 'ri:book-2-line',
        keepAlive: false
      }
    })
  if (!staff.value?.owner)
    children.push({
      name: 'Security',
      path: '/system/security',
      component: '/fishing/security',
      meta: {
        title: '账号与安全',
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
    resetDictionaries()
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
    if (document.hidden || (!staff.value && !pendingMail.value) || rechecking) return
    rechecking = true
    const before = staff.value
    try {
      await restore()
      if (staff.value && before?.owner !== staff.value.owner) location.reload()
      else if (staff.value) void loadDictionaries()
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
  // The HTML loader covers the module graph and initial Auth restore, including redirects.
  const startup = document.getElementById('art-startup')
  let timer: ReturnType<typeof setTimeout> | undefined
  let pendingPath = ''
  let close: (() => void) | undefined
  function finish(path: string) {
    if (pendingPath !== path) return
    clearTimeout(timer)
    close?.()
    close = undefined
    pendingPath = ''
  }
  router.afterEach((to, _from, failure) => {
    void nextTick(() => {
      if (!failure && startup?.isConnected) startup.dispatchEvent(new Event('ready'))
      finish(to.fullPath)
    })
  })
  router.onError((_err, to) => finish(to.fullPath))
  router.beforeEach(async (to) => {
    clearTimeout(timer)
    pendingPath = to.fullPath
    if (!startup?.isConnected) {
      timer = setTimeout(() => {
        close = loadingService.showLoading(
          to.meta.title ? '正在打开「' + to.meta.title + '」' : '页面加载中'
        )
      }, 120)
    }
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
    if (to.name === 'Exception500') return true
    if (!identity.value) return to.name === 'Login' ? true : '/auth/login'
    if (!staff.value) return to.name === 'Account' ? true : '/auth/account'
    if (!registry.isRegistered()) {
      const info = staff.value
      user.setUserInfo({ userId: info.id, nickName: info.name, platformSuper: false })
      await loadDictionaries()
      if (!staff.value || info.id !== staff.value.id || info.owner !== staff.value.owner)
        return '/auth/login'
      user.setLoginStatus(true)
      const routes = menus(info.pages)
      menu.setMenuList(routes)
      registry.register(routes)
      const worktabs = useWorktabStore()
      // The Pro validator accepts catch-all routes, including retired bookmarks.
      worktabs.opened = worktabs.opened.filter(
        (tab) =>
          tab.path &&
          router.resolve(tab.path).name !== 'Exception404' &&
          !(info.owner && tab.path === '/system/security')
      )
      worktabs.validateWorktabs(router)
      return to.name === 'Login' || to.path === '/' ? HOME_PAGE_PATH : to.fullPath
    }
    if (to.path === '/' || to.name === 'Login') return HOME_PAGE_PATH
    for (const { tabs } of workspaces) {
      const legacy = tabs.slice(1).find((key) => to.path === sectionPath(key))
      if (legacy && staff.value.pages.includes(legacy)) {
        const target = sectionTarget(legacy)
        return { path: target.path, query: { ...to.query, ...target.query }, replace: true }
      }
    }
    // Preserve bookmarks and email callbacks without restoring the retired menu entries.
    if (staff.value.owner && to.path === '/system/settings')
      return {
        path: '/system/users',
        query: { panel: 'comments', user: to.query.user },
        replace: true
      }
    if (staff.value.owner && (to.name === 'Account' || to.path === '/system/security'))
      return { path: '/system/users', query: { panel: 'security' }, replace: true }
    if (to.name === 'Account') return '/system/security'
    return true
  })
  setupAfterEachGuard(router)
  setupRouteErrorRecovery(router)
  app.use(router)
}
