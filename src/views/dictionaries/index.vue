<template>
  <div class="business-workspace-page art-full-height">
    <BusinessWorkspaceHeader
      title="业务字典"
      icon="ri:book-2-line"
      eyebrow="ADMINISTRATION"
      density="compact"
      description="维护手机端和 Web 共用的选项。停用后不再推荐，已保存的记录保留原值。"
    >
      <template #actions>
        <BusinessTableWorkspaceActions :table="table" />
        <ElButton v-if="active?.editable && staff?.owner" type="primary" @click="open()">
          <ArtSvgIcon icon="ri:add-line" />新增选项
        </ElButton>
      </template>
    </BusinessWorkspaceHeader>
    <ElAlert v-if="dictError" :title="dictError" type="warning" :closable="false" show-icon>
      <ElButton link type="primary" @click="loadDictionaries">重新加载</ElButton>
    </ElAlert>
    <div class="dictionary-table business-workspace-content min-h-0 flex-1">
      <ArtTableQuery
        ref="table"
        v-model="filters"
        class="h-full"
        focusable
        focus-scope-selector=".dictionary-table"
        header-actions-placement="workspace"
        :api-fn="list"
        :columns-factory="columns"
        :enable-cache="false"
        :search-items="search"
        :search-bar-props="{ showExpand: false, span: 7 }"
        :table-props="{ rowKey: 'value', stripe: false, emptyText: '暂无匹配的选项' }"
      />
    </div>
    <ArtDialog ref="dialog" :confirm-disabled="!valid">
      <ArtForm v-model="form" label-position="top" root-class="p-0!" :span="24" :items="fields" />
      <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />
    </ArtDialog>
  </div>
</template>

<script setup lang="tsx">
  import { ElMessage, ElTag } from 'element-plus'
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
  import type { ArtTableQueryExpose } from '@/components/core/tables/art-table-query/index.vue'
  import type { ColumnOption } from '@/types'
  import { staff } from '@fishing/api/account'
  import { dictError, groups, loadDictionaries, type Option } from '@fishing/api/dictionaries'
  import { feedback, rpc } from '@fishing/api/client'

  const filters = ref({ code: 'fishingMethod', keyword: '' })
  const table = ref<ArtTableQueryExpose>()
  const dialog = ref<ArtDialogExpose>()
  const active = computed(() => groups.value.find((g) => g.code === filters.value.code))
  const search = computed<SearchFormItem[]>(() => [
    {
      key: 'code',
      label: '字典',
      type: 'select',
      props: {
        clearable: false,
        filterable: true,
        options: groups.value.map((g) => ({
          value: g.code,
          label: g.name + (g.editable ? '' : '（只读）')
        }))
      }
    },
    {
      key: 'keyword',
      label: '关键词',
      type: 'input',
      props: { clearable: true, placeholder: '搜索名称或字典值' }
    }
  ])
  watch([groups, () => filters.value.code], () => table.value?.refreshData())
  async function list(params: Record<string, unknown>) {
    const current = Number(params.current) || 1,
      size = Number(params.size) || 20
    const word = String(params.keyword || '')
      .trim()
      .toLowerCase()
    const records = (active.value?.options || []).filter((o) =>
      [o.label, o.value, o.parentName].some((s) => s?.toLowerCase().includes(word))
    )
    return {
      records: records.slice((current - 1) * size, current * size),
      total: records.length,
      current,
      size
    }
  }
  function columns(): ColumnOption<Option>[] {
    return [
      { type: 'index', label: '序号', width: 70 },
      { prop: 'name', label: '字典', minWidth: 140 },
      {
        prop: 'label',
        label: '选项名称',
        minWidth: 190,
        formatter: (row) => [row.parentName, row.label].filter(Boolean).join(' / ')
      },
      { prop: 'value', label: '字典值', minWidth: 160 },
      { prop: 'sort', label: '排序', width: 98 },
      {
        prop: 'status',
        label: '状态',
        width: 100,
        formatter: (row) =>
          row.status === '1' ? <ElTag type="success">启用</ElTag> : <ElTag type="info">停用</ElTag>
      },
      {
        prop: 'operation',
        label: '操作',
        fixed: 'right',
        width: 82,
        formatter: (row) =>
          groups.value.some((g) => g.code === row.code && g.editable) && staff.value?.owner ? (
            <BusinessTableRowActions>
              <ArtButtonTable
                type="edit"
                permission="settings:Manage"
                label="编辑选项"
                onClick={() => open(row)}
              />
            </BusinessTableRowActions>
          ) : (
            <span class="text-g-600">只读</span>
          )
      }
    ]
  }

  const form = ref({ code: '', value: '', status: '1', sort: 10, version: 0, reason: '' })
  const error = ref('')
  const valid = computed(() =>
    Boolean(
      staff.value?.owner &&
      form.value.reason.trim() &&
      form.value.value.trim() &&
      Number.isInteger(form.value.sort) &&
      form.value.sort >= 0 &&
      form.value.sort <= 9999
    )
  )
  const fields = computed<FormItem[]>(() => [
    {
      key: 'value',
      label: '选项名称',
      type: 'input',
      props: { disabled: !!form.value.version, maxlength: 30, placeholder: '请输入选项名称' }
    },
    { key: 'sort', label: '排序', type: 'number', props: { min: 0, max: 9999, precision: 0 } },
    {
      key: 'status',
      label: '启用',
      type: 'switch',
      props: { activeValue: '1', inactiveValue: '0' }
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
  function open(row?: Option) {
    const group = active.value
    if (!staff.value?.owner || !group?.editable || (row && row.code !== group.code)) return
    error.value = ''
    form.value = {
      code: group.code,
      value: row?.value || '',
      status: row?.status || '1',
      sort: row?.sort ?? Math.min(9999, (group.options.length + 1) * 10),
      version: row?.version || 0,
      reason: ''
    }
    void dialog.value?.handleOpen(undefined, {
      title: (row ? '编辑选项' : '新增选项') + ' · ' + group.name,
      size: 'sm',
      confirmText: '保存',
      subtitle: '按排序值从小到大展示。如需改名，请新增选项并停用原值。',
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
