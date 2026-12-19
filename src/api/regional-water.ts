import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { indexSurfaces, nearestSurface } from './water-index'
import { closestOnPath, shorelineQuery, toMap, type Pair, type Point } from './water-match'

// Beyond the detail service's 2 km range, H5 searches a coarser OpenMapTiles
// layer first. A regional feature only supplies a point for a new detail check.
function tileAt(lng: number, lat: number, zoom: number): Pair {
  const size = 2 ** zoom
  const mercator = Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI
  return [Math.floor(((lng + 180) * size) / 360), Math.floor(((1 - mercator) * size) / 2)]
}

function decode(bytes: ArrayBuffer, x: number, y: number, zoom: number) {
  const { water, waterway } = new VectorTile(new PbfReader(bytes)).layers
  const surfaces: Pair[][][] = []
  const channels: Pair[][] = []
  for (const layer of [water, waterway]) {
    if (!layer) continue
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i)
      if (feature.properties.brunnel === 'tunnel') continue
      const shape = feature.toGeoJSON(x, y, zoom).geometry
      if (layer === water) {
        if (shape.type === 'Polygon') surfaces.push(shape.coordinates as Pair[][])
        if (shape.type === 'MultiPolygon') surfaces.push(...(shape.coordinates as Pair[][][]))
      } else {
        if (shape.type === 'LineString') channels.push(shape.coordinates as Pair[])
        if (shape.type === 'MultiLineString') channels.push(...(shape.coordinates as Pair[][]))
      }
    }
  }
  return { surfaces, channels }
}

async function readTile(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error'
  })
  if (!response.ok) throw new Error('无法读取水域地图')
  return response
}

export async function regionalCandidate(
  p: Point,
  radius: number,
  signal?: AbortSignal
): Promise<Point | undefined> {
  const timeout = AbortSignal.timeout(9000)
  const request = signal ? AbortSignal.any([signal, timeout]) : timeout
  const origin = 'https://tiles.openfreemap.org/planet'
  const metadata = await (await readTile(origin, request)).json()
  const template = metadata?.tiles?.[0]
  if (
    typeof template !== 'string' ||
    !/^https:\/\/tiles\.openfreemap\.org\/planet\/[\w-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(template)
  )
    return
  const center = shorelineQuery(p)
  const { longitude, latitude } = center
  const zoom = radius <= 9000 ? 12 : radius <= 25000 ? 10 : 9
  const dy = (radius + 10) / 111320
  const dx = dy / Math.cos((latitude * Math.PI) / 180)
  const [west, north] = tileAt(longitude - dx, latitude + dy, zoom)
  const [east, south] = tileAt(longitude + dx, latitude - dy, zoom)
  const requests = []
  for (let x = west; x <= east; x++) {
    for (let y = north; y <= south; y++) {
      const url = template.replace('{z}/{x}/{y}', [zoom, x, y].join('/'))
      requests.push(
        readTile(url, request).then(async (r) => decode(await r.arrayBuffer(), x, y, zoom))
      )
    }
  }
  // Match in the tiles' WGS84 coordinates. Partial coverage cannot establish
  // which shoreline is closest, so do not select a distant result on a failure.
  const tiles = await Promise.all(requests)
  const coordinates = tiles.flatMap((tile) => tile.surfaces)
  const area = nearestSurface(center, indexSurfaces([{ name: '', coordinates }], false), radius)
  let best: Pair | undefined = area && [area.longitude, area.latitude]
  let limit = area?.offset ?? radius
  for (const tile of tiles) {
    for (const line of tile.channels) {
      const candidate = closestOnPath([longitude, latitude], line, limit)
      if (candidate && candidate.distance < limit) {
        best = candidate.position
        limit = candidate.distance
      }
    }
  }
  if (!best) return
  const [lng, lat] = toMap(best)
  return { longitude: lng, latitude: lat }
}
