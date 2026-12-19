<template>
  <MenuWorkspace
    v-if="staff?.owner"
    ref="workspace"
    :actions="menuActions"
    :title="heading"
    description="维护钓友集导航层级与页面入口。隐藏只收起侧栏入口，停用会阻止已有链接访问。"
    :tags="[
      {
        label: canSort ? '专业树形排序' : canWrite ? '排序可编辑' : '排序只读',
        type: canWrite ? 'success' : 'info',
        effect: 'light'
      },
      { label: '树形导航结构', type: 'primary', effect: 'plain' }
    ]"
    :metrics="metrics"
    v-model="filters"
    v-model:show-search-bar="showSearch"
    :search-items="searchItems"
    :api-fn="fetchMenus"
    :api-params="{ current: 1, size: 9999 }"
    :enable-cache="false"
    :header-actions="headerActions"
    :table-props="tableProps"
  >
    <FishingMenuLifecycleDialog v-if="canLifecycle" ref="lifecycleDialog" @saved="afterSave" />
    <MenuSortDialog
      v-if="canSort"
      ref="sortDialog"
      :source="orderSource"
      @submit="afterSave('菜单顺序已保存')"
    />
    <MenuDetailDrawer ref="detailDrawer" />
    <MenuEditor
      ref="dialog"
      v-model="form"
      :type="editingType"
      :submit="save"
      :hint="
        editing?.routeEditable
          ? '更改路由地址后，原始链接会跳转到新地址。组件路径只能使用该菜单已发布的页面。'
          : editing?.protected
            ? '保留入口的路由和组件由系统固定，可调整显示名称、图标和排序。'
            : '该入口的路由和组件由系统管理。'
      "
      :valid="valid"
      :fields="fields"
      :error="saveError || routeError"
    />
  </MenuWorkspace>
  <ArtAsyncState v-else error="当前账号无法查看菜单配置。" error-title="无法访问菜单管理" />
