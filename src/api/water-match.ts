import gcoord from 'gcoord'

export type Pair = [number, number]
export interface Point {
  longitude: number
  latitude: number
  source?: 'map' | 'search' | 'locate'
  zoom?: number
}
export interface WaterOverlay {
  type: 'polygon' | 'line'
  points: Pair[]
  holes?: Pair[][]
}
export interface WaterMatch extends Point {
  name: string
  offset: number
  overlay?: WaterOverlay
}

export function point(longitude: unknown, latitude: unknown): Point | undefined {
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

function pair(v: unknown): v is Pair {
  return Array.isArray(v) && v.length === 2 && !!point(v[0], v[1])
}

// Use the H5 location/POI range as a floor. Zooming in on a street must not
// exclude a nearby shore. Overview taps retain the wider 160-pixel reach.
export const nearbyWaterMeters = 2000
export function waterRadius({ latitude, source, zoom }: Point) {
  if (source !== 'map' || zoom === undefined || !Number.isFinite(zoom) || zoom >= 14)
    return nearbyWaterMeters
  const metersPerPixel = (156543.034 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom
  return Math.max(nearbyWaterMeters, Math.min(60000, 160 * metersPerPixel))
}

export function waterZoom(p: Point, shape?: WaterOverlay) {
  if (p.source !== 'map') return 15
  if ((p.zoom ?? 0) >= 14) return
  if (shape?.type !== 'polygon') return 16
  const { west, east, south, north } = waterBounds(shape.points)
  const scale = Math.cos(((south + north) * Math.PI) / 360)
  const width = 111320 * Math.max((east - west) * scale, north - south)
  const zoom = Math.ceil(Math.log2((156543.034 * scale * 48) / width))
  return Math.min(18, Math.max(16, zoom))
}

export function waterBounds(points: Pair[]) {
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity
  for (const [x, y] of points) {
    west = Math.min(west, x)
    east = Math.max(east, x)
    south = Math.min(south, y)
    north = Math.max(north, y)
  }
  return { west, east, south, north }
}

export function shorelineQuery(p: Point) {
  const [longitude, latitude] = gcoord.transform<Pair>(
    [p.longitude, p.latitude],
    gcoord.GCJ02,
    gcoord.WGS84
  )
  return { longitude, latitude, crs: 'WGS84' }
}
export const toMap = (p: Pair) => gcoord.transform<Pair>(p, gcoord.WGS84, gcoord.GCJ02)

function overlay(hit: Record<string, unknown>): WaterOverlay | undefined {
  if (Array.isArray(hit.polygon) && hit.polygon.length) {
    const rings: Pair[][] = []
    for (const ring of hit.polygon) {
      if (!Array.isArray(ring) || ring.length < 3 || !ring.every(pair)) return
      rings.push(ring.map(toMap))
    }
    const [points, ...holes] = rings
    return { type: 'polygon', points, ...(holes.length ? { holes } : {}) }
  }
  if (Array.isArray(hit.line) && hit.line.length >= 2 && hit.line.every(pair))
    return { type: 'line', points: hit.line.map(toMap) }
}

export function distance(p: Point, [x, y]: Pair) {
  return (
    111320 * Math.hypot((x - p.longitude) * Math.cos((p.latitude * Math.PI) / 180), y - p.latitude)
  )
}

export function matchShoreline(p: Point, hit: Record<string, unknown>): WaterMatch | undefined {
  const radius = waterRadius(p)
  const offset = hit.distance
  if (!pair(hit.point) || typeof offset !== 'number' || !(offset >= 0 && offset <= radius)) return
  const pin = offset === 0 ? point(p.longitude, p.latitude) : point(...toMap(hit.point))
  if (!pin || distance(p, [pin.longitude, pin.latitude]) > radius) return
  return {
    ...pin,
    name: typeof hit.name === 'string' ? hit.name.trim() : '',
    offset,
    overlay: overlay(hit)
  }
}

function inside([x, y]: Pair, ring: Pair[]) {
  let odd = false
  let [a, b] = ring[ring.length - 1]
  for (const [c, d] of ring) {
    const crosses = b > y !== d > y
    if (crosses && x < a + ((y - b) * (c - a)) / (d - b)) odd = !odd
    a = c
    b = d
  }
  return odd
}

export function onWater(position: Pair, shape: WaterOverlay) {
  return (
    shape.type === 'polygon' &&
    inside(position, shape.points) &&
    !shape.holes?.some((hole) => inside(position, hole))
  )
}

// Measure to the closest point on a segment. A lake label can be far from
// its shoreline, and the closest point can lie between two stored vertices.
export function closestOnPath([x, y]: Pair, line: Pair[], limit: number) {
  const scale = 111320 * Math.cos((y * Math.PI) / 180)
  let best: { position: Pair; distance: number } | undefined
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1]
    const [c, d] = line[i]
    const dx = (c - a) * scale
    const dy = (d - b) * 111320
    const px = (x - a) * scale
    const py = (y - b) * 111320
    const lengthSquared = dx * dx + dy * dy
    const t = lengthSquared ? Math.min(1, Math.max(0, (px * dx + py * dy) / lengthSquared)) : 0
    const distance = Math.hypot(px - t * dx, py - t * dy)
    if (distance > (best?.distance ?? limit)) continue
    best = { position: [a + (c - a) * t, b + (d - b) * t], distance }
  }
  return best
}

// A name may cross between the two datasets only on the same water surface.
export function nearestShore(indexed?: WaterMatch, live?: WaterMatch): WaterMatch | undefined {
  if (!indexed || !live) return indexed ?? live
  const [closer, other] = live.offset < indexed.offset ? [live, indexed] : [indexed, live]
  if (closer.name || !other.name) return closer
  const sameWater = other.overlay && onWater([closer.longitude, closer.latitude], other.overlay)
  const sameRiver =
    other.overlay?.type === 'line' &&
    closer.overlay &&
    onWater([other.longitude, other.latitude], closer.overlay)
  return sameWater || sameRiver ? { ...closer, name: other.name } : closer
}

// Only the water-places endpoint supplies natural water features and their
// flowing flag. Generic search results cannot qualify or rename another lake.
export function matchWaterPlaces(
  p: Point,
  items: unknown,
  shape?: WaterOverlay,
  radius = nearbyWaterMeters
): WaterMatch | undefined {
  let nearest: WaterMatch | undefined
  if (!Array.isArray(items)) return
  for (const item of items) {
    if (!pair(item?.point) || typeof item.flowing !== 'boolean' || typeof item.name !== 'string')
      continue
    const name = item.name.trim()
    const offset = distance(p, item.point)
    if (!name || offset > radius || (nearest && offset >= nearest.offset)) continue
    if (shape?.type === 'polygon' && !onWater(item.point, shape)) continue
    if (shape?.type === 'line' && (!item.flowing || !closestOnPath(item.point, shape.points, 10)))
      continue
    const [longitude, latitude] = item.point
    nearest = { longitude, latitude, name, offset }
  }
  if (nearest) return { ...nearest, offset: Math.round(nearest.offset) }
}
