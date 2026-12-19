import { workspaceFor } from './catalog'

export const HOME_PAGE_PATH = '/overview'

const components = [
  '/index/index',
  '/fishing/overview',
  '/fishing/catalog',
  '/fishing/dictionaries',
  '/fishing/security',
  '/fishing/menu',
  '/fishing/roles'
] as const

type MenuComponent = (typeof components)[number]
type MenuScope = 'staff' | 'owner' | 'moderator'

export interface ConsoleMenu {
  id: string
  parentId: string | null
  name: string
  path: string
  component: MenuComponent
  section: string | null
  scope: MenuScope
  title: string
  icon: string
  sort: number
  enabled: boolean
  hidden: boolean
  protected: boolean
  version: number
  updatedAt?: string | null
  custom?: boolean
  movable?: boolean
  originalParentId?: string | null
}

export interface MenuReorder {
  ids: string[]
  versions: Record<string, number>
  reason: string
  request_id: string
}

export type MenuEdit = Pick<
  ConsoleMenu,
  'id' | 'version' | 'title' | 'icon' | 'sort' | 'enabled' | 'hidden'
> & { reason: string; request_id: string }

function isMenuComponent(component: string): component is MenuComponent {
  return components.some((allowed) => allowed === component)
}

export function decodeConsoleMenus(data: unknown): ConsoleMenu[] {
  if (!Array.isArray(data)) throw new Error('INVALID_NAVIGATION')
  const ids = new Set<string>(),
    names = new Set<string>(),
    paths = new Set<string>()
  const rows: ConsoleMenu[] = data.map((value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('INVALID_NAVIGATION')
    }
    const row = value as Record<string, unknown>
    const {
      id,
      parentId,
      name,
      path,
      component,
      section,
      scope,
      title,
      icon,
      sort,
      enabled,
      hidden,
      version
    } = row
    const locked = row.protected
    if (
      typeof id !== 'string' ||
      !/^[a-z]+$/.test(id) ||
      ids.has(id) ||
      (parentId !== null && (typeof parentId !== 'string' || !/^[a-z]+$/.test(parentId))) ||
      typeof name !== 'string' ||
      !/^[A-Za-z][A-Za-z_]*$/.test(name) ||
      ['Login', 'Account', 'Exception500', 'Exception404'].includes(name) ||
      names.has(name) ||
      typeof path !== 'string' ||
      !/^\/[a-z]+(\/[a-z]+)*$/.test(path) ||
      /^\/(auth|404|500)(\/|$)/.test(path) ||
      paths.has(path) ||
      typeof component !== 'string' ||
      !isMenuComponent(component) ||
      (section !== null && (typeof section !== 'string' || !/^[a-z]+$/.test(section))) ||
      (scope !== 'staff' && scope !== 'owner' && scope !== 'moderator') ||
      typeof title !== 'string' ||
      !title.trim() ||
      Array.from(title).length > 30 ||
      typeof icon !== 'string' ||
      !/^ri:[a-z0-9-]{1,64}$/.test(icon) ||
      typeof sort !== 'number' ||
      !Number.isInteger(sort) ||
      sort < 0 ||
      sort > 9999 ||
      typeof enabled !== 'boolean' ||
      typeof hidden !== 'boolean' ||
      typeof locked !== 'boolean' ||
      typeof version !== 'number' ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      (locked && (!enabled || hidden)) ||
      (component === '/index/index' && parentId !== null)
    )
      throw new Error('INVALID_NAVIGATION')
    ids.add(id)
    names.add(name)
    paths.add(path)
    return {
      id,
      parentId,
      name,
      path,
      component,
      section,
      scope,
      title,
      icon,
      sort,
      enabled,
      hidden,
      protected: locked,
      ...(row.custom === true &&
      component === '/index/index' &&
      locked &&
      /^\/fishingmenu\/[a-z]+$/.test(path)
        ? { custom: true }
        : {}),
      ...(row.movable === true &&
      component !== '/index/index' &&
      (row.originalParentId === null ||
        (typeof row.originalParentId === 'string' && /^[a-z]+$/.test(row.originalParentId)))
        ? { movable: true, originalParentId: row.originalParentId }
        : {}),
      ...(typeof row.updatedAt === 'string' && Number.isFinite(Date.parse(row.updatedAt))
        ? { updatedAt: row.updatedAt }
        : {}),
      version
    }
  })
  const folders = new Set(
    rows.filter((row) => row.component === '/index/index').map((row) => row.id)
  )
  if (
    rows.some((row) => row.parentId !== null && !folders.has(row.parentId)) ||
    !rows.some(
      (row) =>
        row.id === 'overview' &&
        row.path === HOME_PAGE_PATH &&
        row.component === '/fishing/overview' &&
        row.scope === 'staff' &&
        row.protected
    ) ||
    rows.some(
      (row) =>
        (row.component === '/fishing/menu' ||
          row.component === '/fishing/dictionaries' ||
          row.component === '/fishing/roles' ||
          row.section === 'users') &&
        row.scope !== 'owner'
    ) ||
    rows.some(
      (row) =>
        row.component === '/fishing/roles' &&
        (row.id !== 'roles' ||
          row.name !== 'FishingRoles' ||
          row.path !== '/system/roles' ||
          !row.protected)
    )
  )
    throw new Error('INVALID_NAVIGATION')
  return rows.sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id))
}

export function activeMenuRows(rows: ConsoleMenu[], account: { owner: boolean; pages: string[] }) {
  const eligible = rows.filter((row) => {
    if (!row.enabled || (row.scope !== 'staff' && account.owner !== (row.scope === 'owner')))
      return false
    if (row.component !== '/fishing/catalog') return true
    const section = row.section ?? ''
    return (workspaceFor(section)?.tabs ?? [section]).some((tab) => account.pages.includes(tab))
  })
  const parents = new Set(eligible.flatMap((row) => row.parentId ?? []))
  return eligible.filter((row) => row.component !== '/index/index' || parents.has(row.id))
}
