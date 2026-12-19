<template>
  <div class="business-workspace-page art-full-height">
    <BusinessWorkspaceHeader
      title="角色管理"
      description="查看内置角色，并为审核员分配允许访问的钓友集菜单。"
      eyebrow="ACCESS GOVERNANCE"
      icon="ri:group-line"
      :metrics="metrics"
    >
      <template #actions><BusinessTableWorkspaceActions :table="table" /></template>
    </BusinessWorkspaceHeader>
    <ArtTableQuery
      ref="table"
      v-model="filters"
      :search-items="searchItems"
      :api-fn="listRoles"
      :api-params="{ current: 1, size: 20 }"
      :enable-cache="false"
      :columns-factory="() => columns"
      :header-actions="headerActions"
      header-actions-placement="workspace"
      :table-props="tableProps"
      focusable
    />
    <CustomReviewerDialog
      v-if="snapshot?.supportsCustomReviewerRoles"
      ref="customDialog"
      :snapshot="snapshot"
      :eligible-moderator-ids="custom?.eligibleModeratorIds ?? []"
      :writable="canAssign"
      @saved="customSaved"
    />
    <ArtDrawer ref="drawer" size="md" :show-footer="false">
      <ArtDescriptions v-if="detail" :data="detail" :items="detailFields" :columns="1" />
    </ArtDrawer>
    <ArtDialog ref="dialog" :confirm-disabled="!canSave" @close="closeAssignment">
      <div v-if="draft" class="flex flex-col gap-4">
        <ElAlert
          title="审核员 · REVIEWER"
          description="选中的菜单只在原有审核权限内生效，不会新增业务操作权限。工作台和账号与安全始终保留。"
          type="info"
          :closable="false"
          show-icon
        />
        <div class="flex flex-wrap items-center gap-3">
          <ElInput
            v-model="keyword"
            placeholder="搜索菜单名称或访问路径"
            aria-label="搜索菜单"
            clearable
            class="max-w-72"
          />
          <ElButton @click="toggleAll(true)" :disabled="!canAssign || saving">全选</ElButton>
          <ElButton @click="toggleAll(false)" :disabled="!canAssign || saving">清空</ElButton>
          <span role="status">已选 {{ selection.length }} / {{ reviewerChoices.length }} 项</span>
        </div>
        <ElTreeV2
          ref="tree"
          :data="treeNodes"
          :props="{ label: 'title', children: 'children', value: 'id' }"
          :height="224"
          :item-size="36"
          :default-expanded-keys="['system']"
          :filter-method="matchesMenu"
          aria-label="审核员菜单权限树"
        >
          <template #default="{ data }">
            <div class="flex min-w-0 items-center gap-2">
              <ElCheckbox
                v-if="data.id !== 'system'"
                :model-value="data.mandatory || selection.includes(data.id)"
                :disabled="data.mandatory || !canAssign || saving"
                :aria-label="data.title + '权限'"
                @click.stop
                @change="choose(data.id, $event === true)"
              />
              <span class="truncate" :title="data.title">{{ data.title }}</span>
              <ElTag v-if="data.mandatory" size="small" type="info">必需</ElTag>
              <ElTag v-else-if="!data.enabled" size="small" type="info">菜单已停用</ElTag>
              <span v-if="data.id !== 'system'" class="text-xs text-g-600">{{ data.path }}</span>
            </div>
          </template>
          <template #empty>
            <ArtEmptyState
              title="没有匹配的菜单"
              description="请清空搜索条件，已选菜单不会改变。"
              size="compact"
            />
          </template>
        </ElTreeV2>
        <ArtForm v-model="form" :span="24" label-position="top" :items="reasonFields" />
        <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />
        <ElButton v-if="needsReload" class="self-start" @click="reloadAssignment">
          重新读取当前权限
        </ElButton>
      </div>
    </ArtDialog>
  </div>
</template>

