<template>
  <ArtDialog ref="dialog" :confirm-disabled="!valid">
    <ElAlert
      title="同级菜单排序"
      description="可拖动节点或使用上下移按钮。保存时会一起校验和更新同级节点，不会改变菜单父级或权限。"
      type="info"
      :closable="false"
      show-icon
    />
    <ArtForm
      v-model="form"
      class="mt-4"
      label-position="top"
      root-class="p-0!"
      :span="24"
      :items="fields"
    />
    <ElTree
      v-if="treeRows.length"
      aria-label="同级菜单顺序"
      class="fishing-menu-sort-tree"
      :data="treeRows"
      :props="{ label: 'title' }"
      node-key="id"
      draggable
      :allow-drop="allowDrop"
      @node-drop="drop"
    >
      <template #default="{ data }">
        <div class="flex min-w-0 flex-1 items-center justify-between gap-2">
          <BusinessTableIdentityCell
            :primary="data.title"
            :secondary="data.name"
            :icon="data.icon"
            :icon-tone="data.component === '/index/index' ? 'warning' : 'primary'"
          />
          <BusinessTableRowActions>
            <ArtButtonTable
              :label="'上移' + data.title"
              icon="ri:arrow-up-s-line"
              permission="menus:Sort"
              :disabled="orderedIds[0] === data.id"
              @click="move(data.id, -1)"
            />
            <ArtButtonTable
              :label="'下移' + data.title"
              icon="ri:arrow-down-s-line"
              permission="menus:Sort"
              :disabled="orderedIds.at(-1) === data.id"
              @click="move(data.id, 1)"
            />
          </BusinessTableRowActions>
        </div>
      </template>
    </ElTree>
    <ArtEmptyState
      v-else
      title="暂无可以排序的同级菜单"
      description="同一层至少有两项才能排序，可以切换到其他目录。"
      size="compact"
    />
    <ElAlert v-if="error" class="mt-3" :title="error" type="error" :closable="false" show-icon />
  </ArtDialog>
</template>

<script setup lang="ts">
  import type { ElTree, NodeDropType } from 'element-plus'
  import { useAuth } from '@/hooks/core/useAuth'
  import BusinessTableIdentityCell from '@/components/business/business-table-identity-cell/index.vue'
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { feedback } from '@fishing/api/client'
  import { reorderConsoleMenus } from '@fishing/api/navigation'
  import type { ConsoleMenu } from '@fishing/domain/navigation'

  const emit = defineEmits<{ saved: [] }>()
  const user = useFishingUserStore()
  const { hasAuth } = useAuth()
  const dialog = ref<ArtDialogExpose>()
  const rows = shallowRef<readonly ConsoleMenu[]>([])
  const rootGroup = '__root__'
  const form = ref({ parent: '', reason: '' })
  const orderedIds = ref<string[]>([])
  const error = ref('')
  const canSort = computed(() => user.staff?.menuOrdering === true && hasAuth('menus:Sort'))

  function childrenOf(parent: string) {
    return rows.value.filter((row) => (row.parentId ?? rootGroup) === parent)
  }

  const groups = computed(() =>
    [
      { label: '顶级菜单', value: rootGroup },
      ...rows.value
        .filter((row) => row.component === '/index/index')
        .map((row) => ({ label: row.title, value: row.id }))
    ].filter(({ value }) => childrenOf(value).length > 1)
  )

  const siblings = computed(() => childrenOf(form.value.parent))
  const rowById = computed(() => new Map(siblings.value.map((row) => [row.id, row])))
  const treeRows = computed(() =>
    orderedIds.value.flatMap((id) => {
      const row = rowById.value.get(id)
      return row
        ? [{ id, title: row.title, name: row.name, icon: row.icon, component: row.component }]
        : []
    })
  )
  const dirty = computed(() =>
    orderedIds.value.some((id, index) => id !== siblings.value[index]?.id)
  )
  const valid = computed(() => canSort.value && dirty.value && !!form.value.reason.trim())
  const fields = computed<FormItem[]>(() => [
    {
      key: 'parent',
      label: '同级目录',
      type: 'select',
      options: groups.value,
      props: { disabled: dirty.value, clearable: false }
    },
    {
      key: 'reason',
      label: '变更说明',
      type: 'textarea',
      formItemProps: { required: true },
      props: { maxlength: 500, rows: 2, placeholder: '填写排序变更原因' }
    }
  ])

  watch(
    () => form.value.parent,
    () => {
      orderedIds.value = siblings.value.map((row) => row.id)
    }
  )

  let requestId = ''
  watch([orderedIds, () => form.value.reason], () => {
    requestId = ''
    error.value = ''
  })

  function move(id: string, offset: number) {
    if (!canSort.value) return
    const previous = orderedIds.value.indexOf(id)
    const next = previous + offset
    if (previous < 0 || next < 0 || next >= orderedIds.value.length) return
    const ids = [...orderedIds.value]
    ids.splice(previous, 1)
    ids.splice(next, 0, id)
    orderedIds.value = ids
  }

  type AllowDrop = NonNullable<InstanceType<typeof ElTree>['$props']['allowDrop']>
  const allowDrop: AllowDrop = (_dragging, _target, position) =>
    canSort.value && position !== 'inner'

  type MenuTreeNode = Parameters<AllowDrop>[0]
  function drop(dragging: MenuTreeNode, target: MenuTreeNode, position: NodeDropType) {
    if (!canSort.value || (position !== 'before' && position !== 'after')) return
    const id = dragging.data.id
    const targetId = target.data.id
    if (typeof id !== 'string' || typeof targetId !== 'string') return
    const ids = orderedIds.value.filter((value) => value !== id)
    const index = ids.indexOf(targetId)
    if (index < 0) return
    ids.splice(index + (position === 'after' ? 1 : 0), 0, id)
    orderedIds.value = ids
  }

  function open(allRows: readonly ConsoleMenu[]) {
    if (!canSort.value) return
    rows.value = allRows
    form.value = { parent: groups.value[0]?.value ?? '', reason: '' }
    orderedIds.value = siblings.value.map((row) => row.id)
    requestId = ''
    error.value = ''
    void dialog.value?.handleOpen(undefined, {
      title: '树形排序',
      size: 'lg',
      confirmText: '保存顺序',
      onConfirm: save
    })
  }

  async function save() {
    if (!valid.value) return false
    try {
      requestId ||= crypto.randomUUID()
      await reorderConsoleMenus({
        ids: orderedIds.value,
        versions: Object.fromEntries(siblings.value.map((row) => [row.id, row.version])),
        reason: form.value.reason.trim(),
        request_id: requestId
      })
      emit('saved')
      return true
    } catch (cause) {
      error.value = feedback(cause, '菜单未能排序，请退出弹窗并刷新后重试。')
      return false
    }
  }

  defineExpose({ open })
</script>

<style scoped lang="scss">
  .fishing-menu-sort-tree {
    --el-tree-node-content-height: 54px;

    :deep(.el-tree-node__content) {
      padding-inline-end: 10px;
    }
  }
</style>
