import { groups } from './dictionaries'

// Preserve platform exports; only the standalone dictionary reads use Fishing data.
export * from '../../node_modules/art-supabase-pro/src/api/data-center'

export async function fetchDictionaryListByTypeCode(code: string) {
  const group = groups.value.find((item) => item.code === code)
  return { data: group?.options ?? [], error: null }
}

export async function fetchDictionaryDisplayItem(code: string, value: string) {
  const { data } = await fetchDictionaryListByTypeCode(code)
  return { data: data.filter((item) => String(item.value) === value), error: null }
}
