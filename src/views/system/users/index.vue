<template>
  <CatalogList
    ref="list"
    :key="route.fullPath"
    section="users"
    :columns="userColumns"
    :row-actions="rowActions"
    :header-actions="headerActions"
    :action-width="148"
    keyword-placeholder="完整手机号、邮箱或昵称"
  >
    <template v-if="manageUsers">
      <AccountDialog ref="account" @removed="list?.refreshRemove()" @saved="list?.refresh()" />
      <CommentDialog ref="comments" @saved="list?.refresh()" />
      <ArtDialog ref="security" :show-confirm-button="false" cancel-text="关闭">
        <AccountSecurity embedded ref="securityForm" />
        <template #footer-left>
          <ElButton link :disabled="securityForm?.busy" @click="securityForm?.leave()">
            <ArtSvgIcon icon="ri:logout-box-r-line" />退出登录
          </ElButton>
        </template>
      </ArtDialog>
    </template>

    <PublishDialog v-if="manageUsers" ref="publisher" @saved="reload" />
  </CatalogList>
</template>

<script setup lang="tsx">
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import CatalogList from '@fishing/views/community/modules/catalog-list.vue'
  import PublishDialog from '@fishing/views/community/posts/modules/publish-dialog.vue'
  import { useContentActions } from '@fishing/views/community/modules/use-content-actions'
  import { useMediaQuery } from '@vueuse/core'
  import { namesFor } from '@fishing/api/public-facts'
  import { canResetPassword, type Row } from '@fishing/api/catalog'
  import { displayTime, label, tone } from '@fishing/domain/catalog'
  import { UserIdentityCell } from '@/management'
  import type { ArtTableQueryHeaderAction } from '@/components/core/tables/art-table-query/index.vue'
  import type { ColumnOption } from '@/types'
  import ArtButtonMore, {
    type ButtonMoreItem
  } from '@/components/core/forms/art-button-more/index.vue'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import AccountSecurity from '@fishing/views/system/security/index.vue'
  import AccountDialog from './modules/account-dialog.vue'
  import CommentDialog from './modules/comment-dialog.vue'
  import { ElTag } from 'element-plus'
  const route = useRoute()
  const { avatarUrl, staff } = storeToRefs(useFishingUserStore())
  const manageUsers = computed(() => staff.value?.owner)
  const list = ref<InstanceType<typeof CatalogList>>()
  const account = ref<InstanceType<typeof AccountDialog>>()
  const reload = () => void list.value?.refresh()
  const { publisher, actions, run } = useContentActions(
    'users',
    (row) => void list.value?.openDetail(row.id, true),
    reload
  )
  const comments = ref<InstanceType<typeof CommentDialog>>()
  const security = ref<ArtDialogExpose>()
  const securityForm = ref<InstanceType<typeof AccountSecurity>>()
  const headerActions = computed<ArtTableQueryHeaderAction[]>(() =>
    manageUsers.value
      ? [
          {
            key: 'security',
            permission: 'users:Manage',
            rowAction: false,
            label: '账号与安全',
            icon: 'ri:shield-check-line',
            onClick: openSecurity
          },
          {
            key: 'comment-settings',
            permission: 'users:Manage',
            rowAction: false,
            label: '评论设置',
            icon: 'ri:chat-check-line',
            buttonProps: { type: 'primary' },
            onClick: () => void comments.value?.handleOpen()
          }
        ]
      : []
  )
  function openSecurity() {
    return security.value?.handleOpen(undefined, {
      title: '账号与安全',
      subtitle: '仅管理当前登录账号，和钓友集移动端同步。',
      size: 'sm',
      onClose: () => !securityForm.value?.busy
    })
  }
  function openPanel() {
    if (!manageUsers.value) return
    if (route.query.panel === 'security') void openSecurity()
    if (route.query.panel === 'comments')
      void comments.value?.handleOpen(
        typeof route.query.user === 'string' ? route.query.user : undefined
      )
  }
  onMounted(openPanel)
  watch(() => route.fullPath, openPanel, { flush: 'post' })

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
      ...(canResetPassword(row.state, row.contact)
        ? [
            {
              key: 'reset_password',
              label: label('reset_password'),
              icon: 'ri:lock-password-line',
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
      staff.value?.owner &&
      !row.own &&
      row.id !== staff.value.id &&
      row.role !== 'owner' &&
      row.state !== 'owner'
    return (
      <>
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
              if (key === 'permissions') void list.value?.openDetail(row.id, true)
              if (key === 'report') void run(row, key)
              if (key === 'comment_access') void comments.value?.handleOpen(row.id)
              if (
                key === 'delete_account' ||
                key === 'disable_account' ||
                key === 'enable_account' ||
                key === 'reset_password'
              )
                void account.value?.handleOpen(row, key)
            }}
          />
        )}
      </>
    )
  }

  function contactCell(value?: string, verified?: string) {
    if (!value) return <span class="text-g-600">未绑定</span>
    return (
      <div class="leading-5">
        <div class="break-all font-medium tabular-nums text-g-900">{value}</div>
        <span
          class={verified ? 'text-xs text-g-600' : 'text-xs text-warning'}
          title={verified ? displayTime(verified) : undefined}
        >
          {verified ? '已验证' : '未验证'}
        </span>
      </div>
    )
  }
  const showFishingInfo = useMediaQuery('(min-width: 1580px)')
  function userColumns(): ColumnOption<Row>[] {
    const columns: ColumnOption<Row>[] = [
      {
        prop: 'title',
        label: '钓友',
        minWidth: 206,
        link: { onClick: (row) => list.value?.openDetail(row.id) },
        formatter: (row) => (
          <UserIdentityCell
            name={row.title}
            account={row.handle}
            avatar={row.avatarUrl || (row.own ? avatarUrl.value : '')}
            current={row.own}
          />
        )
      },
      {
        prop: 'phone',
        label: '手机号',
        minWidth: 136,
        formatter: (row) => contactCell(row.contact?.phone, row.contact?.phoneConfirmedAt)
      },
      {
        prop: 'email',
        label: '邮箱',
        minWidth: 202,
        formatter: (row) => contactCell(row.contact?.email, row.contact?.emailConfirmedAt)
      },
      {
        prop: 'role',
        label: '角色与状态',
        minWidth: 113,
        formatter: (row) => (
          <div class="flex flex-col items-start gap-1">
            <ElTag type={tone(row.role)} size="small">
              {row.contact?.roleName || label(row.role)}
            </ElTag>
            {row.state === 'suspended' ? (
              <ElTag type="danger" size="small">
                已停用
              </ElTag>
            ) : (
              <span class="text-xs text-g-700">正常</span>
            )}
          </div>
        )
      },
      {
        prop: 'commentLimited',
        label: '发言与评论',
        minWidth: 116,
        formatter: (row) => (
          <div class="flex flex-col items-start gap-1">
            {row.state === 'suspended' ? (
              '已停用'
            ) : row.muted ? (
              <ElTag type="warning" size="small">
                限制发言
              </ElTag>
            ) : (
              '允许发言'
            )}
            {row.commentLimited ? (
              <ElTag type="warning" size="small">
                个人限制
              </ElTag>
            ) : (
              <span class="text-xs text-g-700">跟随社区</span>
            )}
          </div>
        )
      },
      {
        prop: 'lastSignInAt',
        label: '登录与注册',
        minWidth: 142,
        formatter: (row) => {
          const signed = row.contact?.lastSignInAt
          const joined = displayTime(row.contact?.registeredAt || row.created_at)
          return (
            <div class="leading-5 tabular-nums">
              <div title={signed ? '最近登录 ' + displayTime(signed) : ''}>
                {signed ? displayTime(signed).split(' ')[0] : '暂无登录记录'}
              </div>
              <div class="text-xs text-g-700" title={'注册时间 ' + joined}>
                注册 {joined.split(' ')[0]}
              </div>
            </div>
          )
        }
      }
    ]
    if (showFishingInfo.value)
      columns.push({
        prop: 'city',
        label: '城市与钓法',
        minWidth: 142,
        formatter: (row) => (
          <div class="leading-5">
            <div>{row.city || '—'}</div>
            <div class="truncate text-xs text-g-700">
              {namesFor('fishingMethod', row.method) || '—'}
            </div>
          </div>
        )
      })
    return columns
  }
</script>
