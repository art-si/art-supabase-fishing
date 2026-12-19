import type { AppRouteRecord } from '@/types/router'
import { sectionPath, sections, workspaceFor, workspaces } from './catalog'

export const HOME_PAGE_PATH = '/overview'

type MenuComponent = '/index/index' | `/fishing/${string}`
type MenuScope = 'staff' | 'owner' | 'moderator'

export interface ConsoleMenu {
  id: string
  parentId: string | null
  name: string
  path: string
  component: MenuComponent
  canonicalPath?: string
  routeEditable?: boolean
  viewOptions?: string[]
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
> & { reason: string; request_id: string; path?: string; component?: string }

const legacyLinks = new Set([
  '/community',
  '/waters',
  '/system/settings',
  ...workspaces.flatMap(({ tabs }) => tabs.slice(1).map(sectionPath))
])

export function isPagePath(value: string) {
  return (
    value.length <= 128 &&
    /^\/[a-z]+(\/[a-z]+)*$/.test(value) &&
    !/^\/(auth|index|exception|outside|fishing|fishingmenu)(\/|$)/.test(value) &&
    !legacyLinks.has(value)
  )
}

function isView(value: unknown): value is `/fishing/${string}` {
  return typeof value === 'string' && /^\/fishing(\/[a-z]+)+$/.test(value)
}

// Old RPCs used one component for four pages. Always validate the business binding
// before translating an old component to its published view.
function decodeView(
  row: Record<string, unknown>,
  path: string,
  id: string,
  section: string | null
) {
  const canonical = row.canonicalPath ?? path
  const folder = row.component === '/index/index'
  if (typeof canonical !== 'string' || (folder && canonical !== path))
    throw new Error('INVALID_NAVIGATION')
  if (folder) return { component: '/index/index' as const, canonicalPath: path }
  if (!isPagePath(canonical) || !isPagePath(path) || (row.protected && path !== canonical))
    throw new Error('INVALID_NAVIGATION')
  const catalog = Object.hasOwn(sections, id)
  if (
    catalog &&
    (section !== id || canonical !== sectionPath(id) || (workspaceFor(id)?.id ?? id) !== id)
  )
    throw new Error('INVALID_NAVIGATION')
  if (
    ['users', 'menus', 'dictionaries', 'roles', 'security', 'history'].includes(id) &&
    (canonical !== '/system/' + id || section !== id)
  )
    throw new Error('INVALID_NAVIGATION')

  const target = '/fishing' + canonical
  const prior = catalog ? '/fishing/catalog' : id === 'menus' ? '/fishing/menu' : '/fishing/' + id
  const component =
    row.canonicalPath === undefined && row.component === prior ? target : row.component
  if (!isView(component) || (component !== target && component !== target + '/index'))
    throw new Error('INVALID_NAVIGATION')
  const options = row.viewOptions
  if (
    options !== undefined &&
    (!Array.isArray(options) || !options.every(isView) || !options.includes(component))
  )
    throw new Error('INVALID_NAVIGATION')
  return {
    component,
    canonicalPath: canonical,
    ...(row.routeEditable === true && !row.protected && Array.isArray(options)
      ? { routeEditable: true, viewOptions: options as string[] }
      : {})
  }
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
      ['Login', 'Account', 'FishingUserCenter', 'Exception500', 'Exception404'].includes(name) ||
      names.has(name) ||
      typeof path !== 'string' ||
      !/^\/[a-z]+(\/[a-z]+)*$/.test(path) ||
      /^\/(auth|404|500)(\/|$)/.test(path) ||
      paths.has(path) ||
      typeof component !== 'string' ||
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
      (component === '/index/index' &&
        (parentId !== null || section !== null || scope !== 'staff' || !enabled))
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
      ...decodeView(row, path, id, section),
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
      !locked &&
      /^dir[a-z]{2,30}$/.test(id) &&
      path === '/fishingmenu/' + id.slice(3) &&
      name === 'FishingDirectory_' + id.slice(3)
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
  const canonicalPaths = new Set(rows.map((row) => row.canonicalPath))
  if (
    canonicalPaths.size !== rows.length ||
    rows.some((row) => row.path !== row.canonicalPath && canonicalPaths.has(row.path)) ||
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
        (['/system/menus', '/system/dictionaries', '/system/roles', '/system/users'].includes(
          row.canonicalPath ?? ''
        ) ||
          row.section === 'users') &&
        row.scope !== 'owner'
    ) ||
    rows.some(
      (row) =>
        (row.canonicalPath === '/system/roles' || row.id === 'roles') &&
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
    if (!row.section || !Object.hasOwn(sections, row.section)) return true
    const section = row.section ?? ''
    return (workspaceFor(section)?.tabs ?? [section]).some((tab) => account.pages.includes(tab))
  })
  const parents = new Set(eligible.flatMap((row) => row.parentId ?? []))
  return eligible.filter((row) => row.component !== '/index/index' || parents.has(row.id))
}

const roleLabels = { staff: '全体管理人员', owner: '站点管理员', moderator: '审核员' }

/** The menu list, details, sorting and Pro router consume the same record. */
export function menuRecord(row: ConsoleMenu): AppRouteRecord {
  return {
    id: row.id,
    parentId: row.parentId,
    name: row.name,
    path: row.path,
    component: row.component,
    sort: row.sort,
    type: row.component === '/index/index' ? 'folder' : 'menu',
    version: row.version,
    updateTime: row.updatedAt ?? undefined,
    meta: {
      title: row.title,
      icon: row.icon,
      isHide: row.hidden,
      isEnable: row.enabled,
      canonicalPath: row.canonicalPath,
      fixedTab: row.id === 'overview',
      section: row.section,
      keepAlive: false,
      accessScope: roleLabels[row.scope],
      protected: row.protected,
      buttonPermissions: false
    }
  }
}
