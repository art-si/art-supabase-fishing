import { label } from '@fishing/domain/catalog'
import { computed, shallowRef } from 'vue'
import type { DictMap } from '@/types/store'
import { fishing, isObject, str, FishingError, rpc } from './client'

type Option = Api.DataCenter.DictListItem
export type FishingDictionaryGroup = {
  code: string
  directory: string
  name: string
  editable: boolean
  options: Option[]
  custom?: boolean
  version?: number
  sort?: number
}
export const groups = shallowRef<FishingDictionaryGroup[]>([])
export const dictionaryMap = computed<DictMap>(() =>
  Object.fromEntries(groups.value.map((group) => [group.code, group.options]))
)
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
  const version = ++generation
  try {
    const { data, error } = await fishing.rpc('fishing_dictionaries')
    if (version !== generation) return
    if (error || !Array.isArray(data)) throw new FishingError('dict', '选项加载失败')
    const next: FishingDictionaryGroup[] = []
    for (const g of data) {
      if (!isObject(g) || !Array.isArray(g.options) || !str(g.code) || !str(g.name)) continue
      const code = str(g.code),
        name = str(g.name)
      const options = decodeOptions(g.options, code, name)
      next.push({
        code,
        directory: str(g.directory) || '业务字典',
        name,
        editable: g.editable === true,
        options
      })
    }
    if (!next.some((group) => group.code === 'fishingMethod' && group.options.length))
      throw new Error()
    groups.value = next
    dictError.value = ''
  } catch {
    if (version === generation) dictError.value = '暂时无法同步字典，请刷新后重试。'
  }
}

function decodeOptions(options: unknown[], code: string, name: string): Option[] {
  return options.filter(isObject).map((o) => ({
    code,
    name,
    value: str(o.value),
    label: str(o.label),
    status: str(o.status),
    sort: Number(o.sort),
    version: Number(o.version)
  }))
}

export async function loadCustomDictionaries(): Promise<FishingDictionaryGroup[]> {
  const rows = await rpc('fishing_admin', 'custom_dictionary_list')
  if (!Array.isArray(rows)) throw new FishingError('dict', '自定义字典加载失败。')
  return rows.flatMap((g) => {
    if (
      !isObject(g) ||
      !Array.isArray(g.options) ||
      !/^custom_[a-z][a-z0-9_]{1,30}$/.test(str(g.code)) ||
      !str(g.name)
    )
      return []
    const code = str(g.code),
      name = str(g.name)
    return [
      {
        code,
        name,
        directory: '自定义字典',
        editable: true,
        custom: true,
        sort: Number(g.sort),
        version: Number(g.version),
        options: decodeOptions(g.options, code, name)
      }
    ]
  })
}

export async function writeDictionary(
  action:
    | 'save_option'
    | 'custom_dictionary_save_type'
    | 'custom_dictionary_delete_type'
    | 'custom_dictionary_save_option'
    | 'custom_dictionary_delete_option',
  payload: Record<string, unknown>
) {
  const result = await rpc('fishing_admin', action, payload)
  if (!isObject(result) || result.ok !== true) throw new FishingError('dict', '未能确认字典修改。')
}
