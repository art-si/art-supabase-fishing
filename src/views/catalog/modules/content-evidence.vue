<template>
  <ArtSectionCard :title="heading" :subtitle="subtitle">
    <template #actions><slot name="actions" /></template>
    <div class="space-y-3 text-sm">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <h3 class="min-w-0 flex-1 whitespace-pre-wrap break-words font-semibold leading-6">{{
          item.title || '内容详情'
        }}</h3>
        <ElTag v-if="item.status" round :type="tone(item.status)">{{ label(item.status) }}</ElTag>
      </div>
      <p
        v-if="item.body && item.body !== item.title"
        class="whitespace-pre-wrap break-words leading-6"
        >{{ item.body }}</p
      >
      <ArtDescriptions
        v-if="facts.length"
        :data="item.details"
        :items="facts"
        :columns="2"
        :mobile-columns="1"
        :label-width="108"
      />
      <a
        v-if="item.source"
        class="art-icon-label text-theme"
        :href="item.source"
        target="_blank"
        rel="noopener noreferrer"
        ><ArtSvgIcon icon="ri:external-link-line" />查看来源</a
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
  import { displayTime, label, tone } from '@fishing/domain/catalog'
  const { item } = defineProps<{ item: Evidence; heading: string }>()
  const emit = defineEmits<{ unavailable: [] }>()
  const facts = computed(() =>
    Object.entries(item.details).map(([key, value]) => ({ key, label: key, value }))
  )
  const subtitle = computed(() =>
    [item.author, item.handle, displayTime(item.time)].filter((s) => s && s !== '—').join(' · ')
  )
  const images = computed(() => item.media.filter((f) => f.url && !f.video).map((f) => f.url))
</script>
