<template>
  <ArtAsyncState
    v-if="dictError && !groups.length"
    :error="dictError"
    error-title="字典加载失败"
    @retry="reload"
  />
  <div v-else class="art-full-height flex min-h-0 flex-col gap-2">
    <ElAlert
      v-if="catalogError || dictError"
      :title="catalogError || dictError"
      type="warning"
      :closable="false"
    />
    <DictionaryWorkspace class="min-h-0 flex-1" />
  </div>
  <ArtDrawer ref="details" size="md" :show-footer="false">
    <ArtDescriptions v-if="detail" :data="detail" :items="detailFields" :columns="2" />
  </ArtDrawer>
  <DictionaryEditor
    ref="dialog"
    v-model="form"
    :valid="valid"
    :fields="fields"
    :type-name="mode !== 'type' ? activeTypeName : undefined"
    :type-code="mode !== 'type' ? form.code : undefined"
    :error="error"
  />
</template>

<script setup lang="ts">
  import { storeToRefs } from 'pinia'
  import { ElMessage } from 'element-plus'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { DictionaryWorkspace, dictionarySourceKey, DictionaryEditor } from '@/management'
  import { useArtFeedback } from '@/hooks/core/useArtFeedback'
  import { useAuth } from '@/hooks/core/useAuth'
  import type { ArtDrawerExpose } from '@/components/core/drawers/art-drawer/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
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

  let customGeneration = 0
  const groupOf = (type: TypeNode) => allGroups.value.find((group) => group.code === type.code)
  const describe = (group: Group) =>
    group.custom
      ? '仅用于 Web 管理，不改动钓友集移动端的共用选项。'
      : group.editable
        ? 'Web 与移动端共用选项；停用后仍保留历史值。'
        : '固定业务编码仅可维护显示名称和顺序。'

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
        remark: describe(group),
        status: '1',
        sort: group.sort ?? index,
        nodeType: 'dictionary',
        parentId
      }
    })
    return [...folders.values(), ...nodes]
  })

  provide(dictionarySourceKey, {
    types,
    initialTypeId: 'fishingMethod',
    selectedId: selected,
    refresh: reload,
    permission: 'dictionaries:Manage',
    get createType() {
      return canWrite.value && customDictionaryAvailable.value && hasAuth('dictionaries:TypeCreate')
        ? () => openType()
        : undefined
    },
    canCreateChildType: (parent) =>
      parent.id === 'directory:自定义字典' && hasAuth('dictionaries:TypeCreate'),
    typeLockReason: (type) => {
      if (!canWrite.value) return
      if (type.nodeType === 'directory') return '目录由业务数据生成，不能重命名或删除。'
      if (!groupOf(type)?.custom) return '移动端共用类型，不能重命名或删除。'
    },
    deleteTypeLockReason: (type) =>
      groupOf(type)?.options.length ? '该类型仍有字典项，请先处理关联选项。' : undefined,
    canManageType: (type) =>
      canWrite.value &&
      !!groupOf(type)?.custom &&
      customDictionaryAvailable.value &&
      hasAuth('dictionaries:TypeEdit'),
    canDeleteType: (type) =>
      groupOf(type)?.options.length === 0 && hasAuth('dictionaries:TypeDelete'),
    editType: (type) => openType(groupOf(type)),
    deleteType: (type) => {
      const group = groupOf(type)
      if (group) void remove(group)
    },
    canCreate: (type) =>
      canWrite.value &&
      type.code !== 'fishingCity' &&
      !!groupOf(type)?.editable &&
      hasAuth('dictionaries:Create'),
    canEdit: (type) =>
      canWrite.value && type.code !== 'fishingCity' && hasAuth('dictionaries:Edit'),
    canToggle: (type) =>
      canWrite.value && !!groupOf(type)?.editable && hasAuth('dictionaries:Status'),
    canRemove: (type) =>
      canWrite.value && !!groupOf(type)?.custom && hasAuth('dictionaries:Delete'),
    entries: (type) => groupOf(type)?.options.map((row) => ({ ...row, code: row.value })) ?? [],
    view: (type, row) => {
      const group = groupOf(type)
      if (group) showDetail(group, row)
    },
    edit: (type, row) => {
      const group = groupOf(type)
      if (group) openOption(group, row)
    },
    toggle: (type, row) => {
      const group = groupOf(type)
      if (group) void toggle(group, row)
    },
    remove: (type, row) => {
      const group = groupOf(type)
      if (group) void remove(group, row)
    }
  })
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
  }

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
  const dialog = ref<InstanceType<typeof DictionaryEditor>>()
  const mode = ref<'type' | 'shared' | 'custom'>('shared')
  const fixed = ref(false)
  const activeTypeName = ref('')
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
      label: '所属类型',
      key: 'dictTypeName',
      type: 'text',
      span: 24,
      hidden: mode.value === 'type'
    },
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
      span: 24,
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
    activeTypeName.value = group.name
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
