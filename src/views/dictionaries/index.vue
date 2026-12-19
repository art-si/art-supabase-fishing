<template>
  <ArtAsyncState
    v-if="dictError && !groups.length"
    :error="dictError"
    error-title="字典加载失败"
    @retry="reload"
  />
  <div v-else class="art-full-height business-workspace-page">
    <ArtWorkspaceSplitter
      class="business-workspace-content"
      primary-size="316px"
      primary-min="288px"
      primary-max="380px"
      :breakpoint="960"
      stacked-primary-size="440px"
    >
      <template #primary>
        <div class="flex h-full min-h-0 flex-col gap-2">
          <div
            v-if="canWrite && customDictionaryAvailable && hasAuth('dictionaries:TypeCreate')"
            class="flex shrink-0 justify-end"
          >
            <ElButton type="primary" @click="openType()">新增字典类型</ElButton>
          </div>
          <div class="min-h-0 flex-1">
            <TypeTree :target-node-id="selected" @tree-node-click="selectType" />
          </div>
        </div>
      </template>
      <div class="flex h-full min-h-0 min-w-0 flex-col gap-2">
        <ElAlert
          v-if="catalogError || dictError"
          :title="catalogError || dictError"
          type="warning"
          :closable="false"
        />
        <BusinessWorkspaceHeader
          v-show="!focused || !current"
          eyebrow="DICTIONARY TYPE"
          :title="current?.name || '字典项'"
          :description="description"
          icon="ri:book-2-line"
          :tags="current ? [{ label: '类型编码 · ' + current.code, type: 'primary' }] : []"
          density="compact"
        >
          <template #actions>
            <BusinessTableWorkspaceActions v-if="current" :table="tableQuery" />
            <ElButton v-else @click="reload">刷新目录</ElButton>
          </template>
        </BusinessWorkspaceHeader>
        <ArtTableQuery
          v-if="current"
          :key="current.code"
          ref="tableQuery"
          v-model="filters"
          v-model:focus-mode="focused"
          v-model:show-search-bar="showSearch"
          :search-items="searchItems"
          :api-fn="fetchTable"
          :columns-factory="() => columns"
          :header-actions="headerActions"
          :enable-cache="false"
          :table-props="tableProps"
          header-actions-placement="workspace"
          focusable
        />
        <ArtEmptyState
          v-else
          title="请选择具体的字典类型"
          description="在左侧展开目录后选择字典，或搜索名称与编码。"
          size="compact"
        />
      </div>
    </ArtWorkspaceSplitter>
  </div>

  <ArtDrawer ref="details" size="md" :show-footer="false">
    <ArtDescriptions v-if="detail" :data="detail" :items="detailFields" :columns="2" />
  </ArtDrawer>
  <ArtDialog ref="dialog" :confirm-disabled="!valid">
    <ArtForm v-model="form" label-position="top" root-class="p-0!" :span="24" :items="fields" />
    <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />
  </ArtDialog>
</template>

