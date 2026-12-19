import { useTimeoutFn } from '@vueuse/core'
import { getPage } from '@fishing/api/catalog'

// Follow only the visible page while it contains work still with the classifier.
export function useReviewProgress(refresh: () => void) {
  let version = 0
  let pending = false
  let active = true
  const { start, stop } = useTimeoutFn(
    () => {
      if (!active || !pending) return
      if (document.hidden) start()
      else refresh()
    },
    8000,
    { immediate: false }
  )
  onDeactivated(() => {
    active = false
    stop()
  })
  onActivated(() => {
    active = true
    if (pending) start()
  })
  onScopeDispose(() => {
    active = false
    stop()
  })
  return async (section: string, params: Record<string, unknown>) => {
    const current = ++version
    pending = false
    stop()
    const result = await getPage(section, params)
    if (current === version) {
      pending = result.records.some((row) => row.reviewPhase === 'automatic')
      if (active && pending) start()
    }
    return result
  }
}
