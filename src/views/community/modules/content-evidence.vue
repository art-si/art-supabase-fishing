<template>
  <ArtSectionCard :title="heading" :subtitle="item.time ? displayTime(item.time) : ''">
    <template v-if="item.author || item.handle" #actions>
      <div class="max-w-[min(42vw,18rem)]">
        <UserIdentityCell
          :name="item.author || '已注销'"
          :account="item.handle"
          :avatar="item.avatarUrl"
        />
      </div>
    </template>
    <div class="space-y-3 text-sm">
      <ArtDescriptions
        :data="item"
        :items="facts"
        :columns="columns"
        :tablet-columns="columns"
        :mobile-columns="1"
        :label-width="columns === 2 ? 100 : 118"
      >
        <template v-if="item.target" #item-操作对象>
          <UserIdentityCell
            v-bind="{
              name: item.target.name,
              account: item.target.handle,
              avatar: item.target.avatarUrl
            }"
          />
        </template>
        <template #item-body
          ><span class="whitespace-pre-wrap break-all">{{ item.body }}</span></template
        >
        <template #item-status>
          <ElTag round :type="tone(item.status)">{{
            !history && item.status === 'pending'
              ? '待审核'
              : dictionaryLabel(history ? 'fishingDecision' : 'fishingState', item.status)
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
      <MediaThumbnails :files="item.media" @unavailable="emit('unavailable')" />
    </div>
  </ArtSectionCard>
</template>
<script setup lang="ts">
  import { UserIdentityCell } from '@/management'
  import { useMediaQuery } from '@vueuse/core'
  import type { Evidence } from '@fishing/api/catalog'
  import { displayTime, tone } from '@fishing/domain/catalog'
  import { dictionaryLabel } from '@fishing/api/dictionaries'
  import MediaThumbnails from './media-thumbnails.vue'
  const { item, titleLabel, history } = defineProps<{
    item: Evidence
    heading: string
    titleLabel: string
    history?: boolean
  }>()
  const emit = defineEmits<{ unavailable: [] }>()
  const wide = useMediaQuery('(min-width: 760px)')
  const columns = computed(() =>
    wide.value && !history && Object.keys(item.details).length >= 4 ? 2 : 1
  )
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
    { key: 'title', label: titleLabel, value: item.title || item.body || '—', span: columns.value },
    ...(item.status ? [{ key: 'status', label: history ? '处理结果' : '状态' }] : []),
    ...(item.title && item.body && item.body !== item.title
      ? [{ key: 'body', label: history ? '处理说明' : '内容详情', span: columns.value }]
      : []),
    ...Object.entries(item.details).map(([key, value]) => ({
      key,
      label: key,
      span: value.length > 20 ? columns.value : 1,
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
</script>
