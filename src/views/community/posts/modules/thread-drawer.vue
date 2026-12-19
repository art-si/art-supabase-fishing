<template>
  <ArtDrawer
    ref="drawer"
    size="min(780px, 100vw)"
    :title="page.title"
    :header-icon="page.icon"
    :show-form-focus-button="false"
    @reset="source = undefined"
  >
    <template #subtitle>
      <div v-if="source" class="truncate" :title="source.title">
        {{ source.title || sections[currentSource].heading }}
      </div>
    </template>
    <div v-if="source && readable" class="business-workspace-page thread-workspace">
      <ElAlert v-if="!channelOpen" :title="closeText" type="warning" :closable="false" show-icon />
      <ArtTableQuery
        ref="table"
        :key="source.facts.topic"
        :api-fn="load"
        :columns-factory="columns"
        :selection-actions="selectionActions"
        :search-items="search"
        :search-bar-props="{ showExpand: false, span: 16 }"
        :table-props="{
          rowKey: 'id',
          stripe: false,
          showHeader: selectionColumns.length > 0,
          showOverflowTooltip: false,
          emptyText: '暂无' + noun,
          emptyDescription: '当前内容下没有符合条件的' + noun + '或回复。',
          paginationOptions: {
            hideOnSinglePage: true,
            layout: 'total, prev, pager, next',
            pagerCount: 5,
            size: 'small'
          }
        }"
      />
      <BatchDialog
        v-if="selectionActions.length"
        ref="batchDialog"
        :section="section"
        @changed="afterBatch"
      />
      <ReviewDrawer ref="review" :section="section" @saved="changed()" />
      <ContentDialog
        v-if="editable"
        ref="editor"
        :section="section"
        @saved="changed()"
        @removed="changed('remove')"
      />
      <PublishDialog v-if="staff?.owner" ref="publisher" @saved="published" />
    </div>
    <template #footer>
      <div class="flex items-center justify-end gap-2">
        <ElButton
          v-if="canConfigureComments"
          class="mr-auto"
          link
          type="primary"
          @click="emit('settings')"
        >
          <ArtSvgIcon icon="ri:chat-check-line" />评论设置
        </ElButton>
        <ElButton @click="drawer?.handleClose()">关闭</ElButton>
        <ElButton
          v-if="source && readable && canReply(source)"
          type="primary"
          @click="publisher?.handleOpen(section, currentSource, source)"
        >
          <ArtSvgIcon icon="ri:chat-1-line" />{{ section === 'comments' ? '发表评论' : '发起讨论' }}
        </ElButton>
      </div>
    </template>
  </ArtDrawer>
</template>

