import { storeToRefs } from 'pinia'
import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
import { inject, type Component, type InjectionKey } from 'vue'
import type { Router } from 'vue-router'
import { RouteRegistry } from '@/router/core/route-registry'
import { registerApplicationViewModules } from '@/router/core/component-loader'
import { useMenuStore } from '@/store/modules/menu'
import { useWorktabStore } from '@/store/modules/worktab'
import type { AppRouteRecord } from '@/types/router'
import {
  buildApplicationMenuTree,
  normalizeApplicationMenuPaths,
  resolveApplicationLanding
} from '@/router/core/application-menu'
import { runRouteInitializationStage } from '@/router/guards/route-initialization'
import { activeMenuRows, HOME_PAGE_PATH } from '@fishing/domain/navigation'
import { readConsoleMenus } from '@fishing/api/navigation'

registerApplicationViewModules(
  'fishing',
  '/src/views',
  import.meta.glob<{ default: Component }>('/src/views/*/index.vue')
)

export type FishingNavigation = ReturnType<typeof createFishingNavigation>
export const fishingNavigationKey: InjectionKey<FishingNavigation> = Symbol('fishing-navigation')

export function useFishingNavigation() {
  const navigation = inject(fishingNavigationKey)
  if (!navigation) throw new Error('Fishing navigation was not installed')
  return navigation
}

export function createFishingNavigation(router: Router) {
  const userStore = useFishingUserStore()
  const { staff } = storeToRefs(userStore)
  const { fishingCapabilityKey } = userStore
  const registry = new RouteRegistry(router)
  const menu = useMenuStore()
  const worktabs = useWorktabStore()
  let generation = 0
  let navSignature = ''
  let pending: { key: string; task: Promise<boolean> } | undefined

  function clearRoutes() {
    generation++
    pending = undefined
    navSignature = ''
    registry.unregister()
    menu.setMenuList([])
    worktabs.clearAll()
  }
  function installNavigation(): Promise<boolean> {
    const info = staff.value
    if (!info) return Promise.resolve(false)
    const key = fishingCapabilityKey()
    if (pending?.key === key) return pending.task
    const token = ++generation
    const task = (async () => {
      const result = await runRouteInitializationStage('menu-permissions', (signal) =>
        readConsoleMenus(false, signal)
      )
      if (token !== generation || fishingCapabilityKey() !== key) return false
      const rows = activeMenuRows(result, info)
      const signature = JSON.stringify([key, rows])
      if (registry.isRegistered() && navSignature === signature) return false
      const flat: AppRouteRecord[] = rows.map((row) => ({
        id: row.id,
        parentId: row.parentId,
        name: row.name,
        path: row.path,
        component: row.component,
        sort: row.sort,
        type: row.component === '/index/index' ? 'folder' : 'menu',
        meta: {
          title: row.title,
          icon: row.icon,
          isHide: row.hidden,
          isEnable: row.enabled,
          fixedTab: row.id === 'overview',
          section: row.section,
          keepAlive: false
        }
      }))
      const roots = normalizeApplicationMenuPaths(buildApplicationMenuTree(flat))
      // Hidden pages still resolve by URL. A directory should land on a visible
      // child when there is one; it should not show an empty sidebar group.
      for (const root of roots) {
        if (root.type !== 'folder' || !root.children?.length) continue
        const visibleChild = resolveApplicationLanding(root.children)
        if (visibleChild) root.redirect = visibleChild
        else root.meta.isHide = true
      }
      registry.unregister()
      registry.register(roots)
      menu.setMenuList(roots)
      navSignature = signature
      worktabs.opened = worktabs.opened.filter((tab) => {
        if (!tab.path) return false
        const resolved = router.resolve(tab.path)
        if (resolved.name === 'Exception404') return false
        // Align persisted labels with the newly installed menu, without
        // changing custom tab labels or destroying tab visit state.
        if (typeof resolved.meta.title === 'string') tab.title = resolved.meta.title
        if (typeof resolved.meta.icon === 'string') tab.icon = resolved.meta.icon
        return true
      })
      worktabs.validateWorktabs(router)
      return true
    })().finally(() => {
      if (pending?.task === task) pending = undefined
    })
    pending = { key, task }
    return task
  }

  async function refresh() {
    if (!(await installNavigation())) return
    const { path, query, hash, fullPath } = router.currentRoute.value
    if (router.resolve(fullPath).name === 'Exception404') await router.replace(HOME_PAGE_PATH)
    else await router.replace({ path, query, hash, force: true })
  }

  return {
    install: installNavigation,
    clear: clearRoutes,
    refresh,
    isRegistered: () => registry.isRegistered()
  }
}
