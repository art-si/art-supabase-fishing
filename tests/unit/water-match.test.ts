import assert from 'node:assert/strict'
import test from 'node:test'
import { indexedWater } from '../../src/api/water-index'
import {
  matchShoreline,
  matchWaterPlaces,
  nearestShore,
  onWater,
  point,
  shorelineQuery,
  waterRadius,
  waterZoom,
  type Point
} from '../../src/api/water-match'

const pin: Point = { longitude: 120.14, latitude: 30.24, source: 'map', zoom: 18 }
const search = { ...pin, source: 'search' as const }
const { longitude: x, latitude: y } = shorelineQuery(pin)
const ring = (d: number) => [
  [x - d, y - d],
  [x + d, y - d],
  [x + d, y + d],
  [x - d, y + d],
  [x - d, y - d]
]

test('taps, landmarks and device fixes reach 2 km even at high zoom, with wider overview taps', () => {
  assert.equal(waterRadius(pin), 2000)
  assert.equal(waterRadius({ ...pin, zoom: undefined }), 2000)
  assert.ok(waterRadius({ ...pin, zoom: 9 }) > 40000)
  assert.equal(waterRadius({ ...pin, zoom: 7 }), 60000)
  assert.equal(waterRadius(search), 2000)
  assert.equal(waterRadius({ ...pin, source: 'locate' }), 2000)
  const hit = {
    point: [x, y + 0.001],
    distance: 111.32,
    line: [
      [x - 0.001, y + 0.001],
      [x + 0.001, y + 0.001]
    ]
  }
  assert.deepEqual(matchShoreline(pin, hit), matchShoreline(search, hit))
  const result = matchShoreline(search, hit)
  assert.equal(result?.overlay?.type, 'line')
  assert.ok(result && Math.abs(result.latitude - pin.latitude - 0.001) < 0.00001)
  assert.equal(result.offset, 111.32)
  assert.ok(result.overlay.points[0][0] > x)
  assert.equal(matchShoreline(search, { ...hit, distance: 2000.1 }), undefined)
})

test('the mobile water index moves a bank tap into the lake, but leaves a water tap in place', async () => {
  const bank: Point = { longitude: 114.2175, latitude: 30.5338, zoom: 14, source: 'map' }
  const hit = await indexedWater(bank)
  assert.ok(hit?.overlay)
  assert.equal(hit.name, '墨水湖')
  assert.ok(hit.offset > 395 && hit.offset < 410)
  assert.equal(onWater([bank.longitude, bank.latitude], hit.overlay), false)
  assert.equal(onWater([hit.longitude, hit.latitude], hit.overlay), true)
  assert.equal(waterZoom(bank, hit.overlay), undefined)
  assert.equal(waterZoom({ ...bank, zoom: 13 }, hit.overlay), 16)
  const again = await indexedWater({
    ...bank,
    longitude: hit.longitude,
    latitude: hit.latitude,
    zoom: 17
  })
  assert.equal(again?.offset, 0)
  assert.equal(again.longitude, hit.longitude)
  assert.equal(again.latitude, hit.latitude)
  const zoomed = await indexedWater({ ...bank, zoom: 18 })
  assert.equal(zoomed?.longitude, hit.longitude)
  assert.equal(zoomed?.latitude, hit.latitude)
  assert.equal(await indexedWater(pin), undefined)
})

test('a closer live shoreline wins without borrowing a name from a different lake or an island', () => {
  const lake = matchShoreline(search, {
    name: '外湖',
    point: [x, y + 0.002],
    distance: 220,
    polygon: [ring(0.01), ring(0.001)]
  })
  assert.ok(lake)
  const pond = { ...pin, offset: 0, name: '' }
  assert.equal(nearestShore(lake, pond)?.name, '')
  assert.equal(nearestShore(lake, { ...pond, latitude: pin.latitude + 0.002 })?.name, '外湖')
  assert.equal(nearestShore(lake, { ...pond, offset: 225, name: '小塘' }), lake)
})

test('shoreline requests are WGS84 only, selected pin and polygon rings are GCJ-02', () => {
  assert.deepEqual(shorelineQuery(pin), { longitude: x, latitude: y, crs: 'WGS84' })
  assert.ok(x < pin.longitude - 0.002)
  const result = matchShoreline(pin, {
    name: ' 水库 ',
    point: [x, y],
    distance: 0,
    polygon: [ring(0.01), ring(0.001).map(([lng, lat]) => [lng, lat + 0.003])]
  })
  assert.equal(result?.longitude, pin.longitude)
  assert.equal(result.latitude, pin.latitude)
  assert.equal(result.name, '水库')
  assert.equal(result.source, undefined)
  assert.equal(result.zoom, undefined)
  const shape = result.overlay
  assert.equal(shape?.type, 'polygon')
  assert.equal(shape.holes?.length, 1)
  assert.ok(Math.abs(shape.points[0][0] - pin.longitude + 0.01) < 0.0001)
  const places = [
    { point: [120.14, 30.243], name: '岛上水塘', flowing: false },
    { point: [120.14, 30.253], name: '另一座水库', flowing: false },
    { point: [120.14, 30.245], name: '同一水面', flowing: false }
  ]
  assert.equal(matchWaterPlaces(result, places, shape)?.name, '同一水面')
})

test('a local river label must follow the same channel and respect the H5 name radius', () => {
  const river = {
    type: 'line' as const,
    points: [
      [120.14, 30.24],
      [120.14, 30.25]
    ] as [number, number][]
  }
  const places = [
    { point: [120.14, 30.24], flowing: false, name: '岸边池塘' },
    { point: [120.1402, 30.24], flowing: true, name: '另一条河' },
    { point: [120.14, 30.244], flowing: true, name: '上游河段' },
    { point: [120.14004, 30.242], flowing: true, name: '邻近河段' }
  ]
  assert.equal(matchWaterPlaces(search, places, river, 300)?.name, '邻近河段')
  assert.equal(matchWaterPlaces(search, places.slice(0, 3), river, 300), undefined)
  assert.equal(matchWaterPlaces(search, places.slice(0, 3), river)?.name, '上游河段')
})

test('reject malformed shoreline responses and ordinary POIs, including lookalike names', () => {
  for (const distance of [-1, NaN, Infinity, '0']) {
    assert.equal(matchShoreline(pin, { point: [x, y], distance }), undefined)
  }
  assert.equal(point(120, NaN), undefined)
  assert.equal(matchShoreline(pin, { point: [NaN, y], distance: 0 }), undefined)
  assert.equal(matchWaterPlaces(pin, []), undefined)
  assert.equal(
    matchWaterPlaces(search, [
      { name: '湖边餐馆', point: [120.14, 30.24] },
      { name: '水库路', longitude: 120.14, latitude: 30.24 },
      { name: '太远的湖泊', point: [120.14, 30.26], flowing: false }
    ]),
    undefined
  )
  const feature = { point: [120.14, 30.241], name: '附近水库', flowing: false }
  assert.equal(matchWaterPlaces(pin, [feature])?.name, feature.name)
  assert.equal(matchWaterPlaces(search, [feature])?.name, feature.name)
})
