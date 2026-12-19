<template>
  <div class="business-workspace-page art-full-height">
    <BusinessWorkspaceHeader
      :title="pageTitle"
      :description="page.description"
      :eyebrow="groupTitle[page.group]"
      :icon="String(route.meta.icon || page.icon)"
      density="compact"
    >
      <template v-if="tabs.length > 1" #toolbar>
        <ElSelect
          v-if="narrow"
          :model-value="section"
          :aria-label="pageTitle + '分区'"
          class="w-full"
          @change="switchSection"
        >
          <ElOption v-for="item in tabs" :key="item.value" :label="item.label" :value="item.value">
            <span class="art-icon-label"><ArtSvgIcon :icon="item.icon" />{{ item.label }}</span>
          </ElOption>
        </ElSelect>
        <ElSegmented
          v-else
          :model-value="section"
          :options="tabs"
          :aria-label="pageTitle + '分区'"
          class="max-w-full"
          @change="switchSection"
        >
          <template #default="{ item }">
            <span class="art-icon-label whitespace-nowrap">
              <ArtSvgIcon :icon="item.icon" />{{ item.label }}
            </span>
          </template>
        </ElSegmented>
      </template>
      <template #actions>
        <BusinessTableWorkspaceActions :table="tableRef" />
        <ElButton v-if="waterList" :loading="locating" @click="toggleLocation">
          <ArtSvgIcon icon="ri:map-pin-line" />{{ origin ? '关闭距离' : '显示距我' }}
        </ElButton>
        <ElButton
          v-if="staff?.owner && createTitle"
          type="primary"
          @click="publisher?.handleOpen(section)"
        >
          <ArtSvgIcon icon="ri:add-line" />{{ createTitle }}
        </ElButton>
        <ElButton
          v-if="staff?.owner && commentPage && channelOpen"
          type="primary"
          @click="chooseParent"
        >
          <ArtSvgIcon icon="ri:chat-1-line" />{{
            section === 'comments' ? '选择动态评论' : '选择钓位讨论'
          }}
        </ElButton>
        <ElButton
          v-if="staff?.owner && commentPage && !channelOpen && router.hasRoute('Fishing_users')"
          @click="router.push(sectionTarget('users', { panel: 'comments' }))"
        >
          <ArtSvgIcon icon="ri:chat-check-line" />评论设置
        </ElButton>
        <template v-if="manageUsers">
          <ElButton @click="openSecurity"
            ><ArtSvgIcon icon="ri:shield-check-line" />账号与安全</ElButton
          >
          <ElButton type="primary" @click="comments?.handleOpen()"
            ><ArtSvgIcon icon="ri:chat-check-line" />评论设置</ElButton
          >
        </template>
      </template>
    </BusinessWorkspaceHeader>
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
    <ElAlert v-if="topic" :closable="false" type="info" title="仅显示所选内容下的互动">
      <ElButton link type="primary" @click="router.push(sectionTarget(section))">查看全部</ElButton>
    </ElAlert>
    <div class="catalog-table business-workspace-content min-h-0 flex-1">
      <ArtTableQuery
        ref="tableRef"
        v-model="filters"
        class="h-full"
        focusable
        header-actions-placement="workspace"
        focus-scope-selector=".catalog-table"
        :api-fn="load"
        :columns-factory="columns"
        :enable-cache="false"
        :search-items="search"
        :search-bar-props="{ showExpand: false, span: waterList ? 4 : page.kinds ? 6 : 7 }"
        :table-props="{
          rowKey: 'id',
          stripe: false,
          emptyText: '暂无匹配的记录',
          emptyDescription: '可调整筛选条件或重置查询。'
        }"
      />
    </div>
    <ContentDialog
      v-if="canEditContent"
      ref="editor"
      @removed="tableRef?.refreshRemove()"
      :section="section"
      @saved="tableRef?.refreshData()"
    />
    <template v-if="manageUsers">
      <AccountDialog
        ref="account"
        @removed="tableRef?.refreshRemove()"
        @saved="tableRef?.refreshData()"
      />
      <CommentDialog ref="comments" @saved="tableRef?.refreshData()" />
      <ArtDialog ref="security" :show-confirm-button="false" cancel-text="关闭">
        <AccountSecurity embedded ref="securityForm" />
        <template #footer-left>
          <ElButton link :disabled="securityForm?.busy" @click="securityForm?.leave()">
            <ArtSvgIcon icon="ri:logout-box-r-line" />退出登录
          </ElButton>
        </template>
      </ArtDialog>
    </template>
    <PublishDialog v-if="staff?.owner" ref="publisher" :origin="origin" @saved="onCreated" />
    <ReviewDrawer
      ref="drawer"
      :origin="origin"
      :section="section"
      @saved="tableRef?.refreshData()"
    />
  </div>
