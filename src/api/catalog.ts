import { fishing, rpc, isObject, str, FishingError } from './client'
import { publicFacts, waterDetails, type PublicFacts } from './public-facts'
import type { Point } from './places'
import { readCase, type WaterCase } from './water-cases'
import { commentLinks } from './comment-media'

export interface Profile {
  nickname: string
  city: string
  method: string
  bio: string
}
function readContact(raw: unknown) {
  if (!isObject(raw)) return
  const phone = str(raw.phone).trim()
  return {
    phone: /^\+?861\d{10}$/.test(phone) ? phone.slice(-11) : phone,
    email: str(raw.email),
    phoneConfirmedAt: str(raw.phone_confirmed_at),
    emailConfirmedAt: str(raw.email_confirmed_at),
    registeredAt: str(raw.registered_at),
    lastSignInAt: str(raw.last_sign_in_at),
    suspendedUntil: str(raw.suspended_until),
    role: str(raw.role),
    roleName: str(raw.role_name),
    commentLimited: raw.comment_limited === true
  }
}
export type AccountAction =
  'edit_profile' | 'reset_password' | 'disable_account' | 'enable_account' | 'delete_account'
export function canResetPassword(state: string, contact: Row['contact']) {
  return (
    state !== 'suspended' &&
    state !== 'owner' &&
    !!((contact?.phone && contact.phoneConfirmedAt) || (contact?.email && contact.emailConfirmedAt))
  )
}
type ReviewPhase = 'automatic' | 'manual'
function reviewPhase(row: Record<string, unknown>): ReviewPhase | undefined {
  return row.status === 'pending' || row.state === 'pending'
    ? row.review_phase === 'automatic' || row.review_phase === 'manual'
      ? row.review_phase
      : undefined
    : undefined
}
export interface Row {
  reviewPhase?: ReviewPhase
  waterCase?: WaterCase
  contact?: ReturnType<typeof readContact>
  revision: number
  facts: PublicFacts
  role: string
  city: string
  method: string
  muted: boolean
  commentLimited: boolean
  avatarUrl: string
  body: string
  media: Evidence['media']
  mediaUnavailable: boolean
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
  target?: { name: string; handle: string; avatarUrl: string }
  title: string
  body: string
  author: string
  handle: string
  avatarUrl: string
  mediaUnavailable: boolean
  source: string
  details: Record<string, string>
  media: { id?: string; url: string; video: boolean }[]
  status: string
  time: string
}
export interface Review {
  contact?: ReturnType<typeof readContact>
  id: string
  status: string
  reviewPhase?: ReviewPhase
  reviewReason?: string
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
    hidden: boolean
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
function leadFrame(data: Record<string, unknown>): Evidence['media'] {
  const key = isObject(data.water) ? str(data.water.frame_key) : ''
  if (!/^[a-f0-9]{64}\.jpg$/.test(key)) return []
  const { publicUrl } = fishing.storage.from('fishing-catch-frames').getPublicUrl(key).data
  return [{ url: publicUrl, video: false }]
}
export async function getPage(section: string, params: Record<string, unknown>) {
  const data = record(await rpc('fishing_admin', 'list', { ...params, section }))
  if (!Array.isArray(data.records)) throw new FishingError('list', '暂时无法读取列表，请刷新重试。')
  const thread = !!params.topic && (section === 'comments' || section === 'discussions')
  const rows = data.records.map(record).map((row) => {
    const avatar = section === 'reports' ? '' : str(row.author_avatar_path ?? row.avatar_path)
    const media = thread && Array.isArray(row.media) ? row.media.map(record) : []
    const photos =
      section === 'spots' && row.kind === 'spot' && Array.isArray(row.media)
        ? row.media
            .filter(isObject)
            .filter((file) => file.kind === 'image')
            .map((file) => str(file.path))
        : []
    return { row, avatar, media, photos }
  })
  const [urls, links] = await Promise.all([
    visibleAssets(rows.flatMap(({ avatar, photos }) => [avatar, ...photos])),
    commentLinks(rows.flatMap(({ media }) => media.map((file) => str(file.id))))
  ])
  const records: Row[] = rows.map(({ row, avatar, media, photos }) => {
    const images = photos.flatMap((path) => {
      const url = urls.get(path)
      return url ? [{ url, video: false }] : []
    })
    if ((section === 'spots' || section === 'leads') && row.kind === 'lead')
      images.push(...leadFrame(row))
    return {
      reviewPhase: reviewPhase(row),
      facts: publicFacts(row),
      waterCase:
        section === 'reports' && row.kind === 'water_case' ? readCase(row.water_case) : undefined,
      contact: section === 'users' ? readContact(row.contact) : undefined,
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
      avatarUrl: urls.get(avatar) || '',
      body: str(row.body),
      media: thread
        ? media.map((file) => ({
            url: links.get(str(file.id)) || '',
            video: file.kind === 'video'
          }))
        : images,
      mediaUnavailable: row.media_unavailable === true,
      own: row.own === true
    }
  })
  return { records, total: count(data.total), size: count(data.size), current: count(data.current) }
}
// Only request short-lived links for the current page. Missing files must not hide the text.
export async function visibleAssets(input: string[]) {
  const paths = [...new Set(input.filter((path) => path && !path.includes('..')))]
  const urls = new Map<string, string>()
  if (!paths.length) return urls
  try {
    const { data } = await fishing.storage.from('fishing-media').createSignedUrls(paths, 300)
    for (const file of data || []) {
      if (file.path && file.signedUrl && !file.error) urls.set(file.path, file.signedUrl)
    }
  } catch {
    // Render initials and unavailable thumbnails while storage is offline.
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
  return { stats, comments: result.comments === true }
}
async function evidence(
  data: Record<string, unknown>,
  thread = false,
  reference = false
): Promise<Evidence> {
  const author = isObject(data.author) ? data.author : {}
  const details: Record<string, string> = {}
  for (const [k, v] of Object.entries(isObject(data.details) ? data.details : {})) {
    if ((typeof v === 'number' || typeof v === 'string') && v !== '') details[k] = String(v)
  }
  if (isObject(data.water)) Object.assign(details, waterDetails(data, reference))
  const avatarPath = isObject(author.avatar) ? str(author.avatar.path) : ''
  const target = isObject(data.target_profile) ? data.target_profile : undefined
  const targetAvatar = isObject(target?.avatar) ? str(target.avatar.path) : ''
  const avatars = visibleAssets([avatarPath, targetAvatar])
  const assets = Array.isArray(data.media) ? data.media.map(record) : []
  const links = thread ? await commentLinks(assets.map((file) => str(file.id))) : null
  const media = await Promise.all(
    assets.map(async (mediaItem) => {
      const path = str(mediaItem.path),
        video = mediaItem.kind === 'video'
      if (links) return { url: links.get(str(mediaItem.id)) || '', video }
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
  const urls = await avatars
  return {
    avatarUrl: urls.get(avatarPath) || '',
    target:
      target && str(target.handle)
        ? {
            name: str(target.nickname) || '钓友',
            handle: str(target.handle),
            avatarUrl: urls.get(targetAvatar) || ''
          }
        : undefined,
    mediaUnavailable: data.media_unavailable === true,
    author: str(author.nickname),
    handle: str(author.handle),
    title: str(data.title),
    body: str(data.body),
    source: /^https:\/\//i.test(source) ? source : '',
    media:
      data.type === 'lead'
        ? leadFrame(data)
        : media.map((file, index) => ({ ...file, id: str(assets[index].id) })),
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
export async function review(
  section: string,
  id: string,
  origin?: Point,
  viewerId?: string
): Promise<Review> {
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
    evidence(
      content,
      ['comments', 'discussions'].includes(section) ||
        ['comment', 'discussion'].includes(str(content.type)),
      origin?.source === 'search'
    ),
    isObject(data.current) ? evidence(data.current) : undefined
  ])
  return {
    id,
    status: str(entry.status),
    reviewPhase: reviewPhase(data),
    reviewReason: entry.status === 'pending' ? str(data.review_reason) : '',
    revision: count(entry.revision),
    type: str(entry.type),
    token: str(entry.token),
    contentRevision: count(data.content_revision),
    content: current,
    original,
    contact: section === 'users' ? readContact(data.contact) : undefined,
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
    self: data.needs_other_reviewer === true || (!!viewerId && author.id === viewerId),
    report: report
      ? {
          available: content.status === 'published',
          canHide: data.can_hide === true,
          hidden: content.status === 'hidden' && data.can_confirm_hidden === true,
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
  options?:
    | { blocked_images: string[] }
    | { profile?: Profile; confirmation?: string }
    | { password_mode: 'random' }
    | { password_mode: 'custom'; new_password: string }
) {
  const payload = {
    id: detail.id,
    revision: detail.revision,
    decision,
    reason,
    request_id: requestId,
    ...options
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
  return rpc('fishing_admin', 'change', { ...payload, section, token: detail.token })
}
