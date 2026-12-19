import { FishingError, isObject, rpc, str } from './client'

const menuIds = ['overview', 'posts', 'spots', 'system', 'history', 'security'] as const
export const reviewerChoices = ['posts', 'spots', 'history'] as const
type RoleMenuId = (typeof menuIds)[number]
export type ReviewerChoice = (typeof reviewerChoices)[number]

export interface RoleMenu {
  id: RoleMenuId
  title: string
  path: string
  parentId: 'system' | null
  version: number
  mandatory: boolean
  enabled: boolean
}

interface RolesSnapshot {
  canAssign: boolean
  supportsCustomReviewerRoles: boolean
  menuCatalog: RoleMenu[]
  reviewerMenuIds: ReviewerChoice[]
  reviewerVersion: number
}

export function isReviewerChoice(id: unknown): id is ReviewerChoice {
  return reviewerChoices.some((key) => id === key)
}

function validMenuId(id: unknown): id is RoleMenuId {
  return menuIds.some((key) => key === id)
}

const invalid = () => new FishingError('role_data', '角色权限数据不完整，请刷新后重试。')

export async function readConsoleRoles(signal?: AbortSignal): Promise<RolesSnapshot> {
  const data = await rpc('fishing_console_roles', 'list', {}, signal)
  if (
    !isObject(data) ||
    !Array.isArray(data.menuCatalog) ||
    data.menuCatalog.length !== menuIds.length ||
    typeof data.canAssign !== 'boolean' ||
    !Array.isArray(data.reviewerMenuIds) ||
    !data.reviewerMenuIds.every(isReviewerChoice) ||
    new Set(data.reviewerMenuIds).size !== data.reviewerMenuIds.length ||
    typeof data.reviewerVersion !== 'number' ||
    !Number.isSafeInteger(data.reviewerVersion) ||
    data.reviewerVersion < 1
  )
    throw invalid()
  const catalog = data.menuCatalog.map((entry: unknown): RoleMenu => {
    if (
      !isObject(entry) ||
      !validMenuId(entry.id) ||
      typeof entry.title !== 'string' ||
      typeof entry.path !== 'string' ||
      (entry.parentId !== null && entry.parentId !== 'system') ||
      typeof entry.version !== 'number' ||
      !Number.isSafeInteger(entry.version) ||
      entry.version < 1 ||
      typeof entry.enabled !== 'boolean' ||
      entry.mandatory !== (entry.id === 'overview' || entry.id === 'security')
    )
      throw invalid()
    return {
      id: entry.id,
      title: entry.title,
      path: entry.path,
      parentId: entry.parentId,
      version: entry.version,
      enabled: entry.enabled,
      mandatory: entry.mandatory
    }
  })
  if (new Set(catalog.map((menu) => menu.id)).size !== menuIds.length) throw invalid()
  return {
    canAssign: data.canAssign,
    supportsCustomReviewerRoles: data.supportsCustomReviewerRoles === true,
    menuCatalog: catalog,
    reviewerMenuIds: data.reviewerMenuIds,
    reviewerVersion: data.reviewerVersion
  }
}

export async function assignReviewerMenu(input: {
  snapshot: RolesSnapshot
  menuIds: ReviewerChoice[]
  reason: string
  requestId: string
}) {
  const result = await rpc('fishing_console_roles', 'assign', {
    role: 'reviewer',
    version: input.snapshot.reviewerVersion,
    menuCatalog: input.snapshot.menuCatalog,
    menuIds: input.menuIds,
    reason: input.reason,
    request_id: input.requestId
  })
  if (!isObject(result) || result.ok !== true)
    throw new FishingError('role_write', '未能确认授权已保存，请刷新后核对。')
}

export interface CustomReviewerRole {
  id: string
  name: string
  menuIds: ReviewerChoice[]
  version: number
  members: string[]
}

export type CustomRoleChange =
  | { action: 'custom_create'; name: string; menuIds: ReviewerChoice[] }
  | {
      action: 'custom_update'
      id: string
      name: string
      menuIds: ReviewerChoice[]
      version: number
    }
  | { action: 'custom_members'; id: string; members: string[]; version: number }
  | { action: 'custom_delete'; id: string; version: number }

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
}

export async function readCustomReviewerRoles(signal?: AbortSignal, memberRoleId?: string) {
  const data = await rpc(
    'fishing_console_roles',
    'custom_list',
    memberRoleId ? { memberRoleId } : {},
    signal
  )
  if (
    !isObject(data) ||
    !Array.isArray(data.roles) ||
    !Array.isArray(data.eligibleModeratorIds) ||
    !data.eligibleModeratorIds.every(isUuid)
  )
    throw invalid()
  const roles = data.roles.map((entry: unknown): CustomReviewerRole => {
    if (
      !isObject(entry) ||
      !isUuid(entry.id) ||
      typeof entry.name !== 'string' ||
      typeof entry.version !== 'number' ||
      !Number.isSafeInteger(entry.version) ||
      entry.version < 1 ||
      !Array.isArray(entry.menuIds) ||
      !entry.menuIds.every(isReviewerChoice) ||
      !Array.isArray(entry.members) ||
      !entry.members.every(isUuid)
    )
      throw invalid()
    return {
      id: entry.id,
      name: entry.name,
      version: entry.version,
      menuIds: entry.menuIds,
      members: entry.members
    }
  })
  const profiles = isObject(data.moderatorProfiles) ? data.moderatorProfiles : {}
  function moderatorProfile(id: string) {
    const profile = profiles[id]
    if (!isObject(profile)) return
    return {
      nickname: str(profile.nickname),
      handle: str(profile.handle),
      avatarPath: isObject(profile.avatar) ? str(profile.avatar.path) : ''
    }
  }
  return { roles, eligibleModeratorIds: data.eligibleModeratorIds, moderatorProfile }
}

export async function changeCustomReviewerRole(
  input: CustomRoleChange & { reason: string; request_id: string }
) {
  const { action, ...payload } = input
  const data = await rpc('fishing_console_roles', action, payload)
  if (!isObject(data) || data.ok !== true)
    throw new FishingError('role_write', '未能确认角色已保存，请刷新后核对。')
}
