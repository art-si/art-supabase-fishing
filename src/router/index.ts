import { views } from './views'
import { createSessionRouter } from '@/router/session'
import { loadDictionaries } from '@fishing/api/dictionaries'
import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
import { sectionPath, sectionTarget, workspaces } from '@fishing/domain/catalog'
import { activeMenuRows, HOME_PAGE_PATH, menuRecord } from '@fishing/domain/navigation'
import { readConsoleMenus } from '@fishing/api/navigation'

export { HOME_PAGE_PATH }

const options: Parameters<typeof createSessionRouter>[0] = {
  views,
  login: () => import('@fishing/views/auth/login/index.vue'),
  account: () => import('@fishing/views/system/security/index.vue'),
  routes: [
    {
      path: '/system/user-center',
      component: () => import('@/views/index/index.vue'),
      meta: { isFirstLevel: true },
      children: [
        {
          name: 'FishingUserCenter',
          path: '',
          component: () => import('@fishing/views/system/user-center/index.vue'),
          meta: { title: '个人中心', icon: 'ri:user-3-line' }
        }
      ]
    }
  ],
  session(router) {
    const user = useFishingUserStore()
    return {
      home: HOME_PAGE_PATH,
      sessionKey: user.fishingCapabilityKey,
      restore: user.restore,
      authenticated: () => !!user.identity,
      clear: user.clearFishingSession,
      prepare: loadDictionaries,
      shouldRevalidate: user.shouldRevalidate,
      subscribe: user.setupFishingSession,
      async load(signal) {
        const info = user.staff
        if (!info) return []
        const rows = activeMenuRows(await readConsoleMenus(false, signal), info)
        return rows.map(menuRecord)
      },
      redirect(to) {
        const staff = user.staff
        if (!staff) return
        if (
          to.query.tab === 'reports' &&
          (to.path === sectionPath('posts') || to.meta.canonicalPath === sectionPath('posts')) &&
          router.hasRoute('Fishing_reports')
        ) {
          const query = { ...to.query }
          delete query.tab
          return { name: 'Fishing_reports', query, hash: to.hash, replace: true }
        }
        // Only registered (authorized and enabled) pages may redirect old bookmarks.
        const original = router
          .getRoutes()
          .find((route) => route.name && route.meta.canonicalPath === to.path)
        if (original && original.path !== to.path)
          return { name: original.name, query: to.query, hash: to.hash, replace: true }
        for (const { id, tabs } of workspaces) {
          const legacy = tabs.slice(1).find((key) => to.path === sectionPath(key))
          if (legacy && staff.pages.includes(legacy) && router.hasRoute('Fishing_' + id)) {
            const target = sectionTarget(legacy)
            return {
              name: 'Fishing_' + id,
              hash: to.hash,
              query: { ...to.query, ...target.query },
              replace: true
            }
          }
        }
        const usersEnabled = router.hasRoute('Fishing_users')
        if (staff.owner && usersEnabled && to.path === '/system/settings')
          return {
            name: 'Fishing_users',
            query: { panel: 'comments', user: to.query.user },
            replace: true
          }
        if (staff.owner && (to.name === 'Account' || to.path === '/system/security')) {
          if (usersEnabled)
            return { name: 'Fishing_users', query: { panel: 'security' }, replace: true }
          if (to.name !== 'Account') return '/auth/account'
        }
        if (to.name === 'Account' && router.hasRoute('Security')) return '/system/security'

        return
      }
    }
  }
}

// Vite 重载后，延迟加载的 Pro 菜单可能仍引用带旧时间戳的路由模块。
// 同一文档只创建一次 history，确保菜单、页签和 RouterView 使用同一个路由。
const hot = import.meta.hot?.data as
  { sessionRouter?: ReturnType<typeof createSessionRouter> } | undefined
const sessionRouter = hot?.sessionRouter ?? createSessionRouter(options)
if (hot) hot.sessionRouter = sessionRouter
export const { router, initRouter } = sessionRouter
