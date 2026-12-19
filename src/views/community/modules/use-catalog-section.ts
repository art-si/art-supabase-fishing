import { storeToRefs } from 'pinia'
import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
import { workspaceFor } from '@fishing/domain/catalog'

export function useCatalogSection(workspaceId: 'posts' | 'spots') {
  const { staff } = storeToRefs(useFishingUserStore())
  const route = useRoute()
  const workspace = workspaceFor(workspaceId)
  return computed(() => {
    const tabs = workspace?.tabs.filter((key) => staff.value?.pages.includes(key)) ?? []
    const tab = String(route.query.tab || '')
    if (tab === 'leads' && tabs.includes('spots')) return 'spots'
    return tabs.includes(tab) ? tab : tabs[0]
  })
}
