import { hasPublishedView } from '@fishing/router/views'
import { feedback, FishingError, isObject, rpc } from './client'
import {
  decodeConsoleMenus,
  type ConsoleMenu,
  type MenuEdit,
  type MenuReorder
} from '@fishing/domain/navigation'

export async function readConsoleMenus(
  manage = false,
  signal?: AbortSignal
): Promise<ConsoleMenu[]> {
  try {
    const rows = decodeConsoleMenus(
      await rpc(
        'fishing_console_menus',
        manage ? 'manage' : 'navigation',
        { supportsRoleManagement: true, supportsRouteEditing: true, supportsReportMenu: true },
        signal
      )
    )
    for (const row of rows) {
      if (row.component !== '/index/index' && !hasPublishedView(row.component))
        throw new Error('INVALID_NAVIGATION')
      if (row.viewOptions) row.viewOptions = row.viewOptions.filter(hasPublishedView)
    }
    return rows
  } catch (cause) {
    throw new FishingError('navigation', feedback(cause, '菜单配置未能加载，请稍后重试。'))
  }
}

export async function saveConsoleMenu(input: MenuEdit) {
  const result = await rpc('fishing_console_menus', 'save', input)
  if (!isObject(result) || result.ok !== true)
    throw new FishingError('navigation', '未能确认菜单保存，请刷新后核对。')
}

export async function reorderConsoleMenus(input: MenuReorder) {
  const result = await rpc('fishing_console_menus', 'reorder', { ...input })
  if (!isObject(result) || result.ok !== true)
    throw new FishingError('navigation', '未能确认排序保存，请刷新后核对。')
}

type MenuChange = { reason: string; request_id: string }
type DirectoryInput = MenuChange & { title: string; slug: string; icon: string; sort: number }
type MenuRowChange = MenuChange & { id: string; version: number }
type MenuMove = MenuRowChange & {
  parent_id: string | null
  source_versions: Record<string, number>
  target_versions: Record<string, number>
}

async function changeMenuStructure(
  action: 'create_directory' | 'move' | 'delete',
  input: DirectoryInput | MenuMove | MenuRowChange
) {
  const result = await rpc('fishing_console_menus', action, { ...input })
  if (!isObject(result) || result.ok !== true)
    throw new FishingError('navigation', '未能确认菜单变更，请刷新后核对。')
  return result
}

export const createConsoleMenuDirectory = (input: DirectoryInput) =>
  changeMenuStructure('create_directory', input)
export const moveConsoleMenu = (input: MenuMove) => changeMenuStructure('move', input)
export const deleteConsoleMenu = (input: MenuRowChange) => changeMenuStructure('delete', input)
