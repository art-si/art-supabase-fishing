import { storeToRefs } from 'pinia'
import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
import { nextTick } from 'vue'
import type { Router } from 'vue-router'
import { loadingService } from '@/utils/ui/loading'
import { resolveRouteInitializationTarget } from '@/router/guards/route-initialization'
import { sectionPath, sectionTarget, workspaces } from '@fishing/domain/catalog'
import { HOME_PAGE_PATH } from '@fishing/domain/navigation'
import type { FishingNavigation } from '../core/navigation'

export function setupFishingBeforeEachGuard(router: Router, navigation: FishingNavigation) {
  const userStore = useFishingUserStore()
  const { staff, identity } = storeToRefs(userStore)
  const {
    markFishingSessionReady,
    prepareFishingSession,
    restoreFishingSessionOnce,
    setupFishingSession
  } = userStore
  const navFailure = (path: string) => ({
    name: 'Exception500',
    query: { redirect: resolveRouteInitializationTarget(path) },
    replace: true
  })
  setupFishingSession({
    closed: async (reason) => {
      navigation.clear()
      await router.replace(reason === 'expired' ? '/auth/login?expired=1' : '/auth/login')
    },
    refreshed: async (changed) => {
      if (changed) navigation.clear()
      try {
        await navigation.refresh()
      } catch {
        if (!staff.value) return
        navigation.clear()
        await router.replace(navFailure(router.currentRoute.value.fullPath))
      }
    }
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
    if (!(await restoreFishingSessionOnce())) {
      navigation.clear()
      return to.name === 'Exception500' ? true : '/auth/login?expired=1'
    }
    if (to.name === 'Exception500') return true
    if (!identity.value) {
      if (to.name === 'Login') return true
      return {
        name: 'Login',
        query: to.path === '/' ? {} : { redirect: resolveRouteInitializationTarget(to.fullPath) },
        replace: true
      }
    }
    if (!staff.value) return to.name === 'Account' ? true : '/auth/account'

    if (!navigation.isRegistered()) {
      const info = staff.value
      try {
        await Promise.all([prepareFishingSession(), navigation.install()])
      } catch {
        if (!staff.value) return '/auth/login'
        navigation.clear()
        return navFailure(to.fullPath)
      }
      if (!staff.value || info.id !== staff.value.id || info.owner !== staff.value.owner)
        return '/auth/login'
      if (!navigation.isRegistered()) return navFailure(to.fullPath)
      markFishingSessionReady()
      return to.name === 'Login' || to.path === '/' ? HOME_PAGE_PATH : to.fullPath
    }

    if (to.path === '/' || to.name === 'Login') return HOME_PAGE_PATH
    for (const { id, tabs } of workspaces) {
      const legacy = tabs.slice(1).find((key) => to.path === sectionPath(key))
      if (legacy && staff.value.pages.includes(legacy) && router.hasRoute('Fishing_' + id)) {
        const target = sectionTarget(legacy)
        return { path: target.path, query: { ...to.query, ...target.query }, replace: true }
      }
    }
    const usersEnabled = router.hasRoute('Fishing_users')
    if (staff.value.owner && usersEnabled && to.path === '/system/settings')
      return {
        path: '/system/users',
        query: { panel: 'comments', user: to.query.user },
        replace: true
      }
    if (staff.value.owner && (to.name === 'Account' || to.path === '/system/security')) {
      if (usersEnabled)
        return { path: '/system/users', query: { panel: 'security' }, replace: true }
      if (to.name !== 'Account') return '/auth/account'
    }
    if (to.name === 'Account' && router.hasRoute('Security')) return '/system/security'
    return true
  })
}
