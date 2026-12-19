<template>
  <ArtDialog ref="dialog" :confirm-disabled="!valid">
    <ArtForm v-model="form" :items="fields" label-position="top" root-class="p-0!" :span="24" />
    <ElAlert
      v-if="form.kind === 'page' && currentPage"
      class="mt-3"
      type="info"
      :closable="false"
      show-icon
    >
      <template #title>页面地址 {{ currentPage.path }} 保持不变，已有链接仍可访问。</template>
    </ElAlert>
    <ElAlert v-if="error" class="mt-3" :title="error" type="error" :closable="false" show-icon />
  </ArtDialog>
</template>

<script setup lang="ts">
  import { useAuth } from '@/hooks/core/useAuth'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { feedback } from '@fishing/api/client'
  import { createConsoleMenuDirectory, moveConsoleMenu } from '@fishing/api/navigation'
  import type { ConsoleMenu } from '@fishing/domain/navigation'

  const emit = defineEmits<{ saved: [message: string] }>()
  const user = useFishingUserStore()
  const { hasAuth } = useAuth()
  const dialog = ref<ArtDialogExpose>()
  const snapshot = shallowRef<readonly ConsoleMenu[]>([])
  const movingPageId = ref('')
  const rootValue = '__root__'
  const emptyForm = () => ({
    kind: 'directory' as 'directory' | 'page',
    title: '',
    slug: '',
    icon: 'ri:folder-3-line',
    sort: 10,
    pageId: '',
    destination: '',
    reason: ''
  })
  const form = ref(emptyForm())
  const error = ref('')
  let requestId = ''
  const enabled = computed(() => user.staff?.menuLifecycle === true)
  const canAdd = computed(() => enabled.value && hasAuth('menus:Add'))
  const canMove = computed(() => enabled.value && hasAuth('menus:Move'))
  const folders = computed(() =>
    snapshot.value.filter((row) => row.custom && row.component === '/index/index')
  )
  const pages = computed(() =>
    snapshot.value.filter(
      (row) => row.movable === true && (!movingPageId.value || row.id === movingPageId.value)
    )
  )
  const currentPage = computed(() => pages.value.find((row) => row.id === form.value.pageId))
  const destinations = computed(() => {
    const page = currentPage.value
    const options = folders.value.map((row) => ({ label: row.title, value: row.id }))
    if (page && movingPageId.value) {
      if (page.originalParentId === null) options.unshift({ label: '顶级菜单', value: rootValue })
      else if (page.originalParentId) {
        const original = snapshot.value.find((row) => row.id === page.originalParentId)
        if (original) options.unshift({ label: original.title, value: original.id })
      }
    }
    return options.filter((option) => option.value !== (page?.parentId ?? rootValue))
  })

  const fields = computed<FormItem[]>(() => [
    {
      key: 'kind',
      label: '菜单类型',
      type: 'radioGroup',
      hidden: !!movingPageId.value,
      options: [
        { label: '目录', value: 'directory' },
        {
          label: '挂载现有页面',
          value: 'page',
          disabled: !canMove.value || !folders.value.length || !pages.value.length
        }
      ]
    },
    {
      key: 'title',
      label: '菜单名称',
      type: 'input',
      hidden: form.value.kind !== 'directory',
      formItemProps: { required: true },
      props: { maxlength: 30, placeholder: '输入目录名称' }
    },
    {
      key: 'slug',
      label: '地址标识',
      type: 'input',
      hidden: form.value.kind !== 'directory',
      formItemProps: { required: true },
      props: { maxlength: 30, placeholder: '输入 2–30 位小写英文字母' }
    },
    {
      key: 'icon',
      label: '菜单图标',
      type: 'iconPicker',
      hidden: form.value.kind !== 'directory',
      formItemProps: { required: true },
      props: { title: '选择目录图标', clearable: false }
    },
    {
      key: 'sort',
      label: '显示顺序',
      type: 'number',
      hidden: form.value.kind !== 'directory',
      props: { min: 0, max: 9999, precision: 0 }
    },
    {
      key: 'pageId',
      label: '现有页面',
      type: 'select',
      hidden: form.value.kind !== 'page' || !!movingPageId.value,
      formItemProps: { required: true },
      options: pages.value.map((row) => ({ label: row.title + ' · ' + row.path, value: row.id }))
    },
    {
      key: 'destination',
      label: '目标目录',
      type: 'select',
      hidden: form.value.kind !== 'page',
      formItemProps: { required: true },
      options: destinations.value
    },
    {
      key: 'reason',
      label: '变更说明',
      type: 'textarea',
      formItemProps: { required: true },
      props: { maxlength: 500, rows: 2, placeholder: '填写菜单变更原因' }
    }
  ])

  const valid = computed(() => {
    const info = form.value
    if (!info.reason.trim()) return false
    if (info.kind === 'page')
      return (
        canMove.value &&
        !!currentPage.value &&
        destinations.value.some((item) => item.value === info.destination)
      )
    return (
      canAdd.value &&
      !!info.title.trim() &&
      /^[a-z]{2,30}$/.test(info.slug.trim()) &&
      /^ri:[a-z0-9-]{1,64}$/.test(info.icon.trim()) &&
      Number.isInteger(info.sort) &&
      info.sort >= 0 &&
      info.sort <= 9999
    )
  })

  watch(
    () => form.value.pageId,
    () => {
      form.value.destination = ''
    }
  )
  watch(
    form,
    () => {
      requestId = ''
      error.value = ''
    },
    { deep: true }
  )

  function open(rows: readonly ConsoleMenu[], page?: ConsoleMenu) {
    if (page ? !canMove.value || page.movable !== true : !canAdd.value) return
    snapshot.value = rows
    movingPageId.value = page?.id || ''
    const next = emptyForm()
    if (page) {
      next.kind = 'page'
      next.pageId = page.id
    } else {
      next.sort = Math.min(
        9999,
        Math.max(0, ...rows.filter((row) => row.parentId === null).map((row) => row.sort)) + 10
      )
    }
    form.value = next
    requestId = ''
    error.value = ''
    void dialog.value?.handleOpen(undefined, {
      title: page ? '移动菜单 · ' + page.title : '添加菜单',
      subtitle: page
        ? '只调整导航所属目录，不改变入口、访问权限或业务数据。'
        : '可添加顶级目录，或者将钓友集现有页面挂载到自定义目录。',
      size: 'sm',
      confirmText: '保存',
      onConfirm: save
    })
  }

  async function save() {
    if (!valid.value) return false
    const info = form.value
    try {
      requestId ||= crypto.randomUUID()
      const reason = info.reason.trim()
      if (info.kind === 'directory') {
        await createConsoleMenuDirectory({
          title: info.title.trim(),
          slug: info.slug.trim(),
          icon: info.icon.trim(),
          sort: info.sort,
          reason,
          request_id: requestId
        })
        emit('saved', '目录已添加')
      } else if (currentPage.value) {
        const { id, version, parentId } = currentPage.value
        const destination = info.destination === rootValue ? null : info.destination
        const versions = (parent: string | null) =>
          Object.fromEntries(
            snapshot.value
              .filter((row) => row.parentId === parent)
              .map((row) => [row.id, row.version])
          )
        await moveConsoleMenu({
          id,
          version,
          parent_id: destination,
          source_versions: versions(parentId),
          target_versions: versions(destination),
          reason,
          request_id: requestId
        })
        emit('saved', '菜单位置已更新')
      } else return false
      return true
    } catch (cause) {
      error.value = feedback(cause, '未能完成菜单修改，请刷新后重试。')
      return false
    }
  }

  defineExpose({ open })
</script>
