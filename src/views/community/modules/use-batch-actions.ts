import { useAuth } from '@/hooks/core/useAuth'
import type { ColumnOption } from '@/types'
import type { ArtTableQueryHeaderAction } from '@/components/core/tables/art-table-query/index.vue'
import {
  batchCommands,
  batchSection,
  canBatch,
  commandInfo,
  type BatchRow
} from '@fishing/domain/batch'
import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
import type BatchDialog from './batch-dialog.vue'

export function useBatchActions<T extends BatchRow>(section: string) {
  const dialog = ref<InstanceType<typeof BatchDialog>>()
  const { staff } = storeToRefs(useFishingUserStore())
  const { hasAuth } = useAuth()
  const permission = (section === 'water' ? 'reports' : section) + ':Manage'
  const keys = computed(() => {
    if (!staff.value || !hasAuth(permission)) return []
    const keys = batchCommands(section, staff.value.owner)
    const owner = staff.value.owner
    if (section === 'reports') return [...keys, ...batchCommands('water', owner)]
    if (section !== 'spots') return keys
    const extra = ['leads', 'discussions', 'zones', 'official'].filter((source) =>
      hasAuth(source + ':Manage')
    )
    return [...new Set([...keys, ...extra.flatMap((source) => batchCommands(source, owner))])]
  })
  const eligible = (row: T, key: (typeof keys.value)[number]) =>
    !!staff.value &&
    (section !== 'spots' || hasAuth(batchSection(section, row) + ':Manage')) &&
    canBatch(section, key, row, staff.value)
  const rows = (selected: unknown[]) =>
    selected.filter(
      (row): row is T =>
        !!row &&
        typeof row === 'object' &&
        'id' in row &&
        typeof row.id === 'string' &&
        (section === 'water' ? 'status' in row : 'state' in row)
    )
  const columns = computed<ColumnOption<T>[]>(() =>
    keys.value.length
      ? [
          {
            type: 'selection',
            width: 48,
            fixed: 'left',
            reserveSelection: true,
            selectable: (row: T) => keys.value.some((key) => eligible(row, key))
          }
        ]
      : []
  )
  const actions = computed<ArtTableQueryHeaderAction[]>(() =>
    keys.value.map((key) => {
      const info = commandInfo(section, key)
      return {
        key: 'batch-' + key,
        label: '批量' + info.title,
        icon: info.icon,
        permission,
        rowAction: false,
        selectionRequired: true,
        confirm: false,
        buttonProps: { type: key === 'delete' ? 'danger' : 'primary', plain: true },
        hidden: ({ selectedRows }) => !rows(selectedRows).some((row) => eligible(row, key)),
        onClick: ({ selectedRows }) => dialog.value?.handleOpen(key, rows(selectedRows))
      }
    })
  )
  return { batchDialog: dialog, selectionColumns: columns, selectionActions: actions }
}
