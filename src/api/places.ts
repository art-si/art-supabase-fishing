import gcoord from 'gcoord'
import { fishing, FishingError, isObject, str } from './client'
import { useAmapGeolocation } from '@/hooks/core/useAmapGeolocation'

export interface Point {
  longitude: number
  latitude: number
}
export interface Place extends Point {
  name: string
  city: string
  address: string
  offset?: number
}
export const asOrigin = ({ longitude, latitude }: Point) => ({ longitude, latitude, crs: 'GCJ-02' })

export function useFishingLocation() {
  const { getCurrentLocation } = useAmapGeolocation()
  return async () => {
    configureMap()
    const { longitude, latitude } = await getCurrentLocation()
    return asOrigin({ longitude, latitude })
  }
}

export function configureMap() {
  const local =
    import.meta.env.FISHING_LOCAL_MAP &&
    ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  Object.assign(window, {
    _AMapSecurityConfig: {
      serviceHost:
        import.meta.env.VITE_AMAP_SERVICE_HOST ||
        (local
          ? location.origin + '/_AMapService'
          : import.meta.env.VITE_SUPABASE_URL + '/functions/v1/amap-js/_AMapService')
    }
  })
}

async function mapCall(action: string, input: Record<string, unknown>) {
  const { data, error } = await fishing.functions.invoke('amap', {
    body: { action, ...input },
    signal: AbortSignal.timeout(15000)
  })
  if (error || !isObject(data)) throw new FishingError('map', '地图服务暂时不可用，请稍后重试。')
  return data
}
function point(longitude: unknown, latitude: unknown): Point | undefined {
  if (
    typeof longitude === 'number' &&
    typeof latitude === 'number' &&
    longitude >= 72 &&
    longitude <= 137 &&
    latitude >= 3 &&
    latitude <= 55
  )
    return { longitude, latitude }
}
export async function searchPlaces(query: string, kind: string, page: number) {
  const result = await mapCall('search', { query, city: '', kind, page })
  const items: Place[] = []
  for (const place of Array.isArray(result.items) ? result.items : []) {
    if (!isObject(place)) continue
    const coordinates = point(place.longitude, place.latitude)
    if (coordinates && str(place.name))
      items.push({ ...coordinates, name: str(place.name), address: str(place.address), city: '' })
  }
  return { items, more: result.hasMore === true }
}

function pair(v: unknown): v is [number, number] {
  return Array.isArray(v) && !!point(v[0], v[1])
}
async function waterNear(p: Point, waterName: string) {
  // The Fishing shoreline service uses WGS84. AMap, geocoding and stored points all use GCJ-02.
  const [longitude, latitude] = gcoord.transform<[number, number]>(
    [p.longitude, p.latitude],
    gcoord.GCJ02,
    gcoord.WGS84
  )
  const result = await mapCall('shoreline', { longitude, latitude, crs: 'WGS84' }).catch(() => null)
  const hit = result?.water
  if (
    isObject(hit) &&
    pair(hit.point) &&
    typeof hit.distance === 'number' &&
    hit.distance >= 0 &&
    hit.distance <= 2000
  ) {
    const [x, y] = gcoord.transform<[number, number]>(hit.point, gcoord.WGS84, gcoord.GCJ02)
    const coords = hit.distance === 0 ? p : point(x, y)
    if (coords)
      return {
        ...coords,
        offset: Math.round(hit.distance),
        name: str(hit.name) || waterName || '所选水域'
      }
  }
  // Only a provider-classified water POI qualifies as a fallback. Generic search hits never do.
  if (waterName) return { ...p, name: waterName, offset: 0 }
  const near = await mapCall('water-places', { ...p, radius: 2000 })
  let nearest: (Point & { name: string; offset: number }) | undefined
  for (const item of Array.isArray(near.items) ? near.items : []) {
    if (!isObject(item) || !pair(item.point) || !str(item.name)) continue
    const [lng, lat] = item.point
    const offset = Math.round(
      111195 *
        Math.hypot((lng - p.longitude) * Math.cos((p.latitude * Math.PI) / 180), lat - p.latitude)
    )
    if (offset <= 2000 && (!nearest || offset < nearest.offset))
      nearest = { longitude: lng, latitude: lat, offset, name: str(item.name) }
  }
  if (!nearest) throw new FishingError('water', '附近没有可核实的水域，请点选水面或搜索水域名称。')
  return nearest
}
export async function checkBan({ longitude, latitude }: Point) {
  const { data, error } = await fishing.rpc('fishing_spot_creation_check', { longitude, latitude })
  if (error || !isObject(data) || typeof data.blocked !== 'boolean' || !Array.isArray(data.sources))
    throw new FishingError('check', '禁钓范围暂未核实，请重试。')
  if (data.blocked) {
    const source = data.sources.find(isObject)
    throw new FishingError(
      'blocked',
      '此处位于禁钓范围，请重新选点。' +
        (source?.title ? '依据为「' + str(source.title) + '」。' : '')
    )
  }
}
export async function resolvePlace(
  p: Point,
  water: boolean,
  poiName = '',
  waterPoi = false
): Promise<Place> {
  if (!point(p.longitude, p.latitude)) throw new FishingError('point', '请选择有效位置。')
  const selected = water
    ? await waterNear(p, waterPoi ? poiName : '')
    : { ...p, name: poiName, offset: 0 }
  const { longitude, latitude } = selected
  const region = await mapCall('region', { longitude, latitude })
  const city = str(region.city) || str(region.province)
  if (!city) throw new FishingError('region', '无法识别所在城市，请重新选择。')
  const address = [city, str(region.district)].filter(Boolean).join(' · ')
  if (water) await checkBan(selected)
  return { ...selected, name: selected.name || address, address, city }
}
