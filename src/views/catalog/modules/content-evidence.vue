<template>
  <ArtSectionCard :title="heading" :subtitle="subtitle">
    <div class="space-y-3 text-sm">
      <h3 class="break-all font-semibold">{{ item.title || '内容详情' }}</h3>
      <p
        v-if="item.body && item.body !== item.title"
        class="whitespace-pre-wrap break-words leading-6"
        >{{ item.body }}</p
      >
      <dl v-if="Object.keys(item.details).length" class="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
        <template v-for="(value, key) in item.details" :key="key"
          ><dt class="text-g-600">{{ key }}</dt
          ><dd class="break-words">{{ value }}</dd></template
        >
      </dl>
      <a
        v-if="item.source"
        class="text-theme"
        :href="item.source"
        target="_blank"
        rel="noopener noreferrer"
        >查看来源</a
      >
      <div v-if="item.media.length" class="flex flex-wrap gap-3">
        <template v-for="(file, index) in item.media" :key="index">
          <ElAlert
            v-if="!file.url"
            title="附件暂不可见，请重新读取。"
            :closable="false"
            type="warning"
          />
          <video
            v-else-if="file.video"
            class="max-h-72 max-w-full"
            controls
            preload="metadata"
            :src="file.url"
            @error="emit('unavailable')"
          />
          <ElImage
            v-else
            :src="file.url"
            class="size-24 rounded-lg"
            fit="cover"
            :alt="'内容配图 ' + (index + 1)"
            :preview-src-list="images"
            :initial-index="images.indexOf(file.url)"
            preview-teleported
            @error="emit('unavailable')"
          />
        </template>
      </div>
    </div>
  </ArtSectionCard>
</template>
<script setup lang="ts">
  import type { Evidence } from '@fishing/api/catalog'
  import { displayTime, label } from '@fishing/domain/catalog'
  const { item } = defineProps<{ item: Evidence; heading: string }>()
  const emit = defineEmits<{ unavailable: [] }>()
  const subtitle = computed(() =>
    [item.author, item.handle, displayTime(item.time), item.status && label(item.status)]
      .filter((s) => s && s !== '—')
      .join(' · ')
  )
  const images = computed(() => item.media.filter((f) => f.url && !f.video).map((f) => f.url))
</script>
