import { dictionaryLabel, groups } from './dictionaries'
import { isObject, str } from './client'

function numeric(x: unknown) {
  return typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : undefined
}
export function publicFacts(record: Record<string, unknown>) {
  const data = isObject(record.water) ? record.water : record
  return {
    topic: str(data.target) || str(data.topic),
    labels: isObject(data.tags) ? data.tags : {},
    method: str(data.method),
    kind: str(data.post_topic),
    species: str(data.species),
    city: str(data.city),
    water: str(data.water_type),
    fee: str(data.fee_note),
    observed: str(data.observed_on),
    source: str(data.source_name),
    status: str(data.fishing_status),
    recorded: str(data.recorded),
    feedback: str(data.feedback),
    likes: numeric(data.likes),
    comments: numeric(data.comments),
    photos: numeric(data.photos),
    videos: numeric(data.videos),
    liked: data.liked === true,
    saved: data.saved === true,
    rank: numeric(data.rank),
    votes: numeric(data.rank_likes),
    distance: numeric(data.distance_m)
  }
}
export type PublicFacts = ReturnType<typeof publicFacts>
export function namesFor(code: string, text: string) {
  return text
    .split('、')
    .filter(Boolean)
    .map((value) => dictionaryLabel(code, value))
    .join('、')
}
export function waterTags(f: PublicFacts) {
  const tags: string[] = []
  if (f.rank && f.rank <= 3 && (f.votes ?? 0) >= 3) tags.push('推荐')
  for (const opt of groups.value.find((g) => g.code === 'spotTag')?.options ?? []) {
    if (f.labels[opt.value] && opt.status === '1') tags.push(opt.label || opt.value)
  }
  if (f.fee) tags.push(dictionaryLabel('spotFee', f.fee))
  if (f.species) tags.push(...namesFor('fishSpecies', f.species).split('、'))
  return [...new Set(tags)]
}
export function fishingLabel(f: PublicFacts) {
  return f.status ? dictionaryLabel('fishingStatus', f.status) : '待核实'
}
export function distanceLabel(m?: number) {
  if (m === undefined) return '—'
  if (m < 100) return '百米内'
  return m < 1000
    ? '约 ' + m + ' 米'
    : '约 ' + (m < 10000 ? m / 1000 : Math.round(m / 1000)) + ' 公里'
}
export function waterDetails(data: Record<string, unknown>, reference = false) {
  const f = publicFacts(data)
  const separateLabels = new Set(namesFor('fishSpecies', f.species).split('、'))
  separateLabels.add(dictionaryLabel('spotFee', f.fee))
  return Object.fromEntries(
    Object.entries({
      水域: f.water,
      垂钓状态: f.status || '待核实',
      钓友反馈:
        f.feedback === 'open'
          ? dictionaryLabel('fishingStatus', 'allowed')
          : f.feedback === 'prohibited'
            ? dictionaryLabel('fishingStatus', 'prohibited')
            : '',
      记录状态: f.recorded !== f.status ? f.recorded : '',
      钓位标签: waterTags(f)
        .filter((tag) => !separateLabels.has(tag))
        .join('、'),
      人气排名: f.rank ? '第 ' + f.rank + ' 名' : '未上榜',
      [reference ? '距参考点' : '距我']: f.distance === undefined ? '' : distanceLabel(f.distance),
      点赞: String(f.likes ?? 0),
      可见讨论: String(f.comments ?? 0),
      来源日期: f.source ? f.observed : ''
    }).filter(([, v]) => !!v)
  )
}