<script setup lang="tsx">
  import { ElButton, ElTag } from 'element-plus'
  import { useAuth } from '@/hooks/core/useAuth'
  import type { ColumnOption } from '@/types'
  import type { ArtDrawerExpose } from '@/components/core/drawers/art-drawer/types'
  import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
  import ArtTableQuery, {
    type ArtTableQueryExpose
  } from '@/components/core/tables/art-table-query/index.vue'
  import ArtButtonMore, {
    type ButtonMoreItem
  } from '@/components/core/forms/art-button-more/index.vue'
  import { UserIdentityCell } from '@/management'
  import MediaThumbnails from '@fishing/views/community/modules/media-thumbnails.vue'
  import ArtSvgIcon from '@/components/core/base/art-svg-icon/index.vue'
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import type { Row } from '@fishing/api/catalog'
  import { useReviewProgress } from '@fishing/views/community/modules/use-review-progress'
  import { FishingError } from '@fishing/api/client'
  import { dictionaryLabel } from '@fishing/api/dictionaries'
  import { displayTime, reviewLabel, rowSection, sections, tone } from '@fishing/domain/catalog'
  import { useContentActions } from '@fishing/views/community/modules/use-content-actions'
  import ReviewDrawer from '@fishing/views/community/modules/review-drawer.vue'
  import BatchDialog from '@fishing/views/community/modules/batch-dialog.vue'
  import { useBatchActions } from '@fishing/views/community/modules/use-batch-actions'
  import ContentDialog from '@fishing/views/community/modules/content-dialog.vue'
  import PublishDialog from './publish-dialog.vue'

  const { section, sourceSection, canConfigureComments } = defineProps<{
    section: 'comments' | 'discussions'
    sourceSection: string
    canConfigureComments: boolean
  }>()
  const emit = defineEmits<{ changed: []; settings: [] }>()
  const { staff } = storeToRefs(useFishingUserStore())
  const { hasAuth } = useAuth()
  const page = sections[section]
  const noun = section === 'comments' ? '评论' : '讨论'
  const source = shallowRef<Row>()
  const drawer = ref<ArtDrawerExpose>()
  const table = ref<ArtTableQueryExpose>()
  const { batchDialog, selectionColumns, selectionActions } = useBatchActions<Row>(section)
  function afterBatch(removed: boolean) {
    table.value?.clearSelection()
    changed(removed ? 'remove' : 'update')
  }
  const review = ref<InstanceType<typeof ReviewDrawer>>()
  const editor = ref<InstanceType<typeof ContentDialog>>()
  const currentSource = computed(() => rowSection(sourceSection, source.value?.kind || ''))
  const readable = computed(
    () => hasAuth(section + ':View') && hasAuth(currentSource.value + ':View')
  )
  const editable = computed(() => staff.value?.owner && hasAuth(section + ':Manage'))
  const { publisher, actions, run, channelOpen, closeText, canReply } = useContentActions(
    section,
    (row) => void review.value?.handleOpen(row.id, true),
    changed
  )
  const search: SearchFormItem[] = [
    {
      key: 'keyword',
      label: '关键词',
      type: 'input',
      props: { clearable: true, maxlength: 100, placeholder: '搜索' + noun + '内容或钓友' }
    }
  ]
  function handleOpen(row: Row) {
    if (
      !readable.value ||
      !hasAuth(rowSection(sourceSection, row.kind) + ':View') ||
      !row.facts.topic ||
      source.value
    )
      return
    source.value = row
    return drawer.value?.handleOpen()
  }
  watch(readable, (allowed) => {
    if (!allowed && source.value) void drawer.value?.handleClose(true)
  })

  const getPage = useReviewProgress(() => {
    if (source.value && readable.value) void table.value?.refreshUpdate()
  })
  function load(params: Record<string, unknown>) {
    const topic = source.value?.facts.topic
    if (!topic || !readable.value) throw new FishingError('FORBIDDEN', '无法访问该内容')
    return getPage(section, { ...params, topic })
  }
  function changed(mode: 'update' | 'remove' | 'create' = 'update') {
    if (!source.value || !readable.value) return
    if (mode === 'remove') void table.value?.refreshRemove()
    else if (mode === 'create') void table.value?.refreshCreate()
    else void table.value?.refreshUpdate()
    emit('changed')
  }
  function published(next: string) {
    if (next === section) changed('create')
  }
  function moreActions(row: Row) {
    const more = actions(row).filter((action) => action.key !== 'reply')
    if (editable.value) {
      more.push(
        { key: 'edit', label: '编辑', auth: section + ':Manage', icon: 'ri:pencil-line' },
        { key: 'delete', label: '删除', auth: section + ':Manage', icon: 'ri:delete-bin-line' }
      )
    }
    return more
  }
  function select(row: Row, item: ButtonMoreItem) {
    if (!readable.value) return
    if (item.key === 'edit' || item.key === 'delete') {
      if (editable.value) void editor.value?.handleOpen(row, item.key === 'delete')
    } else void run(row, item.key)
  }
  function columns(): ColumnOption<Row>[] {
    return [
      ...selectionColumns.value,
      {
        prop: 'title',
        label: page.heading,
        formatter: (row) => {
          const more = moreActions(row)
          return (
            <article class="space-y-2 py-2 text-left">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2 max-sm:basis-full">
                  <UserIdentityCell
                    name={row.author || '已注销'}
                    account={row.handle}
                    avatar={row.avatarUrl}
                  />
                  {row.kind === 'reply' && (
                    <ElTag size="small" type="info">
                      回复
                    </ElTag>
                  )}
                  <ElTag size="small" type={tone(row.state)}>
                    {row.state === 'pending'
                      ? reviewLabel(row.reviewPhase)
                      : dictionaryLabel('fishingState', row.state)}
                  </ElTag>
                </div>
                <BusinessTableRowActions class="ml-auto" row={row}>
                  {row.state === 'pending' && more.some((item) => item.key === 'process') && (
                    <ElButton link type="primary" onClick={() => void run(row, 'process')}>
                      审核发布
                    </ElButton>
                  )}
                  {canReply(row) && (
                    <ElButton link type="primary" onClick={() => void run(row, 'reply')}>
                      <ArtSvgIcon icon="ri:chat-quote-line" />
                      回复
                    </ElButton>
                  )}
                  {more.length > 0 && (
                    <ArtButtonMore
                      list={more}
                      onClick={(item: ButtonMoreItem) => select(row, item)}
                    />
                  )}
                </BusinessTableRowActions>
              </div>
              <div class="space-y-2 sm:pl-12">
                {(row.body || row.title) && (
                  <p class="whitespace-pre-wrap break-all text-sm leading-6 text-g-900">
                    {row.body || row.title}
                  </p>
                )}
                {row.media.length > 0 && <MediaThumbnails files={row.media} size={72} />}
                {row.mediaUnavailable && <p class="text-xs text-g-700">部分附件暂不可见</p>}
                <time class="block text-xs tabular-nums text-g-700" datetime={row.created_at}>
                  {displayTime(row.created_at)}
                </time>
              </div>
            </article>
          )
        }
      }
    ]
  }
  defineExpose({ handleOpen })
</script>

<style scoped>
  .thread-workspace {
    height: max(440px, calc(100dvh - 210px));
  }
</style>
