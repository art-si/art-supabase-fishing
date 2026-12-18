import { computed, shallowRef } from 'vue'
import { useUserStore } from '@/store/modules/user'
import type { DictMap } from '@/types/store'
import { fishing, isObject, str, FishingError } from './client'

export type Option = Api.DataCenter.DictListItem & { parentName?: string }
export type Group = { code: string; name: string; editable: boolean; options: Option[] }
export const groups = shallowRef<Group[]>([])
export const dictError = shallowRef('')
let generation = 0

export function resetDictionaries() {
  generation++
  groups.value = []
  dictError.value = ''
}
export async function loadDictionaries() {
  const user = useUserStore()
  const version = ++generation
  // Provide empty arrays too so Pro never falls back to its enterprise dictionary service.
  const map: DictMap = {
    fishingMethod: [],
    fishingCity: [],
    fishingDecision: [],
    fishingState: [],
    fishingKind: []
  }
  if (!groups.value.length) user.setDictMap(map)
  try {
    const { data, error } = await fishing.rpc('fishing_dictionaries')
    if (version !== generation) return
    if (error || !Array.isArray(data)) throw new FishingError('dict', '选项加载失败')
    const next: Group[] = []
    for (const g of data) {
      if (!isObject(g) || !Array.isArray(g.options) || !str(g.code) || !str(g.name)) continue
      const code = str(g.code),
        name = str(g.name)
      const options: Option[] = g.options.filter(isObject).map((o) => ({
        code,
        name,
        value: str(o.value),
        label: str(o.label),
        status: str(o.status),
        sort: Number(o.sort),
        version: Number(o.version),
        parentId: str(o.parentId),
        parentName: str(o.parentName)
      }))
      map[code] = options
      next.push({ code, name, editable: g.editable === true, options })
    }
    if (!map.fishingMethod?.length || !map.fishingCity?.length) throw new Error()
    user.setDictMap(map)
    groups.value = next
    dictError.value = ''
  } catch {
    if (version === generation) dictError.value = '暂时无法同步字典，请刷新后重试。'
  }
}

export const cityTree = computed(() => {
  const provinces = new Map<
    string,
    { value: string; label: string; children: { value: string; label: string }[] }
  >()
  const cities = groups.value.find((g) => g.code === 'fishingCity')
  for (const item of cities?.options ?? []) {
    if (!item.parentId || !item.parentName || !item.label || item.status !== '1') continue
    if (!provinces.has(item.parentId))
      provinces.set(item.parentId, { value: item.parentId, label: item.parentName, children: [] })
    provinces.get(item.parentId)!.children.push({ value: item.label, label: item.label })
  }
  return Array.from(provinces.values())
})
