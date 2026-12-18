import { fishing, FishingError, rpc, isObject, str } from './client'
import type { Place } from './places'

export interface Attachment {
  id?: string
  url: string
  file?: File
  video: boolean
}
function invalid() {
  return new FishingError('draft', '暂时无法读取完整的作者资料和附件，请稍后重试。')
}
function selection(value: unknown) {
  return str(value).split('、').filter(Boolean)
}
export function chinaTime(date = new Date()) {
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ')
}

// Only the mobile author endpoint can provide an editable photo set or restore a pending draft.
export async function authorDraft(section: string, id: string) {
  const spot = section === 'spots'
  const type = spot ? 'spot' : 'post'
  const draft = await rpc('fishing_read', 'edit_content', { type, id })
  if (
    !isObject(draft) ||
    !isObject(draft.item) ||
    draft.item.id !== id ||
    typeof draft.revision !== 'number' ||
    !isObject(draft.publication) ||
    draft.publication.audience !== 'public' ||
    draft.publication.status !== 'published'
  )
    throw invalid()
  const item = draft.item
  if (!Array.isArray(item.media) || item.media.length > 9) throw invalid()
  const assets = item.media.map((entry: unknown) => {
    if (
      !isObject(entry) ||
      !str(entry.id) ||
      !str(entry.path) ||
      str(entry.path).includes('..') ||
      (entry.kind !== 'image' && (entry.kind !== 'video' || spot))
    )
      throw invalid()
    return { id: str(entry.id), path: str(entry.path), video: entry.kind === 'video' }
  })
  const files: Attachment[] = []
  if (assets.length) {
    const { data, error } = await fishing.storage.from('fishing-media').createSignedUrls(
      assets.map((a) => a.path),
      1800
    )
    if (error || !data) throw invalid()
    for (const { id, path, video } of assets) {
      const url = data.find((f) => f.path === path && !f.error)?.signedUrl
      if (!url) throw invalid()
      files.push({ id, url, video })
    }
  }
  const longitude = spot ? item.longitude : item.location_longitude
  const latitude = spot ? item.latitude : item.location_latitude
  let place: Place | undefined
  if (typeof longitude === 'number' && typeof latitude === 'number') {
    const name = str(item.location_label) || str(item.name) || str(item.city)
    place = { longitude, latitude, name, address: str(item.city), city: str(item.city) }
  }
  const instant = str(item.occurred_at)
  const fields = spot
    ? {
        name: str(item.name),
        access_note: str(item.access_note),
        description: str(item.description),
        water_type: str(item.water_type),
        fee_note: str(item.fee_note),
        fishing_status: str(item.fishing_status) || 'allowed',
        observed_on: str(item.observed_on)
      }
    : {
        title: str(item.title),
        body: str(item.body),
        kind: str(item.kind),
        topic: str(item.topic),
        method: selection(item.method),
        bait: selection(item.bait),
        additives: selection(item.additives),
        count: String(item.count ?? ''),
        length: String(item.length_cm ?? ''),
        weight: String(item.weight_kg ?? ''),
        occurred_at: instant ? chinaTime(new Date(instant)) : str(item.occurred_on) + ' 00:00:00',
        observed_on: str(item.occurred_on)
      }
  return {
    id,
    type,
    revision: draft.revision,
    files,
    place,
    precision: str(item.precision) || 'hidden',
    fields: { ...fields, species: selection(item.species), audience: str(item.audience) }
  }
}
export type AuthorDraft = Awaited<ReturnType<typeof authorDraft>>
