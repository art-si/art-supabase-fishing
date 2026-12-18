import { fishing, rpc, isObject, str, FishingError } from './client'
import { publicFacts, waterDetails, type PublicFacts } from './public-facts'
import type { Point } from './places'
import { staff } from './account'

export interface Profile {
  nickname: string
  city: string
  method: string
  bio: string
}
export type AccountAction = 'edit_profile' | 'disable_account' | 'enable_account' | 'delete_account'
export interface Row {
  revision: number
  facts: PublicFacts
  role: string
  city: string
  method: string
  muted: boolean
  commentLimited: boolean
  avatarPath: string
  id: string
  kind: string
  title: string
  summary: string
  author: string
  handle: string
  state: string
  created_at: string
  own: boolean
}
export interface Evidence {
  title: string
  body: string
  author: string
  handle: string
  source: string
  details: Record<string, string>
  media: { url: string; video: boolean }[]
  status: string
  time: string
}
export interface Review {
  id: string
  status: string
  type: string
  revision: number
  contentRevision: number
  token: string
  original?: Evidence
  content: Evidence
  self: boolean
  profile?: Profile
  canDelete?: boolean
  report?: {
    available: boolean
    canHide: boolean
    reason: string
    resolution: string
    changed: boolean
  }
}
function record(data: unknown) {
  if (!isObject(data)) throw new FishingError('contract', '返回内容不完整，请刷新后重试。')
  return data
}
function count(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
export async function getPage(section: string, params: Record<string, unknown>) {
  const data = record(await rpc('fishing_admin', 'list', { ...params, section }))
  if (!Array.isArray(data.records)) throw new FishingError('list', '暂时无法读取列表，请刷新重试。')
  const records: Row[] = data.records.map((value: unknown) => {
    const row = record(value)
    return {
      facts: publicFacts(row),
      revision: count(row.revision),
      id: str(row.id),
      kind: str(row.kind),
      title: str(row.title),
      summary: str(row.summary),
      author: str(row.author),
      handle: str(row.handle),
      state: str(row.state),
      created_at: str(row.created_at),
      role: str(row.role),
      city: str(row.city),
      method: str(row.method),
      muted: row.muted === true,
      commentLimited: row.comment_limited === true,
      avatarPath: str(row.avatar_path),
      own: row.own === true
    }
  })
  return { records, total: count(data.total), size: count(data.size), current: count(data.current) }
}
// Only sign visible page assets. A missing file must not block the user table.
export async function userPortraits(rows: Row[]) {
  const paths = rows
    .filter((row) => !row.own && row.avatarPath && !row.avatarPath.includes('..'))
    .map((row) => row.avatarPath)
  const urls = new Map<string, string>()
  if (paths.length) {
    const { data } = await fishing.storage.from('fishing-media').createSignedUrls(paths, 300)
    for (const file of data || []) {
      if (file.path && file.signedUrl && !file.error) urls.set(file.path, file.signedUrl)
    }
  }
  return urls
}
export interface Stats {
  today: number
  total: number
  waiting: number
}
export async function overview() {
  const result = record(await rpc('fishing_admin', 'overview'))
  const stats: Record<string, Stats> = {}
  for (const [name, info] of Object.entries(record(result.stats ?? {}))) {
    const v = record(info)
    stats[name] = { today: count(v.today), total: count(v.total), waiting: count(v.waiting) }
  }
  if (staff.value) staff.value = { ...staff.value, comments: result.comments === true }
  return stats
}
async function evidence(data: Record<string, unknown>): Promise<Evidence> {
  const author = isObject(data.author) ? data.author : {}
  const details: Record<string, string> = {}
  for (const [k, v] of Object.entries(isObject(data.details) ? data.details : {})) {
    if ((typeof v === 'number' || typeof v === 'string') && v !== '') details[k] = String(v)
  }
  if (isObject(data.water)) Object.assign(details, waterDetails(data))
  const media = await Promise.all(
    (Array.isArray(data.media) ? data.media : []).map(async (item: unknown) => {
      const mediaItem = record(item),
        path = str(mediaItem.path),
        video = mediaItem.kind === 'video'
      if (!path || path.includes('..')) return { url: '', video }
      try {
        const bucket = fishing.storage.from('fishing-media')
        if (!video) {
          const { data: blob } = await bucket.download(path)
          if (blob?.size && blob.type.startsWith('image/'))
            return { url: URL.createObjectURL(blob), video }
        }
        const { data: signed } = await bucket.createSignedUrl(path, video ? 300 : 60)
        return { url: signed?.signedUrl || '', video }
      } catch {
        return { url: '', video }
      }
    })
  )
  const source = str(data.source)
  return {
    author: str(author.nickname),
    handle: str(author.handle),
    title: str(data.title),
    body: str(data.body),
    source: /^https:\/\//i.test(source) ? source : '',
    media,
    details,
    status: str(data.status),
    time: str(data.created_at)
  }
}
export function releaseReview(detail?: Review) {
  for (const item of [detail?.content, detail?.original])
    for (const file of item?.media ?? [])
      if (file.url.startsWith('blob:')) URL.revokeObjectURL(file.url)
}
export async function review(section: string, id: string, origin?: Point): Promise<Review> {
  const data = record(await rpc('fishing_admin', 'item', { section, id, origin }))
  const report = section === 'reports' ? record(data.report) : undefined
  const content = report
    ? isObject(data.content)
      ? data.content
      : { title: '原内容已不可用' }
    : data
  const entry = report || data
  if (entry.id !== id || !str(entry.status))
    throw new FishingError('review', '无法核对内容，请重新打开。')
  const author = isObject(content.author) ? content.author : {}
  const [current, original] = await Promise.all([
    evidence(content),
    isObject(data.current) ? evidence(data.current) : undefined
  ])
  return {
    id,
    status: str(entry.status),
    revision: count(entry.revision),
    type: str(entry.type),
    token: str(entry.token),
    contentRevision: count(data.content_revision),
    content: current,
    original,
    profile:
      section === 'users' && author.id === id
        ? {
            nickname: str(author.nickname),
            city: str(author.city),
            method: str(author.method),
            bio: str(author.bio)
          }
        : undefined,
    canDelete: data.can_delete === true,
    self: data.needs_other_reviewer === true || author.id === staff.value?.id,
    report: report
      ? {
          available: content.status === 'published',
          canHide: data.can_hide === true,
          changed: data.changed === true,
          reason: str(report.reason),
          resolution: str(report.resolution)
        }
      : undefined
  }
}
export async function submitReview(
  section: string,
  detail: Review,
  decision: string,
  reason: string,
  requestId: string,
  account?: { profile?: Profile; confirmation?: string }
) {
  const payload = {
    id: detail.id,
    revision: detail.revision,
    decision,
    reason,
    request_id: requestId
  }
  if (section === 'reports')
    return rpc('fishing_reports', 'decide', {
      ...payload,
      content_revision: detail.contentRevision
    })
  if (section === 'zones') return rpc('fishing_zones_write', 'decide', payload)
  if (['posts', 'comments', 'spots', 'updates'].includes(section))
    return rpc('fishing_moderation', section === 'updates' ? 'proposal_decide' : 'decide', {
      ...payload,
      type: detail.type
    })
  return rpc('fishing_admin', 'change', { ...payload, section, token: detail.token, ...account })
}
