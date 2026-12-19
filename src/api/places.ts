import { fishing, FishingError, isObject, str } from './client'
import { indexedWater } from './water-index'
import {
  distance,
  matchShoreline,
  matchWaterPlaces,
  nearbyWaterMeters,
  nearestShore,
  point,
  shorelineQuery,
  toMap,
  waterRadius,
  type Point,
  type WaterOverlay
} from './water-match'

export type { Point }
export interface Place extends Point {
  name: string
  city: string
  address: string
  offset?: number
  overlay?: WaterOverlay
}
// H5 和后台都使用浏览器授权的设备位置，不把 IP 推算的城市中心当成设备位置。
async function deviceLocation(signal: AbortSignal) {
  signal.throwIfAborted()
  if (!window.isSecureContext)
    throw new FishingError('insecure', '请使用 HTTPS 或在本机通过 localhost 打开页面后定位。')
  if (!navigator.geolocation)
    throw new FishingError('unsupported', '当前浏览器不支持定位，请更换浏览器。')
  const coords = await new Promise<GeolocationCoordinates>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve(coords),
      (error) =>
        reject(
          new FishingError(
            'location',
            error.code === 1
              ? '定位权限未开启，请在浏览器的网站设置中允许访问位置。'
              : error.code === 3
                ? '定位超时，请稍后重试。'
                : '无法获取设备位置，请检查系统定位服务。'
          )
        ),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    )
  })
  signal.throwIfAborted()
  const [longitude, latitude] = toMap([coords.longitude, coords.latitude])
  if (!point(longitude, latitude))
    throw new FishingError('location', '当前位置不在支持的范围内，请手动选择地点。')
  return { longitude, latitude, accuracy: coords.accuracy }
}

export async function locateWaterPoint(signal: AbortSignal): Promise<Point> {
  const { longitude, latitude } = await deviceLocation(signal)
  return { longitude, latitude, source: 'locate' }
}

export async function locateDistanceOrigin(signal: AbortSignal) {
  const { longitude, latitude, accuracy } = await deviceLocation(signal)
  if (accuracy > 25_000 || accuracy < 0 || !Number.isFinite(accuracy))
    throw new FishingError('location', '定位精度不足，请稍后重试。')
  // City only breaks ranking ties. A failed region lookup must not discard a GPS fix.
  const region = await mapCall(
    'region',
    { longitude, latitude },
    AbortSignal.any([signal, AbortSignal.timeout(2000)])
  ).catch(() => undefined)
  signal.throwIfAborted()
  return { longitude, latitude, crs: 'GCJ-02', city: str(region?.city) || str(region?.province) }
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

async function mapCall(action: string, input: Record<string, unknown>, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const timeout = AbortSignal.timeout(15000)
  const { data, error } = await fishing.functions.invoke('amap', {
    body: { action, ...input },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  })
  signal?.throwIfAborted()
  if (error || !isObject(data)) throw new FishingError('map', '地图服务暂时不可用，请稍后重试。')
  return data
}
export async function searchPlaces(query: string, page: number, signal?: AbortSignal) {
  // A landmark is only a search origin. The picker always resolves a fresh water pin.
  const result = await mapCall('search', { query, city: '', kind: 'all', page }, signal)
  const items: Array<Point & { name: string; address: string }> = []
  for (const place of Array.isArray(result.items) ? result.items : []) {
    if (!isObject(place)) continue
    const coordinates = point(place.longitude, place.latitude)
    if (coordinates && str(place.name))
      items.push({ ...coordinates, name: str(place.name), address: str(place.address) })
  }
  return { items, more: result.hasMore === true }
}

async function shoreline(p: Point, signal?: AbortSignal) {
  const result = await mapCall('shoreline', shorelineQuery(p), signal)
  if (result.crs !== 'WGS84' || !isObject(result.water)) return
  const match = matchShoreline(p, result.water)
  if (match) return { ...match, nameUnavailable: result.water.nameUnavailable === true }
}

async function liveWater(p: Point, indexedDistance: number, signal?: AbortSignal) {
  const near = await shoreline(p, signal)
  const reach = waterRadius(p)
  if (near || reach <= nearbyWaterMeters || indexedDistance <= nearbyWaterMeters) return near
  const { regionalCandidate } = await import('./regional-water')
  const candidate = await regionalCandidate(p, reach, signal)
  if (!candidate) return
  const confirmed = await shoreline(candidate, signal)
  if (!confirmed || confirmed.offset > 1500) return
  const offset = distance(p, [confirmed.longitude, confirmed.latitude])
  if (offset <= reach) return { ...confirmed, offset }
}

async function waterNear(p: Point, signal?: AbortSignal) {
  const indexed = await indexedWater(p).catch(() => undefined)
  signal?.throwIfAborted()
  if (indexed?.name && indexed.offset === 0) return indexed
  const hit = await liveWater(p, indexed?.offset ?? Infinity, signal).catch(() => null)
  signal?.throwIfAborted()
  const shore = nearestShore(indexed, hit ?? undefined)
  if (shore?.name && (shore.overlay === indexed?.overlay || !shore.overlay)) return shore

  // Use the verified pin as the anchor for names. Never forward zoom, source,
  // overlay coordinates or the original free-text query to the provider.
  const anchor = shore ?? p
  const { longitude, latitude } = anchor
  // Match H5's preference for a local name within 300 m on the same named
  // water. An unnamed surface can borrow a label farther along its boundary.
  const radius = shore?.name ? 300 : nearbyWaterMeters
  const near = await mapCall('water-places', { longitude, latitude, radius }, signal).catch(
    (error) => {
      if (!shore) throw error
      return null
    }
  )
  signal?.throwIfAborted()
  const natural = matchWaterPlaces(anchor, near?.items, shore?.overlay, radius)
  if (shore)
    return {
      ...shore,
      name:
        (shore.overlay && natural?.name) ||
        shore.name ||
        (!near || hit === null || hit?.nameUnavailable ? '水域名称待确认' : '未命名水域')
    }
  if (!natural) throw new FishingError('water', '附近没有可核实的水域，请点选水面或搜索水域名称。')
  return natural
}
export async function checkBan({ longitude, latitude }: Point, signal?: AbortSignal) {
  const request = fishing.rpc('fishing_spot_creation_check', { longitude, latitude })
  const { data, error } = await (signal ? request.abortSignal(signal) : request)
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
  verifyFishingBan: boolean,
  signal?: AbortSignal
): Promise<Place> {
  if (!point(p.longitude, p.latitude)) throw new FishingError('point', '请选择有效位置。')
  const selected = await waterNear(p, signal)
  const { longitude, latitude } = selected
  // Only a spot requires a city. A missing district cannot invalidate an
  // identified water when publishing a post.
  const region = await mapCall('region', { longitude, latitude }, signal).catch((error) => {
    if (verifyFishingBan || signal?.aborted) throw error
    return undefined
  })
  const city = str(region?.city) || str(region?.province)
  if (verifyFishingBan && !city) throw new FishingError('region', '无法识别所在城市，请重新选择。')
  const address = [city, str(region?.district)].filter(Boolean).join(' · ')
  if (verifyFishingBan) await checkBan(selected, signal)
  return { ...selected, offset: Math.round(selected.offset), address, city }
}
