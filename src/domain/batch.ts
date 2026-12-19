import type { Row, Review } from '@fishing/api/catalog'
import type { WaterCase } from '@fishing/api/water-cases'
import { decisions, label, rowSection } from './catalog'

export type BatchRow = Row | WaterCase
export interface BatchActor {
  id: string
  owner: boolean
  postComments: boolean
}

const commands = {
  approve: ['通过并发布', 'ri:checkbox-circle-line'],
  rejected: ['退回', 'ri:arrow-go-back-line'],
  hidden: ['隐藏', 'ri:eye-off-line'],
  restore: ['恢复发布', 'ri:eye-line'],
  withdraw: ['撤下线索', 'ri:arrow-down-circle-line'],
  recheck: ['送回核验', 'ri:refresh-line'],
  hide: ['隐藏并结案', 'ri:eye-off-line'],
  dismiss: ['驳回举报', 'ri:checkbox-circle-line'],
  unavailable: ['按不可用结案', 'ri:forbid-line'],
  actioned: ['标记已处理', 'ri:checkbox-circle-line'],
  dismissed: ['不采取措施', 'ri:close-circle-line'],
  mute1: [label('mute1'), 'ri:chat-off-line'],
  mute7: [label('mute7'), 'ri:chat-off-line'],
  mute30: [label('mute30'), 'ri:chat-off-line'],
  unmute: [label('unmute'), 'ri:chat-check-line'],
  delete: ['删除', 'ri:delete-bin-line']
}
export type BatchCommand = keyof typeof commands
export const commandInfo = (section: string, key: BatchCommand) => ({
  title: section === 'official' && key === 'hidden' ? '撤下公告' : commands[key][0],
  icon: commands[key][1]
})

const groups: Record<string, BatchCommand[]> = {
  reports: ['hide', 'dismiss', 'unavailable'],
  water: ['actioned', 'dismissed'],
  users: ['mute1', 'mute7', 'mute30', 'unmute'],
  leads: ['withdraw', 'recheck'],
  official: ['hidden', 'restore'],
  updates: ['approve', 'rejected'],
  zones: ['approve', 'rejected', 'hidden']
}
const shared = ['posts', 'spots', 'comments', 'discussions']
export const editableSections = [...shared, 'reports', 'leads', 'official', 'updates', 'zones']
export function batchCommands(section: string, owner: boolean): BatchCommand[] {
  if (section === 'water') return groups.water
  if (section === 'users') return owner ? groups.users : []
  if (!editableSections.includes(section) || (!owner && ['official', 'leads'].includes(section)))
    return []
  const options: BatchCommand[] = groups[section] ?? ['approve', 'rejected', 'hidden', 'restore']
  return owner ? [...options, 'delete'] : options
}

export function batchSection(section: string, row: BatchRow) {
  if (section === 'reports' && 'state' in row && row.waterCase) return 'water'
  return 'state' in row ? rowSection(section, row.kind) : section
}

export function decisionCode(key: BatchCommand) {
  return key === 'approve' || key === 'restore' ? 'published' : key
}

/** The list can rule rows out. The current detail and the write RPC remain authoritative. */
export function canBatch(
  page: string,
  key: BatchCommand,
  row: BatchRow,
  actor: BatchActor,
  detail?: Review
): boolean {
  const section = batchSection(page, row)
  if (section === 'water' && 'state' in row && row.waterCase)
    return canBatch('water', key, row.waterCase, actor, detail)
  if (!batchCommands(section, actor.owner).includes(key)) return false
  if (!('state' in row)) return section === 'water' && !row.self && row.status === 'pending'
  if (key === 'delete') return actor.owner
  if (row.reviewPhase === 'automatic' || detail?.reviewPhase === 'automatic') return false
  if (row.own || row.id === actor.id || detail?.self) return false
  if (
    section === 'users' &&
    (row.role === 'owner' || row.state === 'owner' || row.role === 'moderator')
  )
    return false
  if (section === 'comments' && row.state === 'hidden' && !actor.postComments) return false
  if (section === 'reports' && !detail) return row.state === 'pending'
  if (key === 'approve' && row.state !== 'pending') return false
  if (key === 'restore' && !['hidden', 'rejected'].includes(row.state)) return false
  return decisions(section, row.state, actor.owner, false, detail?.report).some(
    (d) => d.code === decisionCode(key)
  )
}
