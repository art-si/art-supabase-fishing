<template>
  <CatalogList
    ref="list"
    :section="section"
    :columns="columns"
    :row-actions="rowActions"
    :header-actions="headerActions"
    :action-width="canEditContent ? 180 : 112"
    :origin="origin"
    :topic="topic"
    :keyword-placeholder="section === 'reports' ? '问题说明、处理结果' : '搜索内容或钓友'"
  >
    <template v-if="locationError || reference" #distance>
      <DistanceReference
        class="ml-auto"
        :error="locationError"
        :locating="locating"
        @retry="locate"
        @select="useReference"
      />
    </template>
    <template #feedback>
      <ElAlert
        v-if="commentPage && !channelOpen"
        :closable="false"
        show-icon
        type="warning"
        :title="closeText"
      />
      <ElAlert
        v-if="
          route.query.compose &&
          (section === 'posts' ? staff?.postComments : waterList && staff?.spotComments)
        "
        :closable="false"
        type="info"
        show-icon
        :title="
          section === 'posts'
            ? '在动态右侧的更多菜单中选择「发表评论」。'
            : '在钓位右侧的更多菜单中选择「发起讨论」。'
        "
      />
      <ElAlert v-if="topic" :closable="false" type="info" title="仅显示所选内容下的互动" />
    </template>
    <ContentDialog
      v-if="canEditContent"
      ref="editor"
      @removed="list?.refreshRemove()"
      :section="section"
      @saved="list?.refresh()"
    />
    <PublishDialog v-if="staff?.owner" ref="publisher" :origin="origin" @saved="onCreated" />
    <CommentDialog v-if="canConfigureComments" ref="comments" @saved="reload" />
    <ThreadDrawer
      v-if="parent"
      ref="thread"
      :section="threads"
      :source-section="section"
      :can-configure-comments="canConfigureComments"
      @settings="openCommentSettings"
      @changed="reload"
    />
  </CatalogList>
