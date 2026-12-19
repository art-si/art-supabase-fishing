<template>
  <CatalogList :key="$route.fullPath" section="history" :columns="columns" />
</template>
<script setup lang="tsx">
  import { ElTag } from 'element-plus'
  import CatalogList from '@fishing/views/community/modules/catalog-list.vue'
  import { dictionaryLabel } from '@fishing/api/dictionaries'
  import BusinessTableIdentityCell from '@/components/business/business-table-identity-cell/index.vue'
  import type { ColumnOption } from '@/types'
  import { UserIdentityCell } from '@/management'
  import type { Row } from '@fishing/api/catalog'
  import { displayTime, sections, tone } from '@fishing/domain/catalog'

  const typeName = (kind: string) => dictionaryLabel('fishingKind', kind)
  const columns = (): ColumnOption<Row>[] => [
    {
      prop: 'title',
      label: sections.history.heading,
      minWidth: 240,
      formatter: (row) => (
        <BusinessTableIdentityCell
          primary={row.title || '未填写标题'}
          secondary={row.summary && row.summary !== row.title ? row.summary : typeName(row.kind)}
        />
      )
    },
    { prop: 'kind', label: '类型', width: 114, formatter: (row) => typeName(row.kind) },
    {
      prop: 'author',
      label: '处理人',
      minWidth: 190,
      formatter: (row) => (
        <UserIdentityCell
          name={row.author || '已注销'}
          account={row.handle}
          avatar={row.avatarUrl}
        />
      )
    },
    {
      prop: 'state',
      label: '处理结果',
      minWidth: 165,
      formatter: (row) => (
        <ElTag type={tone(row.state)}>{dictionaryLabel('fishingDecision', row.state)}</ElTag>
      )
    },
    {
      prop: 'created_at',
      label: '操作时间',
      width: 180,
      formatter: (row) => displayTime(row.created_at)
    }
  ]
</script>
