<template>
  <div class="w-full min-w-0">
    <ArtAddressPicker
      hide-region-selector
      detail-label="所在水域"
      detail-placeholder="点击地图选择湖泊、河流或水库"
      label-width="0"
      :map-source="source"
      :disabled="disabled"
      :show-coordinate-hint="false"
      :address-detail="selected?.name"
      :longitude="selected?.longitude"
      :latitude="selected?.latitude"
      @picker-open="stopPrefill"
      @pick-confirm="confirm"
    >
      <template #mapAttribution>
        <div
          class="absolute right-2 bottom-1 z-10 flex flex-wrap gap-x-1 rounded bg-white/95 px-1 text-[11px] leading-4 text-gray-700 max-sm:right-14 max-sm:bottom-8 max-sm:max-w-44"
        >
          <a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer"
            >OpenFreeMap</a
          >
          <a href="https://overturemaps.org/" target="_blank" rel="noopener noreferrer"
            >Overture Maps</a
          >
          <a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer"
            >© OpenMapTiles</a
          >
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            >© OpenStreetMap</a
          >
        </div>
      </template>
    </ArtAddressPicker>
    <div
      class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 text-g-700"
      aria-live="polite"
    >
      <ElTag :type="selected ? 'success' : 'info'" size="small" round>
        {{ pending ? '正在查找附近水域…' : selected ? '已选点' : '未选点' }}
      </ElTag>
      <span v-if="selected?.address">{{ selected.address }}</span>
      <span v-if="selected?.offset">已匹配距选点 {{ selected.offset }} 米的水域</span>
      <span v-if="verifyFishingBan && selected?.offset !== undefined">已核对禁钓范围</span>
      <span>{{ notice || hint }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
  import ArtAddressPicker from 'art-supabase-pro/src/components/core/forms/art-address-picker/index.vue'
  import type {
    AddressLocationPayload,
    AddressMapResult,
    AddressMapSource
  } from 'art-supabase-pro/src/components/core/forms/art-address-picker/types'
  import {
    configureMap,
    searchPlaces,
    resolvePlace,
    locateWaterPoint,
    type Place,
    type Point
  } from '@fishing/api/places'
  import { feedback, isObject } from '@fishing/api/client'
  import { waterZoom } from '@fishing/api/water-match'

  const { disabled, verifyFishingBan, origin, hint, prefill } = defineProps<{
    prefill: boolean
    disabled: boolean
    verifyFishingBan: boolean
    origin?: Point
    hint: string
  }>()
  const selected = defineModel<Place>()
  const pending = ref(false)
  const notice = ref('')
  let deviceCenter: Point | undefined
  const request = new AbortController()

  function stopPrefill() {
    request.abort()
    pending.value = false
  }
  async function nearby(signal: AbortSignal) {
    const point = await locateWaterPoint(signal)
    if (!signal.aborted) deviceCenter = point
    return resolvePlace(point, verifyFishingBan, signal)
  }
  onMounted(async () => {
    if (!prefill || selected.value || disabled) return
    pending.value = true
    const { signal } = request
    try {
      const place = await nearby(signal)
      if (!signal.aborted && !disabled && !selected.value) selected.value = place
    } catch (error) {
      if (!signal.aborted) notice.value = feedback(error, '附近水域暂未确认，可在水域地图选点。')
    } finally {
      pending.value = false
    }
  })
  onBeforeUnmount(stopPrefill)
  onDeactivated(stopPrefill)

  function result(place: Place, zoom?: number): AddressMapResult {
    return {
      longitude: place.longitude,
      latitude: place.latitude,
      address: place.name,
      description: place.address,
      zoom,
      data: place,
      overlay: place.overlay
    }
  }

  const source = computed<AddressMapSource>(() => ({
    configure: configureMap,
    // 未匹配到水域时，保留设备位置作为手选视野，不写入表单。
    get center(): [number, number] | undefined {
      const center = deviceCenter ?? origin
      return center ? [center.longitude, center.latitude] : undefined
    },
    labels: {
      title: '选择水域',
      open: '地图选择',
      search: '搜索水域、地名或附近地标',
      suggestions: '水域和地点建议',
      empty: '试试附近的桥、公园或小区，也可在地图上选点。',
      more: '加载更多',
      locate: '定位到我',
      selected: '已选水域',
      coordinate: '水域坐标',
      prompt: '选择地点或点击地图，自动匹配最近水域',
      confirm: '保存水域',
      checking: verifyFishingBan ? '正在查找最近水域并核对禁钓范围…' : '正在查找最近水域…'
    },
    async search(query, page, signal) {
      try {
        return await searchPlaces(query, page, signal)
      } catch (error) {
        throw new Error(feedback(error, '地点搜索暂时不可用，请稍后重试。'), { cause: error })
      }
    },
    locate: locateWaterPoint,
    async initial(signal) {
      if (selected.value) return result(selected.value, 15)
      if (!prefill || notice.value) return
      try {
        return result(await nearby(signal), 15)
      } catch (error) {
        throw new Error(feedback(error, '附近水域暂未确认，可在地图上选点。'), { cause: error })
      }
    },
    async resolve(point, signal) {
      try {
        const place = await resolvePlace(point, verifyFishingBan, signal)
        return result(place, waterZoom(point, place.overlay))
      } catch (error) {
        throw new Error(feedback(error, '水域暂时无法核实，请重新选点。'), { cause: error })
      }
    }
  }))

  // 只接受本次水域解析的结果。初始视野和取消操作都不改动发布草稿。
  function isPlace(data: unknown): data is Place {
    return (
      isObject(data) &&
      typeof data.longitude === 'number' &&
      typeof data.latitude === 'number' &&
      typeof data.name === 'string' &&
      typeof data.city === 'string' &&
      typeof data.address === 'string'
    )
  }
  function confirm({ data }: AddressLocationPayload) {
    if (disabled || !isPlace(data)) return
    notice.value = ''
    selected.value = data
  }
</script>
