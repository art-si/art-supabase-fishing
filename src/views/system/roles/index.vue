<template>
  <RoleWorkspace
    ref="workspace"
    title="角色管理"
    description="查看内置角色，并为审核员分配允许访问的钓友集菜单。"
    :metrics="metrics"
    v-model="filters"
    v-model:show-search-bar="showSearchBar"
    :search-items="searchItems"
    :api-fn="listRoles"
    :api-params="{ current: 1, size: 20 }"
    :enable-cache="false"
    :columns-factory="() => columns"
    :header-actions="headerActions"
    :table-props="tableProps"
  >
    <CustomReviewerDialog
      v-if="snapshot?.supportsCustomReviewerRoles"
      ref="customDialog"
      :snapshot="snapshot"
      :writable="canAssign"
      @saved="customSaved"
    />
    <ArtDrawer ref="drawer" size="md" :show-footer="false">
      <ArtDescriptions v-if="detail" :data="detail" :items="detailFields" :columns="1" />
    </ArtDrawer>

    <RolePermissionDialog
      ref="permissions"
      :source="permissionSource"
      @success="authorizationSaved"
    />
  </RoleWorkspace>
</template>
<script setup lang="ts">
  import { ElMessage } from 'element-plus'
  import {
    RoleWorkspace,
    RolePermissionDialog,
    roleColumns,
    type RolePermissionSource
  } from '@/management'
  import type { BusinessWorkspaceMetric } from '@/components/business/business-workspace-header/index.vue'
  import type { ArtDrawerExpose } from '@/components/core/drawers/art-drawer/types'
  import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
  import type {
    ArtTableQueryHeaderAction,
    ArtTableQueryTableProps
  } from '@/components/core/tables/art-table-query/index.vue'
  import { useAuth } from '@/hooks/core/useAuth'
  import { FishingError, feedback } from '@fishing/api/client'
  import {
    assignReviewerMenu,
    isReviewerChoice,
    readConsoleRoles,
    readCustomReviewerRoles,
    type CustomReviewerRole
  } from '@fishing/api/roles'
  import CustomReviewerDialog from './modules/custom-reviewer-dialog.vue'
  defineOptions({ name: 'FishingRoles' })
  const { hasAuth } = useAuth()
  const workspace = ref<InstanceType<typeof RoleWorkspace>>()
  const table = computed(() => workspace.value?.table)
  const permissions = ref<InstanceType<typeof RolePermissionDialog>>()
  const drawer = ref<ArtDrawerExpose>()
  const customDialog = ref<InstanceType<typeof CustomReviewerDialog>>()
  const showSearchBar = ref(false)

  const snapshot = shallowRef<Awaited<ReturnType<typeof readConsoleRoles>>>()

  const detail = shallowRef<Record<string, string>>()

  const filters = ref({ keyword: '' })
  const searchItems: SearchFormItem[] = [
    {
      key: 'keyword',
      label: '角色',
      type: 'input',
      props: { placeholder: '搜索角色名称或编码', clearable: true }
    }
  ]
  const tableProps: ArtTableQueryTableProps = {
    rowKey: 'id',
    emptyText: '没有匹配的角色',
    emptyDescription: '请调整查询条件或重置筛选。',
    paginationOptions: { hideOnSinglePage: true }
  }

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
      roleCode: 'PLATFORM_ADMIN',
      roleName: '平台管理员',
      grant: '固定授权',
      summary: '内置管理员由后端固定绑定，不可在此修改。'
    },
    {
      id: 'reviewer',
      roleCode: 'REVIEWER',
      roleName: '审核员',
      grant: '可分配菜单',
      summary: '仅管理原权限允许的社区审核工作台。'
    }
  ] as const
  interface RoleRow {
    id: string
    roleCode: string
    roleName: string
    grant: string
    summary: string
    customRole?: CustomReviewerRole
  }
  const headerActions = computed<ArtTableQueryHeaderAction[]>(() =>
    canAssign.value && snapshot.value?.supportsCustomReviewerRoles
      ? [
          {
            type: 'add',
            permission: 'roles:Assign',
            rowAction: false,
            label: '新增角色',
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

  const permissionSource: RolePermissionSource = {
    title: '分配菜单',
    description: '仅在原有审核权限内生效。工作台和账号与安全始终保留。',
    requiresReason: true,
    writable: () => canAssign.value,
    explain: (cause) => feedback(cause, '保存失败，请核对权限后重试。'),
    isConflict: (cause) => cause instanceof FishingError && cause.code === 'ROLE_CONFLICT',
    async load() {
      const baseline = await readConsoleRoles()
      if (!baseline.canAssign) throw new FishingError('FORBIDDEN', '无权分配菜单')
      return {
        menus: baseline.menuCatalog.map((menu) => ({
          id: menu.id,
          name: menu.id,
          parentId: menu.parentId,
          path: menu.path,
          type: menu.id === 'system' ? 'folder' : 'menu',
          meta: { title: menu.title, isEnable: menu.enabled }
        })),
        selected: baseline.reviewerMenuIds,
        selectable: isReviewerChoice,
        required: (id) => !!baseline.menuCatalog.find((menu) => menu.id === id)?.mandatory,
        async save(ids, reason, requestId) {
          if (!canAssign.value || !ids.every(isReviewerChoice)) return false
          await assignReviewerMenu({ snapshot: baseline, menuIds: ids, reason, requestId })
          return true
        }
      }
    }
  }
  function authorizationSaved() {
    void table.value?.refreshData()
    ElMessage.success('审核员菜单权限已保存')
  }
  const columns = roleColumns<RoleRow>({
    builtin: (row) => !row.customRole,
    permission: 'roles:Assign',
    assignLabel: '分配菜单',
    assignable: (row) => row.id === 'reviewer' && canAssign.value,
    assign: (row) => {
      if (row.id === 'reviewer' && canAssign.value) void permissions.value?.handleOpen(row)
    },
    link: {
      permission: 'roles:Assign',
      disabled: (row) => row.id !== 'reviewer' || !canAssign.value,
      onClick: (row) => void permissions.value?.handleOpen(row)
    },
    view: openDetail,
    actions: (row) =>
      row.customRole && canAssign.value
        ? [
            { key: 'members', label: '分配用户', icon: 'ri:user-add-line', auth: 'roles:Assign' },
            { key: 'edit', label: '编辑角色', icon: 'ri:edit-2-line', auth: 'roles:Assign' },
            {
              key: 'delete',
              label: '删除角色',
              icon: 'ri:delete-bin-4-line',
              auth: 'roles:Assign',
              color: 'var(--el-color-danger)',
              disabled: !!row.customRole.members.length
            }
          ]
        : [],
    run: ({ key }, row) => {
      if (
        row.customRole &&
        canAssign.value &&
        (key === 'edit' || key === 'members' || key === 'delete')
      )
        void customDialog.value?.open(key, row.customRole)
    },
    fields: [
      { prop: 'grant', label: '授权方式', minWidth: 140 },
      { prop: 'summary', label: '说明', minWidth: 240 }
    ]
  })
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
    }
    const filter = typeof params.keyword === 'string' ? params.keyword.trim().toLowerCase() : ''
    const records: RoleRow[] = [
      ...roles,
      ...(customData?.roles ?? []).map((role): RoleRow => ({
        id: role.id,
        roleCode: role.id.slice(0, 8),
        roleName: role.name,
        grant: '自定义审核角色',
        summary: '已分配 ' + role.members.length + ' 位审核员',
        customRole: role
      }))
    ].filter((row) => (row.roleName + row.roleCode).toLowerCase().includes(filter))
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
    detail.value = {
      name: row.roleName,
      code: row.roleCode,
      grant: row.grant,
      summary: row.summary
    }
    await drawer.value?.handleOpen(undefined, { title: '角色详情 · ' + row.roleName })
  }
</script>
