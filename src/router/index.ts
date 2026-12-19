import type { App } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import { normalizeHashRouterBase } from '@/router/hash-history'
import { setupAfterEachGuard } from '@/router/guards/after-each'
import { setupRouteErrorRecovery } from '@/router/guards/error-recovery'
import { createFishingNavigation, fishingNavigationKey } from './core/navigation'
import { setupFishingBeforeEachGuard } from './guards/before-each'
import { staticRoutes } from './routes/static-routes'

export { HOME_PAGE_PATH } from '@fishing/domain/navigation'

export const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: staticRoutes
})

export function initRouter(app: App<Element>) {
  normalizeHashRouterBase(import.meta.env.BASE_URL)
  const navigation = createFishingNavigation(router)
  app.provide(fishingNavigationKey, navigation)
  setupFishingBeforeEachGuard(router, navigation)
  setupAfterEachGuard(router)
  setupRouteErrorRecovery(router)
  app.use(router)
}
