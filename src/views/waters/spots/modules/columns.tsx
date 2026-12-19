import { ElTag } from 'element-plus'
import type { ColumnOption } from '@/types'
import BusinessTableIdentityCell from '@/components/business/business-table-identity-cell/index.vue'
import { waterTags, distanceLabel, fishingLabel } from '@fishing/api/public-facts'
import type { Row } from '@fishing/api/catalog'
import { dictionaryLabel } from '@fishing/api/dictionaries'

import { rowSection, sections } from '@fishing/domain/catalog'
import { tags } from '@fishing/views/community/modules/extra-columns'

export function spotColumns(
  section: string,
  locationFallback: string,
  compact: boolean,
  reference: boolean
): ColumnOption<Row>[] {
  if (section !== 'spots' && section !== 'leads') return []
  const result: ColumnOption<Row>[] = [
    {
      prop: 'distance',
      label: reference ? '距参考点' : '距我',
      width: compact ? 102 : 126,
      formatter: ({ facts: f }) =>
        f.distance === undefined ? (
          <span class="text-g-600">{locationFallback}</span>
        ) : (
          <span class="tabular-nums">{distanceLabel(f.distance)}</span>
        )
    },
    {
      prop: 'waterTags',
      label: '人气与标签',
      minWidth: compact ? 122 : 190,
      formatter: ({ facts: f }) => (
        <div class="flex flex-wrap items-center gap-1">
          {!!f.rank && (
            <ElTag type={f.rank <= 3 ? 'warning' : 'info'} size="small">
              第 {f.rank} 名
            </ElTag>
          )}
          {tags(waterTags(f), !!f.rank)}
        </div>
      )
    },
    {
      prop: 'fishingStatus',
      label: '垂钓状态',
      minWidth: compact ? 96 : 108,
      formatter: ({ facts: f }) => (
        <div>
          <ElTag
            type={
              f.status === 'prohibited' ? 'danger' : f.status === 'allowed' ? 'success' : 'info'
            }
          >
            {fishingLabel(f)}
          </ElTag>
          <div class="mt-1 text-xs text-g-700">
            {['open', 'prohibited'].includes(f.feedback)
              ? '钓友反馈'
              : f.recorded
                ? '发布者标注'
                : '暂无反馈'}
          </div>
        </div>
      )
    }
  ]
  if (section === 'leads')
    result.push({
      prop: 'source',
      label: '来源',
      minWidth: compact ? 132 : 172,
      formatter: ({ facts: f }) => (
        <BusinessTableIdentityCell primary={f.source || '—'} secondary={f.observed} />
      )
    })
  if (section !== 'spots') return result
  return result.map((column) => {
    const format = column.formatter
    return {
      ...column,
      formatter: (row: Row, ...args) =>
        ['spots', 'leads'].includes(rowSection(section, row.kind)) ? format?.(row, ...args) : '—'
    }
  })
}
export function waterSummary(row: Row) {
  const f = row.facts
  const section = rowSection('spots', row.kind)
  if (section !== 'spots' && section !== 'leads')
    return [sections[section].title, section === 'official' ? '' : row.summary]
      .filter(Boolean)
      .join(' · ')
  return (
    [
      row.kind === 'lead' ? '钓位线索' : '共享钓位',
      f.city,
      f.water && dictionaryLabel('waterType', f.water)
    ]
      .filter(Boolean)
      .join(' · ') || row.summary
  )
}
