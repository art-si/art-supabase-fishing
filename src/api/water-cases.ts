import { FishingError, isObject, rpc, str } from './client'

const categories: Record<string, string> = {
  electric: '疑似电鱼',
  net: '疑似违规网捕',
  poison: '疑似毒鱼／炸鱼',
  other: '其他水域问题'
}

export type CaseDecision = 'actioned' | 'dismissed'
export function readCase(row: unknown) {
  if (
    !isObject(row) ||
    !str(row.id) ||
    typeof row.self !== 'boolean' ||
    !Number.isSafeInteger(row.revision) ||
    !['pending', 'actioned', 'dismissed'].includes(str(row.status))
  )
    throw new FishingError('case', '水域上报记录不完整，请刷新后重试。')
  return {
    id: str(row.id),
    category: categories[str(row.category)] || categories.other,
    region: [
      ...new Set([str(row.province), str(row.city), str(row.district)].filter(Boolean))
    ].join(' · '),
    observedAt: str(row.observed_at),
    createdAt: str(row.created_at),
    resolvedAt: str(row.resolved_at),
    summary: str(row.summary),
    resolution: str(row.resolution),
    self: row.self,
    status: str(row.status),
    revision: Number(row.revision)
  }
}

export type WaterCase = ReturnType<typeof readCase>

export async function waterCases(params: Record<string, unknown>) {
  const current = Number(params.current) || 1
  const size = Number(params.size) || 20
  const result = await rpc('fishing_water_cases', 'queue', {
    keyword: str(params.keyword).trim(),
    state: str(params.state),
    page: current,
    size
  })
  if (!isObject(result) || !Array.isArray(result.records) || typeof result.total !== 'number')
    throw new FishingError('case', '加载水域上报失败，请重试。')
  return { records: result.records.map(readCase), total: result.total, current, size }
}

export async function decideWaterCase(
  row: WaterCase,
  decision: CaseDecision,
  reason: string,
  requestId: string
) {
  const data = await rpc('fishing_water_cases', 'decide', {
    id: row.id,
    revision: row.revision,
    decision,
    reason,
    request_id: requestId
  })
  const result = isObject(data) ? readCase(data.case) : undefined
  if (result?.id !== row.id || result.status !== decision)
    throw new FishingError('case', '未能确认处理结果，请刷新列表后核对。')
}
