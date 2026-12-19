import type { Row } from './catalog'
import { rpc, FishingError, isObject, str } from './client'
export const labels: Record<string, [string, number, number]> = {
  title: ['动态标题', 0, 60],
  body: ['正文', 0, 2000],
  report_reason: ['举报说明', 1, 500],
  resolution: ['处理结果', 1, 500],
  name: ['钓位名称', 1, 60],
  description: ['钓位介绍', 0, 1000],
  species: ['常见鱼种', 0, 60],
  fishing_status: ['垂钓状态', 1, 20],
  water_type: ['水域类型', 1, 30],
  fee_note: ['费用说明', 0, 200],
  zone_title: ['提醒标题', 2, 80],
  zone_description: ['提醒说明', 10, 1000],
  notice_title: ['公告标题', 2, 160],
  notice_description: ['公告说明', 10, 3000],
  display_name: ['线索显示名称', 1, 120],
  setting: ['环境说明', 0, 500]
}

export async function contentForm(section: string, row: Row) {
  const data = await rpc('fishing_admin', 'content_form', {
    section,
    id: row.id
  })
  if (
    !isObject(data) ||
    data.id !== row.id ||
    data.section !== section ||
    !str(data.token) ||
    data.status !== row.state ||
    data.kind !== row.kind ||
    !isObject(data.fields) ||
    !Object.keys(data.fields).length ||
    Object.entries(data.fields).some(([k, v]) => !Object.hasOwn(labels, k) || typeof v !== 'string')
  ) {
    throw new FishingError('REVIEW_CONFLICT', '')
  }
  const fields = data.fields as Record<string, string>
  const subject =
    fields.name ||
    fields.title ||
    fields.zone_title ||
    fields.notice_title ||
    fields.display_name ||
    fields.report_reason ||
    fields.body ||
    row.title
  return { data, fields, subject, token: str(data.token) }
}

export async function deleteContent(
  section: string,
  id: string,
  token: string,
  reason: string,
  requestId: string
) {
  const result = await rpc('fishing_admin', 'delete_content', {
    section,
    id,
    token,
    request_id: requestId,
    confirmation: '删除',
    reason
  })
  if (!isObject(result) || result.ok !== true)
    throw new FishingError('contract', '删除结果无法确认，请核对列表。')
}
