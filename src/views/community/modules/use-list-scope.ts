import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
import { sections, sectionTarget, workspaceFor } from '@fishing/domain/catalog'
import { useFishingUserStore } from '@fishing/store/modules/fishing-user'

// Switching queues changes the route, columns and allowed operations together.
// The scope is a navigation field, never a server-side permission or search filter.
export function useListScope(section: string, search?: () => void) {
  const route = useRoute()
  const router = useRouter()
  const { staff } = storeToRefs(useFishingUserStore())
  const reports = section === 'reports' || section === 'water'
  const workspace = workspaceFor(section)
  const combined = computed(
    () => !!staff.value?.pages.includes('spots') && staff.value.pages.includes('leads')
  )
  const spotTypes = computed(() => section === 'spots' && combined.value)
  const initialScope =
    (section === 'spots' && !['spots', 'leads'].includes(String(route.query.tab))) ||
    (section === 'reports' && route.query.tab !== 'reports')
      ? ''
      : section
  const segments = computed(() =>
    workspace?.id === 'spots'
      ? workspace.tabs
          .filter((key) => staff.value?.pages.includes(key) && !(combined.value && key === 'leads'))
          .map((value) => ({
            value,
            icon: sections[value].icon,
            label: value === 'spots' && combined.value ? '钓位列表' : sections[value].title
          }))
      : []
  )
  function changeSegment(value: string) {
    if (!value) return void router.push(sectionTarget('spots'))
    if (value === initialScope || !segments.value.some((option) => option.value === value)) return
    void router.push(sectionTarget(value, value === 'spots' ? { tab: value } : {}))
  }
  const scopeField = computed<SearchFormItem | undefined>(() => {
    if (!reports) return
    const options = [
      { value: 'reports', label: '社区举报' },
      { value: 'water', label: '水域上报' }
    ]
    return {
      key: 'scope',
      type: 'select',
      labelWidth: '70px',
      label: '举报分类',
      props: {
        clearable: true,
        placeholder: '请选择',
        options,
        onChange(value: string) {
          if (value === 'water') {
            if (section !== 'water') void router.push(sectionTarget('reports', { tab: 'water' }))
          } else if (!value || value === 'reports') {
            if (section === 'reports' && !route.query.tab) search?.()
            else void router.push(sectionTarget('reports', value ? { tab: 'reports' } : {}))
          }
        }
      }
    }
  })
  function resetScope() {
    if (reports && route.query.tab) void router.push(sectionTarget('reports'))
    else if (segments.value.length && initialScope) changeSegment('')
  }
  return { scopeField, spotTypes, initialScope, segments, changeSegment, resetScope }
}
