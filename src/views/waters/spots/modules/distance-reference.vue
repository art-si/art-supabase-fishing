<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-g-700">
    <span role="status">{{ error || '按参考点计算距离' }}</span>
    <ElButton link type="primary" :loading="locating" @click="emit('retry')">
      {{ selected ? '使用我的位置' : '重新定位' }}
    </ElButton>
    <ElSelect
      v-model="selected"
      class="w-56!"
      aria-label="距离参考点"
      placeholder="搜索地名作为参考点"
      filterable
      remote
      :remote-method="search"
      :disabled="locating"
      :loading="loading"
      :no-data-text="searchError || '没有找到地点，请换个地名'"
      value-key="key"
      @change="emit('select', $event)"
    >
      <ElOption v-for="place in places" :key="place.key" :value="place" :label="place.name">
        {{ place.name }} <span class="text-xs text-g-600">{{ place.address }}</span>
      </ElOption>
    </ElSelect>
  </div>
</template>

<script setup lang="ts">
  import { feedback } from '@fishing/api/client'
  import { searchPlaces, type Point } from '@fishing/api/places'

  defineProps<{ error: string; locating: boolean }>()
  const emit = defineEmits<{ retry: []; select: [point: Point] }>()
  type Reference = Point & { name: string; address: string; key: string }
  const selected = shallowRef<Reference>()
  const places = shallowRef<Reference[]>([])
  const loading = ref(false)
  const searchError = ref('')
  let pending: AbortController | undefined
  onBeforeUnmount(() => pending?.abort())
  async function search(query: string) {
    pending?.abort()
    places.value = []
    searchError.value = ''
    loading.value = !!query.trim()
    if (!loading.value) return
    pending = new AbortController()
    const { signal } = pending
    try {
      const { items } = await searchPlaces(query.trim(), 1, signal)
      if (!signal.aborted)
        places.value = items.map((item) => ({
          ...item,
          key: [item.name, item.longitude, item.latitude].join('|')
        }))
    } catch (error) {
      if (!signal.aborted) searchError.value = feedback(error, '地点搜索失败，请重试。')
    } finally {
      if (!signal.aborted) loading.value = false
    }
  }
</script>
