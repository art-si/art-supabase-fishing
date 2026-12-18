<template>
  <ArtAsyncState
    v-if="dictError && !groups.length"
    :error="dictError"
    error-title="字典加载失败"
    @retry="loadDictionaries"
  />
  <DictionaryPage v-else />
  <ArtDialog ref="dialog" :confirm-disabled="!valid">
    <ArtForm v-model="form" label-position="top" root-class="p-0!" :span="24" :items="fields" />
    <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />
  </ArtDialog>
</template>
<script setup lang="ts">
  import { ElMessage } from 'element-plus'
  import DictionaryPage from '@/views/data-center/dict/index.vue'
  import { dictionarySourceKey } from '@/views/data-center/dict/source'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { staff } from '@fishing/api/account'
  import { dictError, groups, loadDictionaries } from '@fishing/api/dictionaries'
  import { feedback, rpc } from '@fishing/api/client'
  const dialog = ref<ArtDialogExpose>()
  type TypeNode = Api.DataCenter.DictTypeItem
  const types = computed<TypeNode[]>(() => {
    const nodes: TypeNode[] = []
    for (const [index, group] of groups.value.entries()) {
      const folder = group.directory
      if (!nodes.some((n) => n.id === folder))
        nodes.push({
          id: folder,
          code: folder,
          nodeType: 'directory',
          status: '1',
          name: folder,
          sort: index
        })
      nodes.push({
        id: group.code,
        code: group.code,
        name: group.name,
        status: '1',
        sort: index,
        nodeType: 'dictionary',
        parentId: folder,
        remark: group.editable
          ? '手机端与 Web 共用选项，停用后保留已保存的历史值。'
          : '固定业务编码，可维护显示名称和排序。'
      })
    }
    return nodes
  })
  provide(dictionarySourceKey, {
    types,
    initialTypeId: 'fishingMethod',
    permission: 'settings:Manage',
    canCreate: (type) =>
      !!staff.value?.owner && !!groups.value.find((g) => g.code === type.code)?.editable,
    canEdit: () => !!staff.value?.owner,
    entries: (type) =>
      (groups.value.find((g) => g.code === type.code)?.options ?? []).map((o) => ({
        ...o,
        id: JSON.stringify([type.code, o.value]),
        typeId: type.code,
        parentId: null,
        code: o.value,
        i18nScope: '1'
      })),
    edit: (type, row) => open(type.code, row)
  })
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
  const valid = computed(() =>
    Boolean(
      staff.value?.owner &&
      form.value.reason.trim() &&
      form.value.value.trim() &&
      (!fixed.value || form.value.label.trim()) &&
      Number.isInteger(form.value.sort) &&
      form.value.sort >= 0 &&
      form.value.sort <= 9999
    )
  )
  const fixed = computed(() => !groups.value.find((g) => g.code === form.value.code)?.editable)
  const fields = computed<FormItem[]>(() => [
    {
      key: 'value',
      label: fixed.value ? '字典值' : '选项名称',
      type: 'input',
      props: { disabled: !!form.value.version, maxlength: 30, placeholder: '请输入选项名称' }
    },
    {
      key: 'label',
      label: '显示名称',
      type: 'input',
      hidden: !fixed.value,
      props: { maxlength: 30, placeholder: '请输入显示名称' }
    },
    { key: 'sort', label: '排序', type: 'number', props: { min: 0, max: 9999, precision: 0 } },
    {
      key: 'status',
      label: '启用',
      type: 'switch',
      props: { activeValue: '1', inactiveValue: '0', disabled: fixed.value }
    },
    {
      key: 'reason',
      label: '处理说明',
      type: 'textarea',
      props: { maxlength: 500, rows: 2, placeholder: '请填写字典变更原因' }
    }
  ])
  let requestId = ''
  watch(
    form,
    () => {
      requestId = ''
      error.value = ''
    },
    { deep: true }
  )
  function open(code: string, row?: Api.DataCenter.DictListItem) {
    const group = groups.value.find((g) => g.code === code)
    if (!staff.value?.owner || !group || (!row && !group.editable) || (row && row.typeId !== code))
      return
    error.value = ''
    form.value = {
      code: group.code,
      value: row?.value || '',
      label: row?.label || row?.value || '',
      status: row?.status || '1',
      sort: row?.sort ?? Math.min(9999, (group.options.length + 1) * 10),
      version: row?.version || 0,
      reason: ''
    }
    void dialog.value?.handleOpen(undefined, {
      title: (row ? '编辑选项' : '新增选项') + ' · ' + group.name,
      size: 'sm',
      confirmText: '保存',
      subtitle: fixed.value
        ? '固定编码支持调整显示名称和排序，保留业务含义。'
        : '按排序值从小到大展示。如需改名，请新增选项并停用原值。',
      onConfirm: save
    })
  }
  async function save() {
    if (!valid.value) return false
    try {
      requestId ||= crypto.randomUUID()
      await rpc('fishing_admin', 'save_option', { ...form.value, request_id: requestId })
      await loadDictionaries()
      ElMessage.success('字典已保存')
      return true
    } catch (e) {
      error.value = feedback(e)
      return false
    }
  }
</script>
