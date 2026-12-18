<template>
  <section class="min-w-0 space-y-3" aria-label="地图选点">
    <div class="flex flex-wrap items-center gap-2">
      <ElSegmented
        :disabled="disabled"
        v-model="scope"
        :options="scopes"
        aria-label="搜索范围"
        @change="clearSearch"
      />
      <ElButton class="ml-auto!" :loading="locating" :disabled="disabled" @click="locate">
        <ArtSvgIcon icon="ri:map-pin-line" />定位到我
      </ElButton>
    </div>
    <ElInput
      v-model="query"
      class="w-full"
      clearable
      maxlength="80"
      :disabled="disabled"
      :placeholder="scope === 'water' ? '搜索湖泊、河流、水库' : '搜索城市、地址或地标'"
      @input="clearSearch"
      @keyup.enter="search(1)"
    >
      <template #append
        ><ElButton :loading="searching" :disabled="!query.trim() || disabled" @click="search(1)"
          >搜索</ElButton
        ></template
      >
    </ElInput>
    <p v-if="searchError" role="status" class="text-sm text-g-700">{{ searchError }}</p>
    <div v-if="results.length" class="max-h-40 overflow-auto rounded-lg border border-g-300">
      <button
        v-for="(result, i) in results"
        :key="i"
        type="button"
        :disabled="disabled"
        class="block w-full cursor-pointer p-2 text-left hover:bg-[var(--el-fill-color-light)]"
        @click="choose(result, result.name, scope === 'water')"
      >
        <strong class="text-sm">{{ result.name }}</strong
        ><span class="ml-2 text-xs text-g-700">{{ result.address }}</span>
      </button>
      <ElButton v-if="more" link type="primary" :loading="searching" @click="search(page + 1)"
        >更多地点</ElButton
      >
    </div>
    <div
      class="relative h-56 overflow-hidden rounded-xl border border-g-300 bg-g-100 lg:h-64"
      :class="{ 'pointer-events-none': disabled }"
    >
      <ArtOverlayLoading
        v-if="initializing"
        loading
        overlay
        text="正在加载水域地图…"
        class="absolute! inset-0 z-10"
      />
      <ArtAddressMap
        ref="map"
        @map-click="({ lng, lat }) => choose({ longitude: lng, latitude: lat })"
      />
      <div
        v-if="mapError"
        class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-default p-4 text-sm"
      >
        <span>地图未能加载，仍可搜索地点。</span>
        <ElButton @click="init">重新加载地图</ElButton>
      </div>
    </div>
    <div aria-live="polite">
      <ElAlert v-if="error" type="error" :closable="false" :title="error" show-icon />
      <div
        v-else-if="selected"
        class="flex items-center gap-3 rounded-lg bg-[var(--el-color-primary-light-9)] p-3"
      >
        <ArtSvgIcon class="shrink-0 text-xl text-theme" icon="ri:map-pin-line" />
        <div class="min-w-0 break-words">
          <strong>{{ selected.name }}</strong>
          <div class="mt-1 text-xs text-g-700"
            >{{ selected.address
            }}<template v-if="selected.offset">
              · 已匹配距选点 {{ selected.offset }} 米的水域</template
            ></div
          >
          <div v-if="water && selected.offset !== undefined" class="mt-1 text-xs text-g-700"
            >已核对禁钓范围</div
          >
        </div>
      </div>
      <p v-else class="text-sm leading-6 text-g-700">{{
        checking
          ? water
            ? '正在识别水域并核对禁钓范围…'
            : '正在识别位置…'
          : water
            ? '点选水面或搜索附近水域，确认图钉后再发布。'
            : '点击地图或搜索地址，确认发布位置。'
      }}</p>
    </div>
  </section>
</template>
<script setup lang="ts">
  import ArtOverlayLoading from '@/components/core/feedback/art-overlay-loading/index.vue'
  import ArtAddressMap from '@/components/core/forms/art-address-picker/modules/map.vue'
  import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
  import {
    configureMap,
    searchPlaces,
    resolvePlace,
    useFishingLocation,
    type Place,
    type Point
  } from '@fishing/api/places'
  import { feedback } from '@fishing/api/client'
  const { water, disabled, origin } = defineProps<{
    water: boolean
    disabled: boolean
    origin?: Point
  }>()
  const selected = defineModel<Place>()
  const scopes = useDictionaryOptions('mapSearchScope')
  const scope = ref(water ? 'water' : 'all'),
    query = ref(''),
    results = ref<Place[]>([]),
    more = ref(false),
    page = ref(1)
  const searching = ref(false),
    checking = ref(false),
    locating = ref(false),
    initializing = ref(false)
  const mapError = ref(false),
    error = ref(''),
    searchError = ref('')
  const map = ref<InstanceType<typeof ArtAddressMap>>()
  let searchSeq = 0,
    pickSeq = 0
  const currentLocation = useFishingLocation()
  async function init() {
    mapError.value = false
    initializing.value = true
    try {
      configureMap()
      const base = selected.value || origin
      const sdk = await map.value?.initialize(
        base ? { center: [base.longitude, base.latitude], zoom: 14 } : { zoom: 10 }
      )
      if (!sdk) {
        mapError.value = true
        return
      }
      if (selected.value) pin(selected.value)
    } catch {
      mapError.value = true
    } finally {
      initializing.value = false
    }
  }
  onMounted(init)
  function clearSearch() {
    searchSeq++
    searching.value = false
    results.value = []
    searchError.value = ''
  }
  async function search(next: number) {
    if (!query.value.trim() || searching.value || disabled) return
    if (next === 1) clearSearch()
    const seq = ++searchSeq
    searching.value = true
    try {
      const result = await searchPlaces(query.value.trim(), scope.value, next)
      if (seq !== searchSeq) return
      results.value.push(...result.items)
      more.value = result.more
      page.value = next
      if (!results.value.length) searchError.value = '没有匹配地点，请加上城市名或在地图上选点。'
    } catch (e) {
      if (seq === searchSeq) searchError.value = feedback(e)
    } finally {
      if (seq === searchSeq) searching.value = false
    }
  }
  function pin(p: Point) {
    map.value?.setZoomAndCenter(16, [p.longitude, p.latitude])
    map.value?.setMarker(p.longitude, p.latitude)
  }
  async function locate() {
    const seq = ++pickSeq
    selected.value = undefined
    locating.value = true
    checking.value = false
    error.value = ''
    try {
      const p = await currentLocation()
      if (seq === pickSeq) await choose(p)
    } catch {
      if (seq === pickSeq) error.value = '定位失败，请检查定位权限或直接在地图选点。'
    } finally {
      if (seq === pickSeq) locating.value = false
    }
  }
  async function choose(input: Point, name = '', waterPoi = false) {
    if (disabled) return
    const seq = ++pickSeq
    clearSearch()
    selected.value = undefined
    error.value = ''
    locating.value = false
    checking.value = true
    const p = { longitude: input.longitude, latitude: input.latitude }
    pin(p)
    try {
      const place = await resolvePlace(p, water, name, waterPoi)
      if (seq !== pickSeq) return
      pin(place)
      selected.value = place
    } catch (e) {
      if (seq === pickSeq) error.value = feedback(e)
    } finally {
      if (seq === pickSeq) checking.value = false
    }
  }
  onBeforeUnmount(() => {
    pickSeq++
    searchSeq++
  })
</script>