<script setup lang="tsx">
  import { storeToRefs } from 'pinia'
  import { ElButton, ElMessage, ElTag } from 'element-plus'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import TypeTree from '@/views/data-center/dict/modules/type-tree.vue'
  import { dictionarySourceKey } from '@/views/data-center/dict/source'
  import BusinessTableIdentityCell from '@/components/business/business-table-identity-cell/index.vue'
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import BusinessTableWorkspaceActions from '@/components/business/business-table-workspace-actions/index.vue'
  import ArtButtonMore, {
    type ButtonMoreItem
  } from '@/components/core/forms/art-button-more/index.vue'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import { useArtFeedback } from '@/hooks/core/useArtFeedback'
  import { useAuth } from '@/hooks/core/useAuth'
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
  import {
    dictError,
    groups,
    loadCustomDictionaries,
    loadDictionaries,
    writeDictionary,
    type FishingDictionaryGroup
  } from '@fishing/api/dictionaries'
  import { feedback, FishingError } from '@fishing/api/client'

  type Group = FishingDictionaryGroup
  type TypeNode = Api.DataCenter.DictTypeItem
  type Option = Api.DataCenter.DictListItem
  const { staff } = storeToRefs(useFishingUserStore())
  const { promptReason } = useArtFeedback()
  const { hasAuth } = useAuth()
  const canWrite = computed(() => staff.value?.canManageConfiguration === true)
  const customDictionaryAvailable = computed(() => staff.value?.dictionaryManagement === true)
  const customGroups = shallowRef<Group[]>([])
  const catalogError = ref('')
  const allGroups = computed(() => [...groups.value, ...customGroups.value])
  const selected = ref('fishingMethod')
  const current = computed(() => allGroups.value.find((group) => group.code === selected.value))
  const focused = ref(false)
  const showSearch = ref(false)
  const filters = ref({ label: '', code: '', status: '' })
  const tableQuery = ref<ArtTableQueryExpose>()
  let customGeneration = 0

  const description = computed(() =>
    current.value?.custom
      ? '仅用于 Web 管理，不改动钓友集移动端的共用选项。'
      : current.value?.editable
        ? 'Web 与移动端共用选项；停用后仍保留历史值。'
        : '固定业务编码仅可维护显示名称和顺序。'
  )
  const types = computed<TypeNode[]>(() => {
    const folders = new Map<string, TypeNode>()
    const nodes = allGroups.value.map((group, index): TypeNode => {
      const parentId = 'directory:' + group.directory
      if (!folders.has(parentId))
        folders.set(parentId, {
          id: parentId,
          code: group.directory,
          nodeType: 'directory',
          name: group.directory,
          status: '1',
          sort: index
        })
      return {
        id: group.code,
        code: group.code,
        name: group.name,
        status: '1',
        sort: group.sort ?? index,
        nodeType: 'dictionary',
        parentId
      }
    })
    return [...folders.values(), ...nodes]
  })
  // Provide the Pro virtual tree's catalog instead of mounting its enterprise-backed mode.
  provide(dictionarySourceKey, {
    types,
    initialTypeId: 'fishingMethod',
    permission: 'dictionaries:Manage',
    canCreate: (type) =>
      canWrite.value && !!allGroups.value.find((group) => group.code === type.code)?.editable,
    canEdit: () => canWrite.value,
    entries: (type) => allGroups.value.find((group) => group.code === type.code)?.options ?? [],
    edit: (type, row) => {
      const group = allGroups.value.find((item) => item.code === type.code)
      if (group) openOption(group, row)
    }
  })

  function selectType(node: TypeNode) {
    if (selected.value === node.id) return
    selected.value = node.id || ''
    filters.value = { label: '', code: '', status: '' }
  }
  async function reloadCustom() {
    const owner = staff.value?.id
    const generation = ++customGeneration
    if (!owner || !staff.value?.owner || !customDictionaryAvailable.value) {
      customGroups.value = []
      return
    }
    try {
      const next = await loadCustomDictionaries()
      if (generation !== customGeneration || owner !== staff.value?.id) return
      customGroups.value = next
      catalogError.value = ''
    } catch (cause) {
      if (generation === customGeneration && owner === staff.value?.id)
        catalogError.value = feedback(cause, '自定义字典暂未同步，请刷新目录重试。')
    }
  }
  watch(() => [staff.value?.id, customDictionaryAvailable.value], reloadCustom, { immediate: true })
  async function reload() {
    await loadDictionaries()
    await reloadCustom()
    await tableQuery.value?.getData()
  }
  const searchItems: SearchFormItem[] = [
    { label: '字典标签', key: 'label', type: 'input', props: { placeholder: '请输入字典标签' } },
    { label: '字典编码', key: 'code', type: 'input', props: { placeholder: '请输入字典编码' } },
    {
      label: '状态',
      key: 'status',
      type: 'select',
      props: {
        options: [
          { label: '启用', value: '1' },
          { label: '停用', value: '0' }
        ],
        clearable: true
      }
    }
  ]
  const tableProps: ArtTableQueryTableProps = {
    rowKey: 'value',
    tableLayout: 'fixed',
    emptyText: '没有符合条件的字典项',
    emptyDescription: '可调整查询条件；有维护权限时可新增选项。',
    paginationOptions: { hideOnSinglePage: true }
  }
  function fetchTable(params: Record<string, unknown>) {
    const label = String(params.label ?? '')
      .trim()
      .toLocaleLowerCase()
    const code = String(params.code ?? '')
      .trim()
      .toLocaleLowerCase()
    const status = String(params.status ?? '')
    const records = (current.value?.options ?? []).filter(
      (row) =>
        (row.label ?? '').toLocaleLowerCase().includes(label) &&
        (row.value ?? '').toLocaleLowerCase().includes(code) &&
        (!status || row.status === status)
    )
    const size = Math.max(1, Number(params.size) || 20)
    const page = Math.max(1, Number(params.current) || 1)
    return Promise.resolve({
      records: records.slice((page - 1) * size, page * size),
      total: records.length,
      size,
      current: page
    })
  }
  const headerActions = computed<ArtTableQueryHeaderAction[]>(() => {
    const group = current.value
    if (!group) return []
    return [
      {
        key: 'refresh-fishing-dictionary',
        label: '同步字典',
        icon: 'ri:refresh-line',
        rowAction: false,
        onClick: reload
      },
      ...(canWrite.value && group.editable
        ? [
            {
              type: 'add' as const,
              label: '新增选项',
              rowAction: false,
              permission: 'dictionaries:Create',
              onClick: () => openOption(group)
            }
          ]
        : []),
      ...(canWrite.value && group.custom
        ? [
            {
              key: 'edit-type',
              label: '编辑类型',
              rowAction: false,
              permission: 'dictionaries:TypeEdit',
              onClick: () => openType(group)
            },
            {
              key: 'delete-type',
              label: '删除类型',
              rowAction: false,
              permission: 'dictionaries:TypeDelete',
              disabled: group.options.length > 0,
              onClick: () => void remove(group)
            }
          ]
        : [])
    ]
  })
  const columns: ColumnOption<Option>[] = [
    {
      prop: 'identity',
      label: '字典项',
      minWidth: 200,
      formatter: (row) => (
        <BusinessTableIdentityCell primary={row.label || row.value} secondary={row.value} />
      )
    },
    { prop: 'value', label: '字典值', minWidth: 130 },
    {
      prop: 'status',
      label: '状态',
      width: 90,
      formatter: (row) => (
        <ElTag size="small" type={row.status === '1' ? 'success' : 'info'}>
          {row.status === '1' ? '启用' : '停用'}
        </ElTag>
      )
    },
    { prop: 'sort', label: '排序', width: 72, align: 'center' },
    {
      prop: 'operation',
      label: '操作',
      width: 142,
      fixed: 'right',
      formatter: (row) => {
        const group = current.value
        if (!group) return null
        const more: ButtonMoreItem[] =
          canWrite.value && group.editable
            ? [
                {
                  key: 'status',
                  label: row.status === '1' ? '停用选项' : '启用选项',
                  auth: 'dictionaries:Status'
                },
                ...(group.custom
                  ? [{ key: 'delete', label: '删除选项', auth: 'dictionaries:Delete' }]
                  : [])
              ]
            : []
        return (
          <BusinessTableRowActions>
            <ArtButtonTable type="view" label="查看选项" onClick={() => showDetail(group, row)} />
            {canWrite.value && group.code !== 'fishingCity' && (
              <ArtButtonTable
                type="edit"
                permission="dictionaries:Edit"
                onClick={() => openOption(group, row)}
              />
            )}
            {more.length > 0 && (
              <ArtButtonMore
                list={more}
                onClick={(item: ButtonMoreItem) =>
                  item.key === 'delete' ? void remove(group, row) : void toggle(group, row)
                }
              />
            )}
          </BusinessTableRowActions>
        )
      }
    }
  ]

  const details = ref<ArtDrawerExpose>()
  const detail = shallowRef<Record<string, string>>()
  const detailFields = [
    { key: 'type', label: '字典类型' },
    { key: 'label', label: '显示名称' },
    { key: 'value', label: '字典值' },
    { key: 'status', label: '状态' },
    { key: 'sort', label: '排序' },
    { key: 'origin', label: '范围' }
  ].map((item) => ({ ...item, field: item.key }))
  function showDetail(group: Group, row: Option) {
    detail.value = {
      type: group.name,
      label: row.label || row.value,
      value: row.value,
      status: row.status === '1' ? '启用' : '停用',
      sort: String(row.sort),
      origin: group.custom ? '仅 Web 自定义' : '钓友集业务字典'
    }
    void details.value?.handleOpen(undefined, { title: '字典选项 · ' + (row.label || row.value) })
  }
  const dialog = ref<ArtDialogExpose>()
  const mode = ref<'type' | 'shared' | 'custom'>('shared')
  const fixed = ref(false)
  const form = ref({
    code: '',
    value: '',
    label: '',
    status: '1',
    sort: 10,
    version: 0,
    reason: ''
  })
  const error = ref('')
  let requestId = ''
  watch(
    form,
    () => {
      requestId = ''
      error.value = ''
    },
    { deep: true }
  )
  const valid = computed(() => {
    const value = form.value
    return (
      canWrite.value &&
      !!value.reason.trim() &&
      (mode.value === 'type'
        ? /^custom_[a-z][a-z0-9_]{1,30}$/.test(value.code)
        : !!value.value.trim()) &&
      (!(mode.value !== 'shared' || fixed.value) || !!value.label.trim()) &&
      Number.isInteger(value.sort) &&
      value.sort >= 0 &&
      value.sort <= 9999
    )
  })
  const fields = computed<FormItem[]>(() => [
    {
      key: 'code',
      label: '类型编码',
      type: 'input',
      hidden: mode.value !== 'type',
      props: {
        disabled: !!form.value.version,
        maxlength: 38,
        placeholder: 'custom_ 后接小写字母、数字或下划线'
      }
    },
    {
      key: 'value',
      label: fixed.value || mode.value === 'custom' ? '字典值' : '选项名称',
      type: 'input',
      hidden: mode.value === 'type',
      props: { disabled: !!form.value.version, maxlength: 30, placeholder: '请输入选项名称' }
    },
    {
      key: 'label',
      label: mode.value === 'type' ? '类型名称' : '显示名称',
      type: 'input',
      hidden: mode.value === 'shared' && !fixed.value,
      props: { maxlength: 30, placeholder: '请输入显示名称' }
    },
    { key: 'sort', label: '排序', type: 'number', props: { min: 0, max: 9999, precision: 0 } },
    {
      key: 'status',
      label: '启用',
      type: 'switch',
      hidden: mode.value === 'type',
      props: { activeValue: '1', inactiveValue: '0', disabled: fixed.value }
    },
    {
      key: 'reason',
      label: '处理说明',
      type: 'textarea',
      props: { maxlength: 500, rows: 2, placeholder: '请填写字典变更原因' }
    }
  ])
  function openType(group?: Group) {
    if (
      !canWrite.value ||
      !customDictionaryAvailable.value ||
      (group && !group.custom) ||
      !hasAuth(group ? 'dictionaries:TypeEdit' : 'dictionaries:TypeCreate')
    )
      return
    mode.value = 'type'
    fixed.value = false
    form.value = {
      code: group?.code || 'custom_',
      value: '',
      label: group?.name || '',
      status: '1',
      sort: group?.sort ?? 10,
      version: group?.version ?? 0,
      reason: ''
    }
    void dialog.value?.handleOpen(undefined, {
      title: group ? '编辑自定义字典类型' : '新增自定义字典类型',
      subtitle: '自定义字典独立于移动端业务字典，类型编码保存后固定。',
      confirmText: '保存',
      size: 'sm',
      onConfirm: save
    })
  }
  function openOption(group: Group, row?: Option) {
    if (
      !canWrite.value ||
      (!row && !group.editable) ||
      group.code === 'fishingCity' ||
      !hasAuth(row ? 'dictionaries:Edit' : 'dictionaries:Create')
    )
      return
    mode.value = group.custom ? 'custom' : 'shared'
    fixed.value = !group.editable
    error.value = ''
    form.value = {
      code: group.code,
      value: row?.value || '',
      label: row?.label || row?.value || '',
      status: row?.status || '1',
      sort: row?.sort ?? Math.min(9999, (group.options.at(-1)?.sort ?? 0) + 10),
      version: row?.version || 0,
      reason: ''
    }
    void dialog.value?.handleOpen(undefined, {
      title: (row ? '编辑选项' : '新增选项') + ' · ' + group.name,
      subtitle: fixed.value ? '保留固定业务编码，可调整显示名称和顺序。' : '选项值保存后固定。',
      confirmText: '保存',
      size: 'sm',
      onConfirm: save
    })
  }
  async function save() {
    if (!valid.value) return false
    const value = { ...form.value }
    const editingType = mode.value === 'type'
    try {
      requestId ||= crypto.randomUUID()
      await writeDictionary(
        editingType
          ? 'custom_dictionary_save_type'
          : mode.value === 'custom'
            ? 'custom_dictionary_save_option'
            : 'save_option',
        { ...value, request_id: requestId }
      )
      await reload()
      if (editingType) selected.value = value.code
      ElMessage.success({ message: '字典已保存', grouping: true })
      return true
    } catch (cause) {
      error.value = feedback(cause)
      return false
    }
  }
  const changing = ref(false)
  async function toggle(group: Group, row: Option) {
    if (!canWrite.value || !group.editable || changing.value || !hasAuth('dictionaries:Status'))
      return
    changing.value = true
    const label = row.status === '1' ? '停用选项' : '启用选项'
    try {
      const reason = await promptReason(
        '确认调整「' + (row.label || row.value) + '」的启用状态？历史记录不会修改。',
        label,
        { confirmButtonText: label }
      ).catch(() => '')
      if (!reason || !canWrite.value) return
      await writeDictionary(group.custom ? 'custom_dictionary_save_option' : 'save_option', {
        code: group.code,
        value: row.value,
        label: row.label || row.value,
        sort: row.sort,
        version: row.version,
        status: row.status === '1' ? '0' : '1',
        reason,
        request_id: crypto.randomUUID()
      })
      await reload()
      ElMessage.success(row.status === '1' ? '选项已停用' : '选项已启用')
    } catch (cause) {
      ElMessage.error(feedback(cause))
    } finally {
      changing.value = false
    }
  }
  async function remove(group: Group, row?: Option) {
    if (
      !canWrite.value ||
      !group.custom ||
      changing.value ||
      (!row && group.options.length) ||
      !hasAuth(row ? 'dictionaries:Delete' : 'dictionaries:TypeDelete')
    )
      return
    changing.value = true
    const title = row ? '删除选项' : '删除类型'
    try {
      const reason = await promptReason(
        '删除「' + (row ? row.label || row.value : group.name) + '」后无法恢复。',
        title,
        { confirmButtonText: '删除', confirmButtonType: 'danger' }
      ).catch(() => '')
      if (!reason || !canWrite.value) return
      await writeDictionary(
        row ? 'custom_dictionary_delete_option' : 'custom_dictionary_delete_type',
        {
          code: group.code,
          value: row?.value,
          version: row?.version ?? group.version,
          reason,
          request_id: crypto.randomUUID()
        }
      )
      if (!row && selected.value === group.code) selected.value = 'fishingMethod'
      await reload()
      ElMessage.success('已删除')
    } catch (cause) {
      ElMessage.error(
        cause instanceof FishingError && cause.code === 'DELETE_BLOCKED'
          ? '该类型仍有字典项，请先处理关联选项。'
          : feedback(cause, '删除未完成，请刷新后检查关联项。')
      )
    } finally {
      changing.value = false
    }
  }
</script>
