import { label } from '@fishing/domain/catalog'
import { shallowRef } from 'vue'
import { useUserStore } from '@/store/modules/user'
import type { DictMap } from '@/types/store'
import { fishing, isObject, str, FishingError } from './client'

export type Option = Api.DataCenter.DictListItem
export type Group = {
  code: string
  directory: string
  name: string
  editable: boolean
  options: Option[]
}
export const groups = shallowRef<Group[]>([])
export const dictError = shallowRef('')
// Disabled options remain readable on historical records.
export function dictionaryLabel(code: string, value: string) {
  return (
    groups.value.find((g) => g.code === code)?.options.find((o) => o.value === value)?.label ||
    (['fishingState', 'fishingKind', 'fishingDecision'].includes(code) ? label(value) : value)
  )
}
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
    status: [],
    i18nScope: [],
    fishingMethod: [],
    fishingDecision: [],
    fishingState: [],
    fishingKind: [],
    waterType: [],
    spotFee: [],
    fishingStatus: [],
    fishSpecies: [],
    fishingBait: [],
    fishingAdditive: [],
    experienceTopic: [],
    postKind: [],
    weightUnit: [],
    audience: [],
    mapSearchScope: [],
    spotTag: [],
    zoneFeedback: []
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
        version: Number(o.version)
      }))
      map[code] = options
      next.push({
        code,
        directory: str(g.directory) || '业务字典',
        name,
        editable: g.editable === true,
        options
      })
    }
    if (!map.fishingMethod?.length) throw new Error()
    user.setDictMap(map)
    groups.value = next
    dictError.value = ''
  } catch {
    if (version === generation) dictError.value = '暂时无法同步字典，请刷新后重试。'
  }
}
