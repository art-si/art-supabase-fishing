import { ElTag } from 'element-plus'
import type { ColumnOption } from '@/types'
import BusinessTableIdentityCell from '@/components/business/business-table-identity-cell/index.vue'
import { namesFor, waterTags, distanceLabel, fishingLabel } from '@fishing/api/public-facts'
import type { Row } from '@fishing/api/catalog'
import { dictionaryLabel } from '@fishing/api/dictionaries'

function tags(names: string[]) {
  return names.length ? (
    <div class="flex flex-wrap gap-1" title={names.join(' · ')}>
      {names.slice(0, 3).map((name) => (
        <ElTag size="small" type={name === '推荐' ? 'warning' : 'info'} key={name}>
          <span class="inline-block max-w-36 truncate align-middle">{name}</span>
        </ElTag>
      ))}
      {names.length > 3 && <span class="text-xs text-g-700">+{names.length - 3}</span>}
    </div>
  ) : (
    '—'
  )
}
export function extraColumns(
  section: string,
  located: boolean,
  compact: boolean
): ColumnOption<Row>[] {
  if (section === 'posts')
    return [
      {
        prop: 'features',
        label: compact ? '类型与钓法' : '主题与钓法',
        minWidth: 156,
        formatter: ({ facts: f, kind }) =>
          tags(
            [
              compact ? dictionaryLabel('postKind', kind) : '',
              namesFor('experienceTopic', f.kind),
              namesFor('fishSpecies', f.species),
              namesFor('fishingMethod', f.method)
            ].filter(Boolean)
          )
      },
      {
        prop: 'mediaCount',
        label: '照片与视频',
        minWidth: 110,
        formatter: ({ facts: f }) =>
          f.photos || f.videos ? (
            <div>
              {!!f.photos && <div>{f.photos} 张照片</div>}
              {!!f.videos && <div>{f.videos} 个视频</div>}
            </div>
          ) : (
            '纯文字'
          )
      },
      {
        prop: 'interaction',
        label: '互动',
        minWidth: 122,
        formatter: ({ facts: f }) => (f.likes ?? 0) + ' 赞 · ' + (f.comments ?? 0) + ' 评论'
      }
    ]
  if (section !== 'spots' && section !== 'leads') return []
  const result: ColumnOption<Row>[] = [
    {
      prop: 'rank',
      label: compact && located ? '排名与距离' : '人气排名',
      width: compact && located ? 116 : 92,
      formatter: ({ facts: f }) => (
        <div>
          {f.rank ? (
            <ElTag type={f.rank <= 3 ? 'warning' : 'info'} size="small">
              第 {f.rank} 名
            </ElTag>
          ) : compact && located ? (
            '未上榜'
          ) : (
            '—'
          )}
          {compact && located && (
            <div class="mt-1 text-xs text-g-700">{distanceLabel(f.distance)}</div>
          )}
        </div>
      )
    },
    {
      prop: 'waterTags',
      label: '钓位标签',
      minWidth: 142,
      formatter: ({ facts: f }) => tags(waterTags(f))
    },
    {
      prop: 'fishingStatus',
      label: '垂钓状态',
      minWidth: 108,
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
    },
    {
      prop: 'interactions',
      label: '互动',
      minWidth: 120,
      formatter: ({ facts: f }) => (f.likes ?? 0) + ' 赞 · ' + (f.comments ?? 0) + ' 讨论'
    }
  ]
  if (located && !compact)
    result.splice(1, 0, {
      prop: 'distance',
      label: '距我',
      minWidth: 114,
      formatter: ({ facts: f }) => distanceLabel(f.distance)
    })
  if (section === 'leads')
    result.push({
      prop: 'source',
      label: '来源',
      minWidth: compact ? 132 : 172,
      formatter: ({ facts: f }) => (
        <BusinessTableIdentityCell primary={f.source || '—'} secondary={f.observed} />
      )
    })
  return result
}
export function waterSummary(row: Row) {
  const f = row.facts
  return (
    [f.city, f.water && dictionaryLabel('waterType', f.water)].filter(Boolean).join(' · ') ||
    row.summary
  )
}
