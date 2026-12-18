<template>
  <ArtSectionCard :title="heading" :subtitle="subtitle">
    <div class="space-y-3 text-sm">
      <ArtDescriptions
        :data="item"
        :items="facts"
        :columns="1"
        :tablet-columns="1"
        :mobile-columns="1"
        :label-width="108"
      >
        <template #item-body
          ><span class="whitespace-pre-wrap break-all">{{ item.body }}</span></template
        >
        <template #item-status>
          <ElTag round :type="tone(item.status)">{{
            dictionaryLabel(history ? 'fishingDecision' : 'fishingState', item.status)
          }}</ElTag>
        </template>
      </ArtDescriptions>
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
            title="附件暂不可见，请重新打开详情。"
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
  import { displayTime, tone } from '@fishing/domain/catalog'
  import { dictionaryLabel } from '@fishing/api/dictionaries'
  const { item, titleLabel, history } = defineProps<{
    item: Evidence
    heading: string
    titleLabel: string
    history?: boolean
  }>()
  const emit = defineEmits<{ unavailable: [] }>()
  const dict: Record<string, string> = {
    水域: 'waterType',
    费用说明: 'spotFee',
    常用钓法: 'fishingMethod',
    垂钓状态: 'fishingStatus',
    鱼种: 'fishSpecies',
    记录状态: 'fishingStatus',
    钓法: 'fishingMethod',
    饵料: 'fishingBait',
    小药: 'fishingAdditive',
    心得主题: 'experienceTopic'
  }
  const facts = computed(() => [
    { key: 'title', label: titleLabel, value: item.title || item.body || '—' },
    ...(item.status ? [{ key: 'status', label: history ? '处理结果' : '状态' }] : []),
    ...(item.title && item.body && item.body !== item.title
      ? [{ key: 'body', label: history ? '处理说明' : '内容详情' }]
      : []),
    ...Object.entries(item.details).map(([key, value]) => ({
      key,
      label: key,
      value:
        key === '出钓时间'
          ? displayTime(value)
          : dict[key]
            ? value
                .split('、')
                .map((v) => dictionaryLabel(dict[key], v))
                .join('、')
            : value
    }))
  ])
  const subtitle = computed(() =>
    [item.author, item.handle, displayTime(item.time)].filter((s) => s && s !== '—').join(' · ')
  )
  const images = computed(() => item.media.filter((f) => f.url && !f.video).map((f) => f.url))
</script>