<script setup lang="tsx">
  import { ElButton, ElMessage, ElTag, type TreeV2Instance } from 'element-plus'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import BusinessTableIdentityCell from '@/components/business/business-table-identity-cell/index.vue'
  import BusinessTableWorkspaceActions from '@/components/business/business-table-workspace-actions/index.vue'
  import type { BusinessWorkspaceMetric } from '@/components/business/business-workspace-header/index.vue'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { ArtDrawerExpose } from '@/components/core/drawers/art-drawer/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
  import type {
    ArtTableQueryExpose,
    ArtTableQueryHeaderAction,
    ArtTableQueryTableProps
  } from '@/components/core/tables/art-table-query/index.vue'
  import type { ColumnOption } from '@/types'
  import { useAuth } from '@/hooks/core/useAuth'
  import { FishingError, feedback, isObject } from '@fishing/api/client'
  import {
    assignReviewerMenu,
    isReviewerChoice,
    readConsoleRoles,
    readCustomReviewerRoles,
    type CustomReviewerRole,
    reviewerChoices,
    type ReviewerChoice,
    type RoleMenu
  } from '@fishing/api/roles'

  import CustomReviewerDialog from './custom-reviewer-dialog.vue'

  defineOptions({ name: 'FishingRoles' })

  const { hasAuth } = useAuth()
  const table = ref<ArtTableQueryExpose>()
  const drawer = ref<ArtDrawerExpose>()
  const customDialog = ref<InstanceType<typeof CustomReviewerDialog>>()
  const custom = shallowRef<Awaited<ReturnType<typeof readCustomReviewerRoles>>>()
  const dialog = ref<ArtDialogExpose>()
  const tree = ref<TreeV2Instance>()
  const snapshot = shallowRef<Awaited<ReturnType<typeof readConsoleRoles>>>()
  const draft = shallowRef<Awaited<ReturnType<typeof readConsoleRoles>>>()
  const selection = ref<ReviewerChoice[]>([])
  const detail = shallowRef<Record<string, string>>()
  const keyword = ref('')
  const error = ref('')
  const needsReload = ref(false)
  const saving = ref(false)
  const form = ref({ reason: '' })
  let requestId = ''
  const filters = ref({ keyword: '' })
  const searchItems: SearchFormItem[] = [
    { key: 'keyword', label: '角色', type: 'input', props: { placeholder: '搜索角色名称或编码' } }
  ]
  const tableProps: ArtTableQueryTableProps = {
    rowKey: 'id',
    emptyText: '没有匹配的角色',
    emptyDescription: '请调整查询条件或重置筛选。',
    paginationOptions: { hideOnSinglePage: true }
  }
  const reasonFields: FormItem[] = [
    {
      key: 'reason',
      label: '变更原因',
      type: 'textarea',
      props: { maxlength: 500, rows: 2, showWordLimit: true }
    }
  ]
  const metrics = computed<BusinessWorkspaceMetric[]>(() => [
    {
      key: 'roles',
      label: '内置角色',
      value: 2,
      description: '平台管理员与审核员',
      icon: 'ri:group-line'
    },
    {
      key: 'reviewer',
      label: '审核员菜单',
      value: snapshot.value?.reviewerMenuIds.length ?? 0,
      description: '已授权的可选菜单',
      icon: 'ri:route-line'
    }
  ])
  const roles = [
    {
      id: 'admin',
      code: 'PLATFORM_ADMIN',
      name: '平台管理员',
      grant: '固定授权',
      summary: '内置管理员由后端固定绑定，不可在此修改。'
    },
    {
      id: 'reviewer',
      code: 'REVIEWER',
      name: '审核员',
      grant: '可分配菜单',
      summary: '仅管理原权限允许的社区审核工作台。'
    }
  ] as const
  interface RoleRow {
    id: string
    code: string
    name: string
    grant: string
    summary: string
    customRole?: CustomReviewerRole
  }
  const headerActions = computed<ArtTableQueryHeaderAction[]>(() =>
    canAssign.value && snapshot.value?.supportsCustomReviewerRoles
      ? [
          {
            key: 'create-role',
            label: '新增角色',
            icon: 'ri:add-line',
            onClick: () => void customDialog.value?.open('create')
          }
        ]
      : []
  )
  function customSaved() {
    void table.value?.refreshData()
    ElMessage.success('角色配置已保存')
  }
  const canAssign = computed(() => snapshot.value?.canAssign === true && hasAuth('roles:Assign'))
  const canSave = computed(() =>
    Boolean(
      canAssign.value &&
      draft.value &&
      !needsReload.value &&
      !saving.value &&
      form.value.reason.trim() &&
      [...selection.value].sort().join(',') !== [...draft.value.reviewerMenuIds].sort().join(',')
    )
  )
  const columns: ColumnOption<RoleRow>[] = [
    {
      prop: 'name',
      label: '角色信息',
      minWidth: 220,
      formatter: (row) => (
        <BusinessTableIdentityCell primary={row.name} secondary={row.code} icon="ri:group-line" />
      )
    },
    {
      prop: 'grant',
      label: '授权方式',
      minWidth: 140,
      formatter: (row) => <ElTag effect="light">{row.grant}</ElTag>
    },
    { prop: 'summary', label: '说明', minWidth: 240 },
    {
      prop: 'action',
      label: '操作',
      width: 245,
      fixed: 'right',
      formatter: (row) => (
        <BusinessTableRowActions>
          <ArtButtonTable
            type="view"
            label={'查看' + row.name}
            onClick={() => void openDetail(row)}
          />
          {row.id === 'reviewer' && canAssign.value && (
            <ElButton
              text
              class="role-inline-action"
              type="primary"
              onClick={() => void openAssignment()}
            >
              分配菜单
            </ElButton>
          )}
          {row.customRole && canAssign.value && (
            <>
              <ElButton
                text
                class="role-inline-action"
                type="primary"
                onClick={() => void customDialog.value?.open('edit', row.customRole)}
              >
                编辑
              </ElButton>
              <ElButton
                text
                class="role-inline-action"
                type="primary"
                onClick={() => void customDialog.value?.open('members', row.customRole)}
              >
                分配用户
              </ElButton>
              <ElButton
                text
                class="role-inline-action"
                type="danger"
                disabled={Boolean(row.customRole.members.length)}
                onClick={() => void customDialog.value?.open('delete', row.customRole)}
              >
                删除
              </ElButton>
            </>
          )}
        </BusinessTableRowActions>
      )
    }
  ]

  const detailFields = [
    { key: 'name', field: 'name', label: '角色名称' },
    { key: 'code', field: 'code', label: '角色编码' },
    { key: 'grant', field: 'grant', label: '授权方式' },
    { key: 'summary', field: 'summary', label: '说明' }
  ]

  async function listRoles(params: Record<string, unknown>, context?: { signal?: AbortSignal }) {
    const fresh = await readConsoleRoles(context?.signal)
    const customData = fresh.supportsCustomReviewerRoles
      ? await readCustomReviewerRoles(context?.signal)
      : undefined
    if (!context?.signal?.aborted) {
      snapshot.value = fresh
      custom.value = customData
    }
    const filter = typeof params.keyword === 'string' ? params.keyword.trim().toLowerCase() : ''
    const records: RoleRow[] = [
      ...roles,
      ...(customData?.roles ?? []).map((role): RoleRow => ({
        id: role.id,
        code: role.id.slice(0, 8),
        name: role.name,
        grant: '自定义审核角色',
        summary: '已分配 ' + role.members.length + ' 位审核员',
        customRole: role
      }))
    ].filter((row) => (row.name + row.code).toLowerCase().includes(filter))
    const current = Math.max(1, Number(params.current) || 1)
    const size = Math.max(1, Number(params.size) || 20)
    return {
      records: records.slice((current - 1) * size, current * size),
      total: records.length,
      current,
      size
    }
  }

  async function openDetail(row: RoleRow) {
    detail.value = { name: row.name, code: row.code, grant: row.grant, summary: row.summary }
    await drawer.value?.handleOpen(undefined, { title: '角色详情 · ' + row.name })
  }

  type TreeNode = RoleMenu & { children?: TreeNode[] }
  const treeNodes = computed<TreeNode[]>(() => {
    const catalog = draft.value?.menuCatalog ?? []
    return catalog
      .filter((row) => row.parentId === null)
      .map((row) => ({
        ...row,
        children: catalog.filter((item) => item.parentId === row.id)
      }))
  })
  function matchesMenu(value: string, data: unknown) {
    const query = value.trim().toLowerCase()
    if (!query) return true
    return (
      isObject(data) &&
      typeof data.title === 'string' &&
      typeof data.path === 'string' &&
      (data.title + ' ' + data.path).toLowerCase().includes(query)
    )
  }
  watch(keyword, (value) => tree.value?.filter(value))
  watch(
    () => form.value.reason,
    () => {
      requestId = ''
    }
  )

  function setDraft(data: NonNullable<typeof draft.value>) {
    draft.value = data
    selection.value = [...data.reviewerMenuIds]
    form.value = { reason: '' }
    requestId = ''
    error.value = ''
    needsReload.value = false
    keyword.value = ''
  }

  async function openAssignment() {
    if (!canAssign.value || !snapshot.value) return
    setDraft(snapshot.value)
    await dialog.value?.handleOpen(undefined, {
      title: '分配菜单',
      size: 'lg',
      confirmText: '保存授权',
      onConfirm: saveAssignment
    })
  }

  function closeAssignment() {
    draft.value = undefined
  }

  function toggleAll(checked: boolean) {
    if (!canAssign.value || saving.value) return
    selection.value = checked ? [...reviewerChoices] : []
    requestId = ''
  }

  function choose(id: unknown, checked: boolean) {
    if (!canAssign.value || saving.value || !isReviewerChoice(id)) return
    const next = new Set(selection.value)
    if (checked) next.add(id)
    else next.delete(id)
    selection.value = [...next]
    requestId = ''
  }

  async function reloadAssignment() {
    try {
      const fresh = await readConsoleRoles()
      if (!draft.value) return
      snapshot.value = fresh
      setDraft(fresh)
      if (!fresh.canAssign) error.value = '当前账号已没有分配菜单的权限。'
    } catch (cause) {
      error.value = feedback(cause, '读取权限失败，请稍后重试。')
    }
  }

  async function saveAssignment() {
    const current = draft.value
    if (!current || !canSave.value) return false
    saving.value = true
    error.value = ''
    requestId ||= crypto.randomUUID()
    try {
      await assignReviewerMenu({
        snapshot: current,
        menuIds: [...selection.value],
        reason: form.value.reason.trim(),
        requestId
      })
      void table.value?.refreshData()
      ElMessage.success('审核员菜单权限已保存')
      return true
    } catch (cause) {
      needsReload.value = cause instanceof FishingError && cause.code === 'ROLE_CONFLICT'
      error.value = feedback(cause, '保存失败，请核对权限后重试。')
      return false
    } finally {
      saving.value = false
    }
  }
</script>

<style scoped>
  :deep(.role-inline-action.el-button) {
    padding-inline: 8px;
    margin-inline-start: 0;
  }
</style>
