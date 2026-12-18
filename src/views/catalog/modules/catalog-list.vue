<template>
  <div class="business-workspace-page art-full-height">
    <BusinessWorkspaceHeader
      :title="page.title"
      :description="page.description"
      :eyebrow="groupTitle[page.group]"
      :icon="page.icon"
      density="compact"
    >
      <template #actions>
        <BusinessTableWorkspaceActions :table="tableRef" />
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
        :search-bar-props="{ showExpand: false, span: 7 }"
        :table-props="{
          rowKey: 'id',
          stripe: false,
          emptyText: '暂无匹配的记录',
          emptyDescription: search.length ? '可调整筛选条件或重置查询。' : '请刷新后重试。'
        }"
      />
    </div>
    <ContentDialog
      v-if="canEditContent"
      ref="editor"
      :section="section"
      @saved="tableRef?.refreshData()"
    />
    <template v-if="manageUsers">
      <AccountDialog ref="account" @saved="tableRef?.refreshData()" />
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
    <ReviewDrawer ref="drawer" :section="section" @saved="tableRef?.refreshData()" />
  </div>
</template>
<script setup lang="tsx">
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
  import { avatarUrl, staff } from '@fishing/api/account'
  import { displayTime, label, sections, tone } from '@fishing/domain/catalog'
  import ReviewDrawer from './review-drawer.vue'
  const { section } = defineProps<{ section: string }>()
  const groupTitle: Record<string, string> = {
    community: 'COMMUNITY MODERATION',
    waters: 'FISHING WATERS',
    system: 'ADMINISTRATION'
  }
  const page = sections[section],
    route = useRoute()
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
  const filters = ref({
    keyword: typeof route.query.author === 'string' ? route.query.author : '',
    state: page.states.includes(String(route.query.state)) ? String(route.query.state) : '',
    kind: ''
  })
  const states = useDictionaryOptions('fishingState'),
    kinds = useDictionaryOptions('fishingKind')
  const options = (values: string[], source: typeof states) =>
    source.length
      ? source.filter((o) => values.includes(o.value))
      : values.map((value) => ({ label: label(value), value }))
  const search = computed(() => {
    const fields: SearchFormItem[] = [
      {
        key: 'keyword',
        label: '关键词',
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
    return fields
  })
  const portraits = shallowRef(new Map<string, string>())
  let pageVersion = 0
  async function load(params: Record<string, unknown>) {
    const version = ++pageVersion
    const result = await getPage(section, params)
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
    const pending = row.state === 'pending'
    return (
      <BusinessTableRowActions>
        <ArtButtonTable
          type="view"
          permission={section + ':View'}
          label={pending ? '审核' : '查看'}
          icon={pending ? 'ri:checkbox-circle-line' : 'ri:eye-line'}
          onClick={() => drawer.value?.handleOpen(row.id)}
        />
        {canEditContent.value && (
          <ArtButtonTable
            type="edit"
            permission={section + ':Manage'}
            label="编辑"
            loading={editor.value?.loadingId === row.id}
            onClick={() => editor.value?.handleOpen(row)}
          />
        )}
        {canEditContent.value && (
          <ArtButtonTable
            type="delete"
            permission={section + ':Manage'}
            label="删除"
            onClick={() => editor.value?.handleOpen(row, true)}
          />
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
        {manage && row.state !== 'suspended' && (
          <ArtButtonTable
            type="view"
            icon="ri:user-add-line"
            label="权限与发言限制"
            permission="users:Manage"
            onClick={() => drawer.value?.handleOpen(row.id, true)}
          />
        )}
        {manage && (
          <ArtButtonMore
            list={() => moreActions(row)}
            onClick={(item: ButtonMoreItem) => {
              const key = item.key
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
      { prop: 'method', label: '常用钓法', minWidth: 138, formatter: (row) => row.method || '—' },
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
    const items: ColumnOption<Row>[] =
      section === 'users'
        ? userColumns()
        : [
            {
              prop: 'title',
              label: page.heading,
              minWidth: 240,
              formatter: (row) => (
                <BusinessTableIdentityCell
                  primary={row.title || '未填写标题'}
                  secondary={
                    row.summary && row.summary !== row.title ? row.summary : label(row.kind)
                  }
                />
              )
            }
          ]
    if (page.kinds)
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
        minWidth: 160,
        formatter: (row) => (
          <BusinessTableIdentityCell primary={row.author || '已注销'} secondary={row.handle} />
        )
      })
    if (section !== 'users')
      items.push({
        prop: 'state',
        label: section === 'history' ? '处理结果' : '状态',
        minWidth: section === 'history' ? 165 : 120,
        formatter: (row) => (
          <ElTag type={tone(row.state)}>
            {resolveLabel(row.state, section === 'history' ? decisionLabels : states)}
          </ElTag>
        )
      })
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
      width: 180,
      formatter: (row) => displayTime(row.created_at)
    })
    items.push({
      prop: 'operation',
      label: '操作',
      fixed: 'right',
      width: section === 'users' ? 188 : canEditContent.value ? 148 : 82,
      formatter: rowActions
    })
    return items
  }
</script>
