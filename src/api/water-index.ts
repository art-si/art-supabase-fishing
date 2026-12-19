import manifest from '../assets/water-index/manifest.json'
import {
  closestOnPath,
  nearestShore,
  onWater,
  shorelineQuery,
  toMap,
  waterBounds,
  waterRadius,
  type Pair,
  type Point,
  type WaterMatch,
  type WaterOverlay
} from './water-match'

interface Surface {
  name: string
  coordinates: Pair[][][]
}

export function indexSurfaces(surfaces: Surface[], wgs84: boolean) {
  return surfaces.flatMap(({ name, coordinates }) =>
    coordinates.map((rings) => {
      const [points, ...holes] = wgs84 ? rings.map((ring) => ring.map(toMap)) : rings
      const overlay: WaterOverlay = { type: 'polygon', points, holes }
      return { name, overlay, bounds: waterBounds(points) }
    })
  )
}

// The H5 local outlines are already in GCJ-02. Only its versioned tiles use WGS84.
const tiles = new Map<string, Promise<ReturnType<typeof indexSurfaces>>>()
function load(key: string) {
  const cached = tiles.get(key)
  if (cached) return cached
  const request =
    key === 'local'
      ? import('../assets/water-index/wuhan-water-surfaces.json')
      : import(`../assets/water-index/${manifest.version}/${key}.json`)
  const pending = request
    .then(({ default: data }) => indexSurfaces(data as Surface[], key !== 'local'))
    .catch((error) => {
      tiles.delete(key)
      throw error
    })
  tiles.set(key, pending)
  return pending
}

// A shoreline can border an island. Test both sides and progressively smaller
// offsets so a narrow channel cannot move the pin back onto land.
function inset([x, y]: Pair, overlay: WaterOverlay, scale: number): Pair | undefined {
  for (const meters of [5, 1, 0.25]) {
    for (let step = 0; step < 8; step++) {
      const angle = (step * Math.PI) / 4
      const candidate: Pair = [
        x + (meters * Math.cos(angle)) / scale,
        y + (meters * Math.sin(angle)) / 111320
      ]
      if (onWater(candidate, overlay)) return candidate
    }
  }
}

export function nearestSurface(
  p: Point,
  surfaces: ReturnType<typeof indexSurfaces>,
  reach = waterRadius(p)
) {
  const { longitude, latitude } = p
  const origin: Pair = [longitude, latitude]
  const scale = 111320 * Math.cos((latitude * Math.PI) / 180)
  let best: WaterMatch | undefined
  for (const { name, bounds, overlay } of surfaces) {
    if (
      longitude < bounds.west - reach / scale ||
      longitude > bounds.east + reach / scale ||
      latitude < bounds.south - reach / 111320 ||
      latitude > bounds.north + reach / 111320
    )
      continue
    if (onWater(origin, overlay)) return { longitude, latitude, name, offset: 0, overlay }
    for (const ring of [overlay.points, ...(overlay.holes ?? [])]) {
      const edge = closestOnPath(origin, ring, best?.offset ?? reach)
      if (!edge) continue
      const pin = inset(edge.position, overlay, scale)
      if (!pin) continue
      if (
        p.source === 'map' &&
        Math.hypot((pin[0] - longitude) * scale, (pin[1] - latitude) * 111320) > reach
      )
        continue
      best = { longitude: pin[0], latitude: pin[1], offset: edge.distance, name, overlay }
    }
  }
  return best
}

export async function indexedWater(p: Point) {
  const { longitude, latitude } = shorelineQuery(p)
  const key = `${Math.floor(longitude * 4)}_${Math.floor(latitude * 4)}`
  const local = nearestSurface(p, await load('local'))
  if ((local?.name && local.offset === 0) || !manifest.tiles.includes(key)) return local
  const tile = await load(key).catch(() => undefined)
  return tile ? nearestShore(local, nearestSurface(p, tile)) : local
}
