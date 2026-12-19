<template>
  <div v-if="staff?.owner" class="fishing-menu-page business-workspace-page art-full-height">
    <BusinessWorkspaceHeader
      :title="heading"
      description="维护钓友集导航层级与页面入口。隐藏只收起侧栏入口，停用会阻止已有链接访问。"
      icon="ri:route-line"
      eyebrow="NAVIGATION GOVERNANCE"
      :tags="[
        {
          label: canSort ? '专业树形排序' : canWrite ? '排序可编辑' : '排序只读',
          type: canWrite ? 'success' : 'info',
          effect: 'light'
        },
        { label: '树形导航结构', type: 'primary', effect: 'plain' }
      ]"
      :metrics="metrics"
    >
      <template #actions><BusinessTableWorkspaceActions :table="tableQuery" /></template>
    </BusinessWorkspaceHeader>
    <ArtTableQuery
      ref="tableQuery"
      v-model="filters"
      v-model:show-search-bar="showSearch"
      focusable
      :search-items="searchItems"
      :api-fn="fetchMenus"
      :api-params="{ current: 1, size: 9999 }"
      :enable-cache="false"
      :columns-factory="() => columns"
      :header-actions="headerActions"
      header-actions-placement="workspace"
      :table-props="tableProps"
      :table-header-props="{ showZebra: false }"
    />
    <FishingMenuLifecycleDialog v-if="canLifecycle" ref="lifecycleDialog" @saved="afterSave" />
    <FishingMenuSortDialog v-if="canSort" ref="sortDialog" @saved="afterSave('菜单顺序已保存')" />
    <ArtDrawer ref="detailDrawer" size="md" :show-footer="false">
      <ArtDescriptions v-if="detail" :data="detail" :items="detailFields" :columns="2" />
    </ArtDrawer>
    <ArtDialog ref="dialog" :confirm-disabled="!valid">
      <ArtForm v-model="form" label-position="top" root-class="p-0!" :span="24" :items="fields" />
      <ElAlert v-if="saveError" :title="saveError" type="error" :closable="false" show-icon />
    </ArtDialog>
  </div>
  <ArtAsyncState v-else error="当前账号无法查看菜单配置。" error-title="无法访问菜单管理" />
</template>