</template>
<script setup lang="tsx">
  import type { ArtTableQueryHeaderAction } from '@/components/core/tables/art-table-query/index.vue'
  import CatalogList from './catalog-list.vue'
  import DistanceReference from '@fishing/views/waters/spots/modules/distance-reference.vue'
  import MediaThumbnails from './media-thumbnails.vue'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { editableSections } from '@fishing/domain/batch'
  import { useAuth } from '@/hooks/core/useAuth'
  import CommentDialog from '@fishing/views/system/users/modules/comment-dialog.vue'
  import { useMediaQuery } from '@vueuse/core'
  import PublishDialog from '@fishing/views/community/posts/modules/publish-dialog.vue'
  import { useContentActions, useWorkspaceLocation } from './use-content-actions'
  import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
  import type { ColumnOption } from '@/types'
  import { UserIdentityCell } from '@/management'
  import BusinessTableIdentityCell from '@/components/business/business-table-identity-cell/index.vue'
  import ArtButtonMore, {
    type ButtonMoreItem
  } from '@/components/core/forms/art-button-more/index.vue'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import ContentDialog from './content-dialog.vue'
  import ThreadDrawer from '@fishing/views/community/posts/modules/thread-drawer.vue'
  import ArtSvgIcon from '@/components/core/base/art-svg-icon/index.vue'
  import { ElButton, ElTag } from 'element-plus'
  import type { Row } from '@fishing/api/catalog'
  import {
    displayTime,
    isPendingPublication,
    reviewLabel,
    label,
    sections,
    sectionTarget,
    rowSection,
    tone
  } from '@fishing/domain/catalog'
  const { section, extraColumns, waterSummary } = defineProps<{
    section: string
    extraColumns?: (
      section: string,
      locationFallback: string,
      compact: boolean,
      reference: boolean
    ) => ColumnOption<Row>[]
    waterSummary?: (row: Row) => string
  }>()
  const { staff } = storeToRefs(useFishingUserStore())
  const page = sections[section],
    route = useRoute(),
    router = useRouter()
  const list = ref<InstanceType<typeof CatalogList>>()
  const compact = useMediaQuery('(max-width: 1640px)')
  const commentPage = ['comments', 'discussions'].includes(section)
  const { hasAuth } = useAuth()
  const comments = ref<InstanceType<typeof CommentDialog>>()
  const canConfigureComments = computed(
    () => !!staff.value?.owner && (parent || commentPage) && hasAuth('users:Manage')
  )
  function openCommentSettings() {
    if (canConfigureComments.value) void comments.value?.handleOpen()
  }
  const canEditContent = computed(() => !!staff.value?.owner && editableSections.includes(section))
  const editor = ref<InstanceType<typeof ContentDialog>>()
  const thread = ref<InstanceType<typeof ThreadDrawer>>()
  const waterList = section === 'spots' || section === 'leads'
  const topic = commentPage && typeof route.query.topic === 'string' ? route.query.topic : ''
  const createTitle = (
    { spots: '新增钓位', posts: '发布动态', zones: '新增禁钓提醒' } as Record<string, string>
  )[section]
  const reload = () => {
    void list.value?.refresh()
  }
  const { origin, locating, locationError, locate, useReference } = useWorkspaceLocation(
    waterList,
    () => void nextTick(reload)
  )
  const reference = computed(() => origin.value?.source === 'search')
  const {
    publisher,
    actions,
    run,
    pending,
    threads,
    parent,
    canOpenThread,
    channelOpen,
    closeText
  } = useContentActions(
    section,
    (row) => void list.value?.openDetail(row, true),
    reload,
    (row) => void thread.value?.handleOpen(row)
  )
  const headerActions = computed<ArtTableQueryHeaderAction[]>(() => {
    const items: ArtTableQueryHeaderAction[] = []
    if (canConfigureComments.value) {
      items.push({
        key: 'comment-settings',
        permission: 'users:Manage',
        rowAction: false,
        label: '评论设置',
        icon: 'ri:chat-check-line',
        onClick: openCommentSettings
      })
    }
    if (staff.value?.owner && createTitle) {
      items.push({
        type: 'add',
        permission: section + ':Manage',
        rowAction: false,
        label: createTitle,
        onClick: () => void publisher.value?.handleOpen(section)
      })
    }
    if (staff.value?.owner && commentPage && channelOpen.value) {
      items.push({
        key: 'choose-parent',
        permission: section + ':Manage',
        rowAction: false,
        label: section === 'comments' ? '选择动态评论' : '选择钓位讨论',
        icon: 'ri:chat-1-line',
        buttonProps: { type: 'primary' },
        onClick: chooseParent
      })
    }
    if (topic) {
      items.push({
        key: 'show-all',
        permission: section + ':View',
        rowAction: false,
        label: '查看全部',
        icon: 'ri:list-check',
        onClick: () => void router.push(sectionTarget(section))
      })
    }
    return items
  })
  function onCreated(next: string) {
    if (next === section) list.value?.refreshCreate()
    else reload()
  }
  function chooseParent() {
    void router.push(sectionTarget(section === 'comments' ? 'posts' : 'spots', { compose: '1' }))
  }
  const states = useDictionaryOptions('fishingState'),
    kinds = useDictionaryOptions(section === 'posts' ? 'postKind' : 'fishingKind')

  function rowActions(row: Row) {
    const more = actions(row)
    const permission = rowSection(section, row.kind) + ':Manage'
    return (
      <>
        {canEditContent.value && (
          <ArtButtonTable
            type="edit"
            permission={permission}
            label="编辑"
            loading={editor.value?.loadingId === row.id || pending.value === row.id}
            onClick={() => editor.value?.handleOpen(row)}
          />
        )}
        {canEditContent.value && (
          <ArtButtonTable
            type="delete"
            permission={permission}
            label="删除"
            loading={editor.value?.deletingId === row.id}
            onClick={() => editor.value?.handleOpen(row, true)}
          />
        )}
        {more.length > 0 && (
          <ArtButtonMore list={more} onClick={(item: ButtonMoreItem) => void run(row, item.key)} />
        )}
      </>
    )
  }
  const resolveLabel = (code: string, source: typeof states) =>
    source.find((o) => o.value === code)?.label || label(code)
  function statusCell(row: Row) {
    if (section === 'reports' && row.state === 'pending' && hasAuth('reports:Manage')) {
      const action = row.waterCase ? '处理上报' : '处理举报'
      return (
        <div class="flex flex-wrap items-center gap-2">
          <ElTag type="warning">待处理</ElTag>
          {row.waterCase?.self ? (
            <span class="text-xs text-g-600">需他人处理</span>
          ) : (
            <ElButton type="primary" link onClick={() => void list.value?.openDetail(row, true)}>
              {action}
            </ElButton>
          )}
        </div>
      )
    }
    if (!isPendingPublication(rowSection(section, row.kind), row.state))
      return <ElTag type={tone(row.state)}>{resolveLabel(row.state, states)}</ElTag>
    if (row.reviewPhase === 'automatic')
      return <ElTag type="info">{reviewLabel(row.reviewPhase)}</ElTag>
    const canReview = actions(row).some((action) => action.key === 'process')
    return (
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <ElTag type="warning">{reviewLabel(row.reviewPhase)}</ElTag>
        {canReview ? (
          <ElButton type="primary" link onClick={() => void run(row, 'process')}>
            审核发布
          </ElButton>
        ) : row.own ? (
          <ElButton type="primary" link onClick={() => void list.value?.openDetail(row)}>
            查看审核说明
          </ElButton>
        ) : null}
      </div>
    )
  }
  function columns(): ColumnOption<Row>[] {
    const combine = compact.value && (waterList || section === 'posts')
    const compactWater = combine && waterList
    const items: ColumnOption<Row>[] = [
      {
        prop: 'title',
        label: section === 'spots' ? '钓位与内容' : page.heading,
        minWidth: waterList ? (combine ? 200 : 224) : section === 'posts' ? 212 : 240,
        formatter: (row) => {
          const title = row.title || '未填写标题'
          const secondary = row.waterCase
            ? [row.waterCase.category, row.waterCase.region].filter(Boolean).join(' · ')
            : waterList
              ? waterSummary?.(row)
              : row.summary && row.summary !== row.title
                ? row.summary
                : page.kinds
                  ? ''
                  : resolveLabel(row.kind, kinds)
          const identity = secondary ? (
            <BusinessTableIdentityCell primary={title} secondary={secondary} />
          ) : (
            <strong class="line-clamp-2 break-all text-g-900" title={title}>
              {title}
            </strong>
          )
          if (!waterList || !row.media.length) return identity
          return (
            <div class="flex min-w-0 items-center gap-2">
              <div class="shrink-0">
                <MediaThumbnails files={row.media} size={40} cover label={title} />
              </div>
              {identity}
            </div>
          )
        }
      }
    ]
    const locationFallback = origin.value ? '暂无距离' : locating.value ? '定位中…' : '—'
    if (extraColumns)
      items.push(...extraColumns(section, locationFallback, combine, reference.value))
    if (parent) {
      const label = threads === 'comments' ? '评论' : '讨论'
      items.push({
        prop: 'interaction',
        label: '互动',
        minWidth: compactWater ? 100 : combine ? 136 : 148,
        formatter: (row) =>
          !['posts', 'spots', 'leads'].includes(rowSection(section, row.kind)) ? (
            '—'
          ) : (
            <div class="flex flex-wrap items-center gap-x-1.5 tabular-nums">
              <span>{row.facts.likes ?? 0} 赞</span>
              {canOpenThread(row) ? (
                <ElButton
                  link
                  type="primary"
                  aria-label={'查看' + label + '，' + (row.facts.comments ?? 0) + ' 条'}
                  onClick={() => void run(row, 'thread')}
                >
                  <ArtSvgIcon icon={sections[threads].icon} />
                  {row.facts.comments ?? 0} {label}
                </ElButton>
              ) : (
                <span>
                  {row.facts.comments ?? 0} {label}
                </span>
              )}
            </div>
          )
      })
    }
    if (page.kinds && !(combine && section === 'posts'))
      items.push({
        prop: 'kind',
        label: '类型',
        width: 114,
        formatter: (row) => (row.waterCase ? '水域上报' : resolveLabel(row.kind, kinds))
      })
    if (!['reports', 'leads', 'official'].includes(section))
      items.push({
        prop: 'author',
        label: section === 'spots' ? '发布者 / 来源' : '发布者',
        minWidth: compactWater ? 170 : 206,
        formatter: (row) =>
          rowSection(section, row.kind) === 'official' ? (
            row.summary || '—'
          ) : rowSection(section, row.kind) === 'leads' ? (
            <BusinessTableIdentityCell
              primary={row.facts.source || '钓位线索'}
              secondary={row.facts.observed}
            />
          ) : (
            <UserIdentityCell
              name={row.author || '已注销'}
              account={row.handle}
              avatar={row.avatarUrl}
            />
          )
      })

    items.push({
      prop: 'state',
      label: combine ? (waterList ? '状态与时间' : '状态与提交') : '状态',
      minWidth: section === 'reports' ? 172 : compactWater ? 100 : combine ? 118 : 110,
      formatter: (row) => (
        <div>
          {statusCell(row)}
          {combine && (
            <div class="mt-1 text-xs text-g-700" title={displayTime(row.created_at)}>
              {displayTime(row.created_at).split(' ')[0]}
            </div>
          )}
        </div>
      )
    })
    if (!combine)
      items.push({
        prop: 'created_at',
        label: section === 'leads' ? '核验时间' : section === 'spots' ? '提交 / 核验' : '提交时间',
        width: waterList || section === 'posts' ? 124 : 180,
        formatter: (row) =>
          waterList || section === 'posts' ? (
            <BusinessTableIdentityCell
              primary={displayTime(row.created_at).split(' ')[0]}
              secondary={displayTime(row.created_at).split(' ')[1]}
            />
          ) : (
            displayTime(row.created_at)
          )
      })

    return items
  }
</script>