</template>
<script setup lang="tsx">
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { useMediaQuery } from '@vueuse/core'
  import PublishDialog from './publish-dialog.vue'
  import { useContentActions, useWorkspaceLocation } from './use-content-actions'
  import { extraColumns, waterSummary } from './extra-columns'
  import { namesFor } from '@fishing/api/public-facts'
  import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
  import type { ColumnOption } from '@/types'
  import type { ArtTableQueryExpose } from '@/components/core/tables/art-table-query/index.vue'
  import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import BusinessTableIdentityCell from '@/components/business/business-table-identity-cell/index.vue'
  import ArtButtonMore, {
    type ButtonMoreItem
  } from '@/components/core/forms/art-button-more/index.vue'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import AccountSecurity from '@fishing/views/security/index.vue'
  import CommentDialog from './comment-dialog.vue'
  import ContentDialog from './content-dialog.vue'
  import AccountDialog from './account-dialog.vue'
  import { ElAvatar, ElTag } from 'element-plus'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import { getPage, userPortraits, type Row } from '@fishing/api/catalog'
  import {
    displayTime,
    label,
    sections,
    sectionTarget,
    workspaceFor,
    tone
  } from '@fishing/domain/catalog'
  import ReviewDrawer from './review-drawer.vue'
  const { avatarUrl, staff } = storeToRefs(useFishingUserStore())

  const { section } = defineProps<{ section: string }>()
  const groupTitle: Record<string, string> = {
    community: 'COMMUNITY MODERATION',
    waters: 'FISHING WATERS',
    system: 'ADMINISTRATION'
  }
  const page = sections[section],
    route = useRoute()
  const router = useRouter()
  const pageTitle = computed(() => String(route.meta.title || page.title))
  const workspace = workspaceFor(section)
  const compact = useMediaQuery('(max-width: 1640px)')
  const narrow = useMediaQuery('(max-width: 900px)')
  const tabs = computed(() =>
    (workspace?.tabs ?? [])
      .filter((value) => staff.value?.pages.includes(value))
      .map((value) => ({
        value,
        label: value === 'spots' ? '共享钓位' : sections[value].title,
        icon: sections[value].icon
      }))
  )
  function switchSection(key: string | number | boolean) {
    if (typeof key === 'string' && tabs.value.some((t) => t.value === key))
      void router.push(sectionTarget(key))
  }
  const commentPage = ['comments', 'discussions'].includes(section)
  const canEditContent = computed(
    () =>
      !!staff.value?.owner &&
      [
        'posts',
        'spots',
        'comments',
        'discussions',
        'reports',
        'updates',
        'zones',
        'official',
        'leads'
      ].includes(section)
  )
  const editor = ref<InstanceType<typeof ContentDialog>>()
  const manageUsers = computed(() => section === 'users' && staff.value?.owner)
  const comments = ref<InstanceType<typeof CommentDialog>>()
  const security = ref<ArtDialogExpose>()
  const securityForm = ref<InstanceType<typeof AccountSecurity>>()
  function openSecurity() {
    return security.value?.handleOpen(undefined, {
      title: '账号与安全',
      subtitle: '仅管理当前登录账号，和钓友集移动端同步。',
      size: 'sm',
      onClose: () => !securityForm.value?.busy
    })
  }
  onMounted(() => {
    if (!manageUsers.value) return
    if (route.query.panel === 'security') void openSecurity()
    if (route.query.panel === 'comments')
      void comments.value?.handleOpen(
        typeof route.query.user === 'string' ? route.query.user : undefined
      )
  })
  const channelOpen = computed(() =>
    section === 'comments' ? staff.value?.postComments : staff.value?.spotComments
  )
  const closeText = computed(
    () =>
      (staff.value?.comments ? (section === 'comments' ? '钓鱼圈评论' : '钓位评论') : '全站评论') +
      '已关闭。历史记录仍可审核，移动端不展示评论和附件。'
  )
  const account = ref<InstanceType<typeof AccountDialog>>()
  const drawer = ref<InstanceType<typeof ReviewDrawer>>(),
    tableRef = ref<ArtTableQueryExpose>()
  const waterList = section === 'spots' || section === 'leads'
  const topic = commentPage && typeof route.query.topic === 'string' ? route.query.topic : ''
  const createTitle = (
    { spots: '新增钓位', posts: '发布动态', zones: '新增禁钓提醒' } as Record<string, string>
  )[section]
  const reload = () => {
    void tableRef.value?.refreshData()
  }
  const { origin, locating, toggleLocation } = useWorkspaceLocation(reload)
  const { publisher, actions, run, pending } = useContentActions(
    section,
    (row) => void drawer.value?.handleOpen(row.id, true),
    reload
  )
  function onCreated(next: string) {
    if (next === section) {
      filters.value = { keyword: '', state: '', kind: '', water_type: '', fishing_status: '' }
      nextTick(() => tableRef.value?.refreshCreate())
    } else reload()
  }
  function chooseParent() {
    void router.push(sectionTarget(section === 'comments' ? 'posts' : 'spots', { compose: '1' }))
  }
  const filters = ref({
    water_type: '',
    fishing_status: '',
    keyword: typeof route.query.author === 'string' ? route.query.author : '',
    state: page.states.includes(String(route.query.state)) ? String(route.query.state) : '',
    kind: ''
  })
  const waterTypes = useDictionaryOptions('waterType'),
    fishingStatuses = useDictionaryOptions('fishingStatus')
  const states = useDictionaryOptions('fishingState'),
    kinds = useDictionaryOptions(section === 'posts' ? 'postKind' : 'fishingKind')
  const options = (values: string[], source: typeof states) =>
    source.length
      ? source.filter((o) => values.includes(o.value))
      : values.map((value) => ({ label: label(value), value }))
  const search = computed(() => {
    const fields: SearchFormItem[] = [
      {
        key: 'keyword',
        label: '关键词',
        span: waterList ? 6 : undefined,
        type: 'input',
        props: {
          placeholder:
            section === 'users'
              ? '昵称、钓友号、完整手机或邮箱'
              : section === 'reports'
                ? '问题说明、处理结果'
                : '搜索内容或钓友',
          maxlength: 100,
          clearable: true
        }
      }
    ]
    if (page.states.length)
      fields.push({
        key: 'state',
        label: '状态',
        type: 'select',
        props: { options: options(page.states, states), clearable: true, placeholder: '全部状态' }
      })
    if (page.kinds)
      fields.push({
        key: 'kind',
        label: '类型',
        type: 'select',
        props: { options: options(page.kinds, kinds), clearable: true, placeholder: '全部类型' }
      })
    if (waterList)
      fields.push(
        {
          key: 'water_type',
          label: '水域',
          type: 'select',
          props: { options: waterTypes, clearable: true, placeholder: '全部水域' }
        },
        {
          key: 'fishing_status',
          label: '垂钓状态',
          type: 'select',
          props: { options: fishingStatuses, clearable: true, placeholder: '全部钓况' }
        }
      )
    return fields
  })
  const portraits = shallowRef(new Map<string, string>())
  let pageVersion = 0
  async function load(params: Record<string, unknown>) {
    const version = ++pageVersion
    const result = await getPage(section, {
      ...params,
      ...(origin.value ? { origin: origin.value } : {}),
      ...(topic ? { topic } : {})
    })
    if (manageUsers.value && version === pageVersion) {
      void userPortraits(result.records)
        .then((images) => {
          if (version === pageVersion) portraits.value = images
        })
        .catch(() => {
          if (version === pageVersion) portraits.value = new Map()
        })
    }
    return result
  }
  function moreActions(row: Row): ButtonMoreItem[] {
    const restore = row.state === 'suspended'
    return [
      ...(!restore
        ? [
            {
              key: 'permissions',
              label: '权限与发言限制',
              icon: 'ri:user-add-line',
              auth: 'users:Manage'
            }
          ]
        : []),
      {
        key: 'comment_access',
        label: '评论设置',
        icon: 'ri:chat-check-line',
        auth: 'users:Manage'
      },
      {
        key: restore ? 'enable_account' : 'disable_account',
        label: restore ? '恢复账号' : '停用账号',
        icon: restore ? 'ri:user-follow-line' : 'ri:user-forbid-line',
        auth: 'users:Manage'
      },
      ...actions(row),
      {
        key: 'delete_account',
        label: label('delete_account'),
        icon: 'ri:delete-bin-line',
        auth: 'users:Manage'
      }
    ]
  }
  function rowActions(row: Row) {
    const manage =
      section === 'users' &&
      staff.value?.owner &&
      !row.own &&
      row.id !== staff.value.id &&
      row.role !== 'owner' &&
      row.state !== 'owner'
    const more = actions(row)
    return (
      <BusinessTableRowActions>
        <ArtButtonTable
          type="view"
          permission={section + ':View'}
          label="查看"
          icon="ri:eye-line"
          onClick={() => drawer.value?.handleOpen(row.id)}
        />
        {canEditContent.value && (
          <ArtButtonTable
            type="edit"
            permission={section + ':Manage'}
            label="编辑"
            loading={editor.value?.loadingId === row.id || pending.value === row.id}
            onClick={() => editor.value?.handleOpen(row)}
          />
        )}
        {canEditContent.value && (
          <ArtButtonTable
            type="delete"
            permission={section + ':Manage'}
            label="删除"
            loading={editor.value?.deletingId === row.id}
            onClick={() => editor.value?.handleOpen(row, true)}
          />
        )}
        {section !== 'users' && more.length > 0 && (
          <ArtButtonMore list={more} onClick={(item: ButtonMoreItem) => void run(row, item.key)} />
        )}
        {manageUsers.value && row.own && (
          <ArtButtonTable
            type="view"
            icon="ri:shield-check-line"
            label="我的账号与安全"
            permission="users:View"
            onClick={openSecurity}
          />
        )}
        {manage && (
          <ArtButtonTable
            type="edit"
            label="编辑"
            permission="users:Manage"
            loading={account.value?.loadingId === row.id}
            onClick={() => account.value?.handleOpen(row, 'edit_profile')}
          />
        )}
        {manage && (
          <ArtButtonMore
            list={() => moreActions(row)}
            onClick={(item: ButtonMoreItem) => {
              const key = item.key
              if (key === 'permissions') void drawer.value?.handleOpen(row.id, true)
              if (key === 'report') void run(row, key)
              if (key === 'comment_access') void comments.value?.handleOpen(row.id)
              if (key === 'delete_account' || key === 'disable_account' || key === 'enable_account')
                void account.value?.handleOpen(row, key)
            }}
          />
        )}
      </BusinessTableRowActions>
    )
  }
  function userColumns(): ColumnOption<Row>[] {
    return [
      { type: 'index', width: 60, label: '序号' },
      {
        prop: 'title',
        label: '钓友',
        minWidth: 242,
        link: { onClick: (row) => drawer.value?.handleOpen(row.id) },
        formatter: (row) => (
          <div class="flex min-w-0 items-center gap-2.5">
            <ElAvatar
              size={38}
              src={row.own ? avatarUrl.value : portraits.value.get(row.avatarPath)}
              alt={row.title + '的头像'}
              class="shrink-0 bg-[var(--el-color-primary-light-9)]! font-bold text-theme!"
            >
              {Array.from(row.title)[0]}
            </ElAvatar>
            <BusinessTableIdentityCell primary={row.title} secondary={'@' + row.handle} />
            {row.own && (
              <ElTag size="small" type="primary">
                当前账号
              </ElTag>
            )}
          </div>
        )
      },
      { prop: 'city', label: '城市', minWidth: 122, formatter: (row) => row.city || '—' },
      {
        prop: 'method',
        label: '常用钓法',
        minWidth: 138,
        formatter: (row) => namesFor('fishingMethod', row.method) || '—'
      },
      {
        prop: 'role',
        label: '账号角色',
        minWidth: 116,
        formatter: (row) => <ElTag type={tone(row.role)}>{label(row.role)}</ElTag>
      },
      {
        prop: 'state',
        label: '账号状态',
        minWidth: 110,
        formatter: (row) =>
          row.state === 'suspended' ? (
            <ElTag type="danger">已停用</ElTag>
          ) : (
            <ElTag type="success">正常</ElTag>
          )
      },
      {
        prop: 'commentLimited',
        label: '评论权限',
        minWidth: 115,
        formatter: (row) =>
          row.commentLimited ? <ElTag type="warning">个人限制</ElTag> : '跟随社区'
      },
      {
        prop: 'muted',
        label: '发言权限',
        minWidth: 110,
        formatter: (row) =>
          row.muted ? (
            <ElTag type="warning">限制发言</ElTag>
          ) : row.state === 'suspended' ? (
            '—'
          ) : (
            '允许发言'
          )
      }
    ]
  }
  const resolveLabel = (code: string, source: typeof states) =>
    source.find((o) => o.value === code)?.label || label(code)
  const decisionLabels = useDictionaryOptions('fishingDecision')
  function columns(): ColumnOption<Row>[] {
    const combine = compact.value && (waterList || section === 'posts')
    const items: ColumnOption<Row>[] =
      section === 'users'
        ? userColumns()
        : [
            {
              prop: 'title',
              label: page.heading,
              minWidth: waterList || section === 'posts' ? 190 : 240,
              formatter: (row) => (
                <BusinessTableIdentityCell
                  primary={row.title || '未填写标题'}
                  secondary={
                    waterList
                      ? waterSummary(row)
                      : row.summary && row.summary !== row.title
                        ? row.summary
                        : resolveLabel(row.kind, kinds)
                  }
                />
              )
            }
          ]
    items.push(...extraColumns(section, !!origin.value, combine))
    if (page.kinds && !(combine && section === 'posts'))
      items.push({
        prop: 'kind',
        label: '类型',
        width: 114,
        formatter: (row) => resolveLabel(row.kind, kinds)
      })
    if (!['reports', 'users', 'leads', 'official'].includes(section))
      items.push({
        prop: 'author',
        label: section === 'history' ? '处理人' : '发布者',
        minWidth: 140,
        formatter: (row) => (
          <BusinessTableIdentityCell primary={row.author || '已注销'} secondary={row.handle} />
        )
      })
    if (section !== 'users')
      items.push({
        prop: 'state',
        label:
          section === 'history'
            ? '处理结果'
            : combine
              ? section === 'leads'
                ? '状态与核验'
                : '状态与提交'
              : '状态',
        minWidth: section === 'history' ? 165 : combine ? 116 : 98,
        formatter: (row) => (
          <div>
            <ElTag type={tone(row.state)}>
              {resolveLabel(row.state, section === 'history' ? decisionLabels : states)}
            </ElTag>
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
        label:
          section === 'users'
            ? '注册时间'
            : section === 'leads'
              ? '核验时间'
              : section === 'history'
                ? '操作时间'
                : '提交时间',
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
    items.push({
      prop: 'operation',
      label: '操作',
      fixed: 'right',
      width:
        section === 'users' ? 148 : canEditContent.value ? 188 : section === 'history' ? 82 : 112,
      formatter: rowActions
    })
    return items
  }
</script>
