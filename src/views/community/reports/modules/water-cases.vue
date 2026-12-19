<template>
  <ManagementWorkspace
    ref="workspace"
    v-model="filters"
    page-class="catalog"
    :title="String($route.meta.title || '举报')"
    icon="ri:alarm-warning-line"
    eyebrow="COMMUNITY MODERATION"
    description="查看钓友主动提交给平台的水域线索，处理结果将反馈给提交人。"
    density="compact"
    :api-fn="waterCases"
    :columns-factory="columns"
    :selection-actions="selectionActions"
    :enable-cache="false"
    :search-items="search"
    @reset="resetScope"
    :search-bar-props="{ showExpand: false, span: 7 }"
    :table-props="{
      rowKey: 'id',
      stripe: false,
      emptyText: '暂无水域上报',
      emptyDescription: '仅显示钓友主动提交给平台的记录。'
    }"
  >
    <BatchDialog
      v-if="selectionActions.length"
      ref="batchDialog"
      section="water"
      @changed="afterBatch"
    />
    <WaterCaseDrawer ref="caseDrawer" @changed="workspace?.table?.refreshData()" />
  </ManagementWorkspace>
</template>

<script setup lang="tsx">
  import WaterCaseDrawer from './water-case-drawer.vue'
  import { ElTag } from 'element-plus'
  import { ManagementWorkspace } from '@/management'
  import { useAuth } from '@/hooks/core/useAuth'
  import BatchDialog from '../../modules/batch-dialog.vue'
  import { useBatchActions } from '../../modules/use-batch-actions'
  import type { ColumnOption } from '@/types'
  import { useListScope } from '../../modules/use-list-scope'
  import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
  import BusinessTableIdentityCell from '@/components/business/business-table-identity-cell/index.vue'
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import { displayTime, label, tone } from '@fishing/domain/catalog'
  import { waterCases, type WaterCase } from '@fishing/api/water-cases'

  const { hasAuth } = useAuth()
  const workspace = ref<InstanceType<typeof ManagementWorkspace>>()
  const { batchDialog, selectionColumns, selectionActions } = useBatchActions<WaterCase>('water')
  function afterBatch() {
    workspace.value?.table?.clearSelection()
    void workspace.value?.table?.refreshData()
  }
  const caseDrawer = ref<InstanceType<typeof WaterCaseDrawer>>()
  const { scopeField, resetScope } = useListScope('water')
  const filters = ref({ keyword: '', scope: 'water', state: '' })
  const search: SearchFormItem[] = [
    {
      key: 'keyword',
      label: '关键词',
      type: 'input',
      props: { placeholder: '搜索地区、说明或结果', clearable: true, maxlength: 100 }
    },
    ...(scopeField.value ? [scopeField.value] : []),
    {
      key: 'state',
      label: '状态',
      type: 'select',
      props: {
        placeholder: '请选择',
        clearable: true,
        options: ['pending', 'actioned', 'dismissed'].map((value) => ({
          value,
          label: label(value)
        }))
      }
    }
  ]
  function columns(): ColumnOption<WaterCase>[] {
    return [
      ...selectionColumns.value,
      {
        prop: 'summary',
        label: '水域线索',
        minWidth: 240,
        formatter: (row) => (
          <BusinessTableIdentityCell primary={row.summary} secondary={row.category} />
        )
      },
      { prop: 'region', label: '所在地区', minWidth: 172 },
      {
        prop: 'observedAt',
        label: '发现时间',
        minWidth: 162,
        formatter: (row) => displayTime(row.observedAt)
      },
      {
        prop: 'createdAt',
        label: '提交时间',
        minWidth: 162,
        formatter: (row) => displayTime(row.createdAt)
      },
      {
        prop: 'status',
        label: '状态',
        width: 120,
        formatter: (row) => <ElTag type={tone(row.status)}>{label(row.status)}</ElTag>
      },
      {
        prop: 'operation',
        label: '操作',
        width: 82,
        fixed: 'right',
        formatter: (row) => (
          <BusinessTableRowActions>
            <ArtButtonTable
              type="view"
              label={
                !row.self && row.status === 'pending' && hasAuth('reports:Manage')
                  ? '查看并处理'
                  : '查看'
              }
              permission="reports:View"
              onClick={() => caseDrawer.value?.open(row)}
            />
          </BusinessTableRowActions>
        )
      }
    ]
  }
</script>