<script setup lang="tsx">
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { useAuth } from '@/hooks/core/useAuth'
  import { useArtFeedback } from '@/hooks/core/useArtFeedback'
  import { ElMessage, ElTag } from 'element-plus'
  import BusinessTableIdentityCell from '@/components/business/business-table-identity-cell/index.vue'
  import { formatWithDayjs } from '@/utils/time'
  import {
    getMenuTypeIcon,
    getMenuTypeTag,
    getMenuTypeText
  } from '@/views/system/menu/modules/menu-presentation'
  import type { AppRouteRecord } from '@/types/router'
  import FishingMenuSortDialog from './modules/menu-sort-dialog.vue'
  import FishingMenuLifecycleDialog from './modules/menu-lifecycle-dialog.vue'
  import ArtButtonMore, {
    type ButtonMoreItem
  } from '@/components/core/forms/art-button-more/index.vue'
  import BusinessTableWorkspaceActions from '@/components/business/business-table-workspace-actions/index.vue'
  import type { BusinessWorkspaceMetric } from '@/components/business/business-workspace-header/index.vue'
  import type { ArtDrawerExpose } from '@/components/core/drawers/art-drawer/types'
  import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
  import type {
    ArtTableQueryExpose,
    ArtTableQueryHeaderAction,
    ArtTableQueryTableProps
  } from '@/components/core/tables/art-table-query/index.vue'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import type { ColumnOption } from '@/types'
  import { buildApplicationMenuTree } from '@/router/core/application-menu'
  import { useFishingNavigation } from '@fishing/router/core/navigation'
  import { feedback } from '@fishing/api/client'
  import { deleteConsoleMenu, readConsoleMenus, saveConsoleMenu } from '@fishing/api/navigation'
  import type { ConsoleMenu } from '@fishing/domain/navigation'
  const { staff } = storeToRefs(useFishingUserStore())

  defineOptions({ name: 'FishingMenus' })

  const route = useRoute()
  const { refresh: refreshNavigation } = useFishingNavigation()
  const heading = computed(() => String(route.meta.title || '菜单管理'))
  const dialog = ref<ArtDialogExpose>()
  const { hasAuth } = useAuth()
  const { promptReason } = useArtFeedback()
  const canWrite = computed(() => staff.value?.canManageConfiguration === true)
  const canSort = computed(
    () => canWrite.value && staff.value?.menuOrdering === true && hasAuth('menus:Sort')
  )
  const canLifecycle = computed(() => canWrite.value && staff.value?.menuLifecycle === true)
  const lifecycleDialog = ref<InstanceType<typeof FishingMenuLifecycleDialog>>()
  const sortDialog = ref<InstanceType<typeof FishingMenuSortDialog>>()
  const tableQuery = ref<ArtTableQueryExpose>()
  const detailDrawer = ref<ArtDrawerExpose>()
  const detail = shallowRef<Record<string, string>>()
  const rows = shallowRef<ConsoleMenu[]>([])
  const expanded = ref(false)
  const showSearch = ref(false)
  const currentRootCount = ref(0)
  const filters = ref({ name: '', path: '' })
  const searchItems: SearchFormItem[] = [
    { key: 'name', label: '菜单名称', type: 'input', placeholder: '输入菜单名称' },
    { key: 'path', label: '访问地址', type: 'input', placeholder: '输入地址或菜单标识' }
  ]
  const saveError = ref('')
  const changing = ref(false)
  const editing = shallowRef<ConsoleMenu>()
  const form = ref({ title: '', icon: '', sort: 0, enabled: true, hidden: false, reason: '' })
  const roleLabel = { staff: '全体管理人员', owner: '站点管理员', moderator: '审核员' }
  const menuState = (row: ConsoleMenu) => (!row.enabled ? '停用' : row.hidden ? '隐藏' : '启用')
  const presentation = (row: ConsoleMenu): AppRouteRecord => ({
    ...row,
    type: row.component === '/index/index' ? 'folder' : 'menu',
    meta: { title: row.title, icon: row.icon }
  })
  const metrics = computed<BusinessWorkspaceMetric[]>(() => {
    const total = rows.value.length
    const enabled = rows.value.filter((row) => row.enabled).length
    return [
      {
        label: '已加载节点',
        value: total,
        description: currentRootCount.value + ' 个当前入口',
        icon: 'ri:node-tree',
        tone: 'primary'
      },
      {
        label: '导航菜单',
        value: total,
        description: '目录与页面入口',
        icon: 'ri:menu-2-line',
        tone: 'info'
      },
      {
        label: '按钮权限',
        value: 0,
        description: '未启用可分配按钮节点',
        icon: 'ri:shield-keyhole-line',
        tone: 'warning'
      },
      {
        label: '启用节点',
        value: enabled,
        description: '占全部节点 ' + (total ? Math.round((enabled * 100) / total) : 0) + '%',
        icon: 'ri:checkbox-circle-line',
        tone: 'success'
      }
    ]
  })
  const tableProps = computed<ArtTableQueryTableProps>(() => ({
    rowKey: 'id',
    rowClassName: () => 'fishing-menu-row',
    stripe: false,
    expandRowKeys: expanded.value
      ? rows.value.filter((row) => row.component === '/index/index').map((row) => row.id)
      : [],
    emptyText: '暂无符合条件的菜单',
    emptyDescription: '可以调整查询条件后重试。',
    paginationOptions: { hideOnSinglePage: true }
  }))
  const headerActions = computed<ArtTableQueryHeaderAction[]>(() => [
    ...(canLifecycle.value
      ? [
          {
            type: 'add' as const,
            label: '添加菜单',
            permission: 'menus:Add',
            rowAction: false,
            disabled: !rows.value.length,
            onClick: () => lifecycleDialog.value?.open(rows.value)
          }
        ]
      : []),
    ...(canSort.value
      ? [
          {
            key: 'tree-sort',
            label: '树形排序',
            icon: 'ri:drag-move-2-line',
            permission: 'menus:Sort',
            rowAction: false,
            buttonProps: { plain: true },
            onClick: () => sortDialog.value?.open(rows.value)
          }
        ]
      : [])
  ])
  const detailFields = [
    { key: 'name', label: '菜单名称' },
    { key: 'type', label: '类型' },
    { key: 'identifier', label: '路由标识' },
    { key: 'path', label: '访问地址' },
    { key: 'scope', label: '访问范围' },
    { key: 'status', label: '显示状态' },
    { key: 'sort', label: '排序' },
    { key: 'protected', label: '内置保护' }
  ].map((item) => ({ ...item, field: item.key }))
  function view(row: ConsoleMenu) {
    detail.value = {
      name: row.title,
      type: getMenuTypeText(presentation(row)),
      identifier: row.name,
      path: row.path,
      scope: roleLabel[row.scope],
      status: menuState(row),
      sort: String(row.sort),
      protected: row.protected ? '是' : '否'
    }
    void detailDrawer.value?.handleOpen(undefined, { title: '菜单详情 · ' + row.title })
  }
  function actionItems(row: ConsoleMenu): ButtonMoreItem[] {
    if (!canWrite.value) return []
    const edit: ButtonMoreItem = {
      key: 'edit',
      label: '编辑' + getMenuTypeText(presentation(row)),
      auth: 'menus:Edit',
      icon: 'ri:pencil-line'
    }
    const governance: ButtonMoreItem[] = [edit]
    if (canLifecycle.value && row.movable)
      governance.push({
        key: 'move',
        label: '移动菜单',
        auth: 'menus:Move',
        icon: 'ri:arrow-right-s-line'
      })
    if (canLifecycle.value && row.custom)
      governance.push({
        key: 'delete',
        label: '删除目录',
        auth: 'menus:Delete',
        icon: 'ri:delete-bin-5-line'
      })
    if (row.protected) return governance
    return [
      ...governance,
      ...(row.enabled
        ? [
            {
              key: 'visibility',
              label: row.hidden ? '在侧栏显示' : '从侧栏隐藏',
              auth: 'menus:Visibility',
              icon: row.hidden ? 'ri:eye-line' : 'ri:eye-off-line'
            }
          ]
        : []),
      {
        key: 'status',
        label: row.enabled ? '停用菜单' : '启用菜单',
        auth: 'menus:Status',
        icon: row.enabled ? 'ri:stop-circle-line' : 'ri:play-circle-line'
      }
    ]
  }

  const columns: ColumnOption<ConsoleMenu>[] = [
    {
      prop: 'title',
      label: '菜单信息',
      minWidth: 230,
      formatter: (row) => {
        const item = presentation(row)
        return (
          <BusinessTableIdentityCell
            primary={row.title}
            secondary={row.name}
            icon={getMenuTypeIcon(item)}
            iconTone={item.type === 'folder' ? 'warning' : 'primary'}
          />
        )
      }
    },
    {
      prop: 'type',
      label: '菜单类型',
      width: 96,
      formatter: (row) => {
        const item = presentation(row)
        return (
          <ElTag type={getMenuTypeTag(item)} effect="light">
            {getMenuTypeText(item)}
          </ElTag>
        )
      }
    },
    {
      prop: 'path',
      label: '访问配置',
      minWidth: 220,
      formatter: (row) => (
        <div class="grid min-w-0 leading-[19px]">
          <span class="truncate" title={row.path} translate="no">
            {row.path}
          </span>
          <small class="truncate text-xs text-g-600" title={row.component} translate="no">
            {row.component}
          </small>
        </div>
      )
    },
    { prop: 'sort', label: '排序', width: 72, align: 'center' },
    {
      prop: 'updatedAt',
      label: '最后编辑',
      width: 164,
      formatter: (row) => (
        <span class="tabular-nums text-g-600">
          {row.updatedAt ? formatWithDayjs(row.updatedAt) : '--'}
        </span>
      )
    },
    {
      prop: 'status',
      label: '状态',
      width: 88,
      formatter: (row) => (
        <ElTag type={!row.enabled ? 'info' : row.hidden ? 'warning' : 'success'} effect="light">
          {menuState(row)}
        </ElTag>
      )
    },
    {
      prop: 'operation',
      label: '操作',
      width: 112,
      align: 'right',
      fixed: 'right',
      formatter: (row) => (
        <BusinessTableRowActions>
          <ArtButtonTable type="view" label={'查看' + row.title} onClick={() => view(row)} />
          <ArtButtonMore
            trigger="click"
            list={actionItems(row)}
            onClick={(item) => handleRowAction(row, item.key)}
          />
        </BusinessTableRowActions>
      )
    }
  ]

  const fields = computed<FormItem[]>(() => [
    {
      key: 'title',
      label: '菜单名称',
      type: 'input',
      formItemProps: { required: true },
      props: { maxlength: 30, placeholder: '填写侧栏显示名称' }
    },
    {
      key: 'icon',
      label: '菜单图标',
      type: 'iconPicker',
      formItemProps: { required: true },
      props: { title: '选择菜单图标', clearable: false }
    },
    { key: 'sort', label: '显示顺序', type: 'number', props: { min: 0, max: 9999, precision: 0 } },
    {
      key: 'enabled',
      label: '允许打开',
      type: 'switch',
      span: 12,
      props: { disabled: editing.value?.protected || !hasAuth('menus:Status') }
    },
    {
      key: 'hidden',
      label: '在侧栏隐藏',
      type: 'switch',
      span: 12,
      props: {
        disabled: editing.value?.protected || !form.value.enabled || !hasAuth('menus:Visibility')
      }
    },
    {
      key: 'reason',
      label: '变更说明',
      type: 'textarea',
      formItemProps: { required: true },
      props: { maxlength: 500, rows: 2, placeholder: '填写变更原因，便于追溯' }
    }
  ])
  const valid = computed(() => {
    const row = editing.value
    const { title, icon, sort, enabled, hidden, reason } = form.value
    return Boolean(
      canWrite.value &&
      hasAuth('menus:Edit') &&
      row &&
      title.trim() &&
      reason.trim() &&
      /^ri:[a-z0-9-]{1,64}$/.test(icon.trim()) &&
      Number.isInteger(sort) &&
      sort >= 0 &&
      sort <= 9999 &&
      (title.trim() !== row.title ||
        icon.trim() !== row.icon ||
        sort !== row.sort ||
        enabled !== row.enabled ||
        hidden !== row.hidden)
    )
  })
  let requestId = ''
  watch(
    form,
    () => {
      requestId = ''
      saveError.value = ''
    },
    { deep: true }
  )

  function open(row: ConsoleMenu) {
    if (!canWrite.value || !hasAuth('menus:Edit')) return
    editing.value = row
    const { title, icon, sort, enabled, hidden } = row
    form.value = { title, icon, sort, enabled, hidden, reason: '' }
    requestId = ''
    saveError.value = ''
    void dialog.value?.handleOpen(undefined, {
      title: '编辑菜单 · ' + row.title,
      subtitle: row.protected
        ? '该入口始终保留，可调整名称、图标和排序。'
        : '不修改页面地址与访问权限。',
      size: 'sm',
      confirmText: '保存',
      onConfirm: save
    })
  }

  async function fetchMenus(params: Record<string, unknown>, ctx?: { signal?: AbortSignal }) {
    const accountId = staff.value?.id
    if (!accountId || !staff.value?.owner) return { records: [], total: 0, current: 1, size: 9999 }
    const next = await readConsoleMenus(true, ctx?.signal)
    if (ctx?.signal?.aborted || accountId !== staff.value?.id || !staff.value?.owner)
      return { records: [], total: 0, current: 1, size: 9999 }
    rows.value = next
    const name = String(params.name ?? '')
      .trim()
      .toLocaleLowerCase()
    const path = String(params.path ?? '')
      .trim()
      .toLocaleLowerCase()
    const matches = next.filter(
      (row) =>
        row.title.toLocaleLowerCase().includes(name) &&
        (!path || [row.path, row.name].some((value) => value.toLocaleLowerCase().includes(path)))
    )
    // Keep a matching child's parent so the row remains in its real directory.
    const ids = new Set(
      matches.flatMap((row) => (row.parentId ? [row.id, row.parentId] : [row.id]))
    )
    expanded.value = Boolean(name || path)
    const records = buildApplicationMenuTree(
      next
        .filter((row) => ids.has(row.id))
        .map((row) => ({ ...row, type: 'menu', meta: { title: row.title } }))
    )
    currentRootCount.value = records.length
    return { records, total: records.length, current: 1, size: 9999 }
  }

  async function afterSave(message: string) {
    let synchronized = true
    try {
      await refreshNavigation()
    } catch {
      synchronized = false
    }
    try {
      await nextTick()
      await tableQuery.value?.refreshUpdate()
    } catch {
      synchronized = false
    }
    if (synchronized) ElMessage.success(message)
    else ElMessage.warning('菜单已保存，页面未完全刷新，请重新加载页面。')
  }

  function handleRowAction(row: ConsoleMenu, action: string | number) {
    if (action === 'edit') open(row)
    else if (action === 'move' && row.movable && canLifecycle.value && hasAuth('menus:Move'))
      lifecycleDialog.value?.open(rows.value, row)
    else if (action === 'delete') void removeDirectory(row)
    else void changeState(row, action)
  }

  async function removeDirectory(row: ConsoleMenu) {
    if (!canLifecycle.value || !hasAuth('menus:Delete') || !row.custom || changing.value) return
    const children = rows.value.filter((candidate) => candidate.parentId === row.id)
    if (children.length) {
      ElMessage.warning(
        '该目录下仍有' +
          children.length +
          '个页面，请先移出：' +
          children.map((child) => child.title).join('、')
      )
      return
    }
    changing.value = true
    try {
      const reason = await promptReason(
        '删除「' + row.title + '」后无法恢复。只移除这个空目录，不删除任何业务数据。',
        '删除目录',
        { confirmButtonText: '删除', confirmButtonType: 'danger', maxLength: 500 }
      ).catch(() => '')
      if (!reason || !canLifecycle.value || !hasAuth('menus:Delete')) return
      await deleteConsoleMenu({
        id: row.id,
        version: row.version,
        reason,
        request_id: crypto.randomUUID()
      })
      await afterSave('目录已删除')
    } catch (cause) {
      ElMessage.error(feedback(cause, '目录未能删除，请刷新后核对关联页面。'))
    } finally {
      changing.value = false
    }
  }

  async function changeState(row: ConsoleMenu, action: string | number) {
    if (
      !canWrite.value ||
      changing.value ||
      row.protected ||
      (action !== 'status' && action !== 'visibility')
    )
      return
    const status = action === 'status'
    const permission = status ? 'menus:Status' : 'menus:Visibility'
    if (!hasAuth(permission) || (!status && !row.enabled)) return
    const label = status
      ? row.enabled
        ? '停用菜单'
        : '启用菜单'
      : row.hidden
        ? '在侧栏显示'
        : '从侧栏隐藏'
    const impact = status
      ? row.enabled
        ? '现有链接也将无法打开。'
        : '将恢复已授权用户访问。'
      : row.hidden
        ? '将恢复侧栏入口。'
        : '仅隐藏侧栏入口，已有链接仍可打开。'
    changing.value = true
    try {
      const reason = await promptReason('「' + row.title + '」' + impact, label, {
        confirmButtonText: '确认',
        maxLength: 500
      }).catch(() => '')
      if (!reason || !canWrite.value || !hasAuth(permission)) return
      const { id, version, title, icon, sort, enabled, hidden } = row
      await saveConsoleMenu({
        id,
        version,
        title,
        icon,
        sort,
        enabled: status ? !enabled : enabled,
        hidden: status ? hidden : !hidden,
        reason,
        request_id: crypto.randomUUID()
      })
      await afterSave('菜单状态已更新')
    } catch (cause) {
      ElMessage.error(feedback(cause, '菜单状态未能更新，请刷新后重试。'))
    } finally {
      changing.value = false
    }
  }

  async function save() {
    const row = editing.value
    if (!valid.value || !row) return false
    try {
      requestId ||= crypto.randomUUID()
      const { title, icon, sort, enabled, hidden, reason } = form.value
      await saveConsoleMenu({
        id: row.id,
        version: row.version,
        title,
        icon,
        sort,
        enabled,
        hidden,
        reason,
        request_id: requestId
      })
    } catch (cause) {
      saveError.value = feedback(cause, '未能确认菜单保存，请刷新后重试。')
      return false
    }
    await afterSave('菜单已保存')
    return true
  }
</script>

<style scoped lang="scss">
  .fishing-menu-page {
    :deep(.fishing-menu-row > td:first-child .cell) {
      display: flex;
      align-items: center;
    }

    :deep(.fishing-menu-row .el-table__expand-icon) {
      display: inline-flex;
      flex: none;
      align-items: center;
      margin-right: 6px;
    }

    :deep(.fishing-menu-row .el-table__placeholder) {
      flex: none;
    }
  }
</style>
