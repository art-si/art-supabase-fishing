import type { ColumnOption } from '@/types'
import { namesFor } from '@fishing/api/public-facts'
import type { Row } from '@fishing/api/catalog'
import { dictionaryLabel } from '@fishing/api/dictionaries'
import { tags } from '@fishing/views/community/modules/extra-columns'

export function postColumns(
  section: string,
  _locationFallback: string,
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
      }
    ]

  return []
}