</template>
<script setup lang="ts">
  import { requiredText } from '@fishing/domain/form-validation'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { useAuth } from '@/hooks/core/useAuth'
  import { useArtFeedback } from '@/hooks/core/useArtFeedback'
  import { ElMessage } from 'element-plus'
  import {
    MenuEditor,
    createMenuEditorItems,
    MenuWorkspace,
    MenuDetailDrawer,
    MenuSortDialog,
    getMenuTypeText,
    menuMetrics,
    type MenuActions,
    type MenuOrderSource
  } from '@/management'
  import { useWindowSize } from '@vueuse/core'
  import FishingMenuLifecycleDialog from './modules/menu-lifecycle-dialog.vue'
  import type { ButtonMoreItem } from '@/components/core/forms/art-button-more/index.vue'
  import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
  import type {
    ArtTableQueryHeaderAction,
    ArtTableQueryTableProps
  } from '@/components/core/tables/art-table-query/index.vue'

  import { buildApplicationMenuTree } from '@/router/core/application-menu'
  import { useApplicationNavigation } from '@/router/core/application-navigation'
  import { feedback } from '@fishing/api/client'
  import {
    reorderConsoleMenus,
    deleteConsoleMenu,
    readConsoleMenus,
    saveConsoleMenu
  } from '@fishing/api/navigation'
  import { menuRecord, isPagePath, type ConsoleMenu } from '@fishing/domain/navigation'
  const { staff } = storeToRefs(useFishingUserStore())

  defineOptions({ name: 'FishingMenus' })

  const route = useRoute()
  const { refresh: refreshNavigation } = useApplicationNavigation()
  const heading = computed(() => String(route.meta.title || '菜单管理'))
  const dialog = ref<InstanceType<typeof MenuEditor>>()
  const { hasAuth } = useAuth()
  const { promptReason } = useArtFeedback()
  const canWrite = computed(() => staff.value?.canManageConfiguration === true)
  const canSort = computed(
    () => canWrite.value && staff.value?.menuOrdering === true && hasAuth('menus:Sort')
  )
  const canLifecycle = computed(() => canWrite.value && staff.value?.menuLifecycle === true)
  const lifecycleDialog = ref<InstanceType<typeof FishingMenuLifecycleDialog>>()

  const sortDialog = ref<InstanceType<typeof MenuSortDialog>>()
  const workspace = ref<InstanceType<typeof MenuWorkspace>>()
  const tableQuery = computed(() => workspace.value?.table)
  const detailDrawer = ref<InstanceType<typeof MenuDetailDrawer>>()
  const rows = shallowRef<ConsoleMenu[]>([])
  const expanded = ref(false)
  const showSearch = ref(false)
  const currentRootCount = ref(0)
  const filters = ref({ name: '', path: '' })
  const searchItems: SearchFormItem[] = [
    {
      key: 'name',
      label: '菜单名称',
      type: 'input',
      props: { placeholder: '输入菜单名称', clearable: true }
    },
    {
      key: 'path',
      label: '访问地址',
      type: 'input',
      props: { placeholder: '输入地址或菜单标识', clearable: true }
    }
  ]
  const saveError = ref('')
  const changing = ref(false)
  const editing = shallowRef<ConsoleMenu>()
  const { width } = useWindowSize()
  function editorModel(row?: ConsoleMenu) {
    return {
      id: row?.id,
      type: row?.component === '/index/index' ? ('folder' as const) : ('menu' as const),
      parentId: row?.parentId ?? null,
      name: row?.name ?? '',
      path: row?.path ?? '',
      component: String(row?.component ?? ''),
      title: row?.title ?? '',
      icon: row?.icon ?? '',
      sort: row?.sort ?? 0,
      isEnable: row?.enabled ?? true,
      isHide: row?.hidden ?? false,
      fixedTab: row?.id === 'overview',
      keepAlive: false,
      reason: ''
    }
  }
  const form = ref(editorModel())
  const allNodes = computed(() => rows.value.map(menuRecord))
  const metrics = computed(() => menuMetrics(allNodes.value, currentRootCount.value, false))
  const byId = computed(() => new Map(rows.value.map((item) => [item.id, item])))
  const menuActions: MenuActions = {
    showVisibility: true,
    viewLabel: (item) => '查看' + item.meta.title,
    view: (item) =>
      void detailDrawer.value?.handleOpen(item, buildApplicationMenuTree(allNodes.value)),
    items: (item) => {
      const row = byId.value.get(String(item.id))
      return row ? actionItems(row) : []
    },
    run: (action, item) => {
      const row = byId.value.get(String(item.id))
      if (row) handleRowAction(row, action.key)
    }
  }
  let sortSnapshot: ReadonlyMap<string, ConsoleMenu> = new Map()
  const sortingAs = ref<string>()
  function openOrder() {
    if (!canSort.value || !staff.value?.id) return
    sortingAs.value = staff.value.id
    sortSnapshot = byId.value
    void sortDialog.value?.handleOpen(buildApplicationMenuTree(allNodes.value))
  }
  const orderSource: MenuOrderSource = {
    scope: 'siblings',
    requiresReason: true,
    writable: () => canSort.value && sortingAs.value === staff.value?.id,
    save: async (updates, { reason }) => {
      if (!canSort.value || sortingAs.value !== staff.value?.id || !reason.trim())
        throw new Error('Menu reorder unavailable')
      const versions: Record<string, number> = {}
      const ids = updates.map(({ id, parentId }) => {
        const row = sortSnapshot.get(id)
        if (!row || row.parentId !== parentId) throw new Error('Menu group changed')
        versions[id] = row.version
        return id
      })
      await reorderConsoleMenus({ ids, versions, reason, request_id: crypto.randomUUID() })
    },
    explain: (cause) => feedback(cause, '菜单未能排序，请退出弹窗并刷新后重试。')
  }
  const tableProps = computed<ArtTableQueryTableProps>(() => ({
    rowKey: 'id',
    rowClassName: () => 'menu-tree-row',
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
            onClick: openOrder
          }
        ]
      : [])
  ])

  function actionItems(row: ConsoleMenu): ButtonMoreItem[] {
    if (!canWrite.value) return []
    const edit: ButtonMoreItem = {
      key: 'edit',
      label: '编辑' + getMenuTypeText(menuRecord(row)),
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
    if (row.protected || row.custom) return governance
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

  const editingType = computed(() => form.value.type)
  const fields = computed(() => {
    const row = editing.value
    return createMenuEditorItems(form.value, {
      types: [
        { label: '目录', value: 'folder' },
        { label: '菜单', value: 'menu' }
      ],
      route: {
        parents: allNodes.value.filter((item) => item.type === 'folder'),
        readonly: !row?.routeEditable,
        identityLocked: true,
        pathHelp: row?.routeEditable
          ? '原始地址 ' + row.canonicalPath + '。请使用以 / 开头的小写英文字母路径。'
          : undefined,
        componentHelp: row?.viewOptions?.length
          ? '可用组件\n' + row.viewOptions.join('\n')
          : undefined
      },
      titlePlaceholder: '填写侧栏显示名称',
      titleMaxLength: 30,
      iconRequired: true,
      sort: { min: 0, max: 9999, precision: 0 },
      switchSpan: width.value < 640 ? 12 : 6,
      disabled: [
        'fixedTab',
        'keepAlive',
        ...(row?.protected || row?.custom || !hasAuth('menus:Status') ? ['isEnable'] : []),
        ...(row?.protected || row?.custom || !form.value.isEnable || !hasAuth('menus:Visibility')
          ? ['isHide']
          : [])
      ],
      common: [
        {
          key: 'reason',
          label: '变更说明',
          type: 'input',
          formItemProps: requiredText('请填写变更说明'),
          props: { maxlength: 500, placeholder: '填写变更原因，便于追溯' }
        }
      ]
    })
  })
  const routeError = computed(() => {
    const row = editing.value
    if (!row?.routeEditable) return ''
    const { path, component } = form.value
    if (!isPagePath(path)) return '请输入以 / 开头的小写字母路径，避开系统保留地址。'
    if (
      rows.value.some(
        (item) => item.id !== row.id && (item.path === path || item.canonicalPath === path)
      )
    )
      return '该路由地址已被其他菜单使用。'
    if (!row.viewOptions?.includes(component))
      return '请使用当前菜单已发布的组件路径。可选路径为 ' + row.viewOptions?.join('、')
    return ''
  })
  const valid = computed(() => {
    const row = editing.value
    const {
      title,
      icon,
      sort,
      isEnable: enabled,
      isHide: hidden,
      reason,
      path,
      component
    } = form.value
    return Boolean(
      canWrite.value &&
      hasAuth('menus:Edit') &&
      row &&
      !routeError.value &&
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
        hidden !== row.hidden ||
        (row.routeEditable && (path !== row.path || component !== row.component)))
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
    form.value = editorModel(row)
    requestId = ''
    saveError.value = ''
    void dialog.value?.handleOpen(undefined, {
      title: '编辑菜单 · ' + row.title,
      confirmText: '保存'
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
        (!path ||
          [row.path, row.name, row.component].some((value) =>
            value.toLocaleLowerCase().includes(path)
          ))
    )
    // Keep a matching child's parent so the row remains in its real directory.
    const ids = new Set(
      matches.flatMap((row) => (row.parentId ? [row.id, row.parentId] : [row.id]))
    )
    expanded.value = Boolean(name || path)
    const records = buildApplicationMenuTree(next.filter((row) => ids.has(row.id)).map(menuRecord))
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
      row.custom ||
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
      const {
        title,
        icon,
        sort,
        isEnable: enabled,
        isHide: hidden,
        reason,
        path,
        component
      } = form.value
      await saveConsoleMenu({
        id: row.id,
        version: row.version,
        ...(row.routeEditable && path !== row.path && { path }),
        ...(row.routeEditable && component !== row.component && { component }),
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
