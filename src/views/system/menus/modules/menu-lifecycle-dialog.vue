<template>
  <MenuEditor
    ref="dialog"
    v-model="form"
    :type="form.kind === 'directory' ? 'folder' : 'menu'"
    :submit="save"
    :fields="fields"
    :error="error"
    :valid="valid"
    :hint="
      form.kind === 'page'
        ? currentPage
          ? '页面地址 ' + currentPage.path + ' 保持不变，已有链接仍可访问。'
          : '选择已有页面与目标目录，保留原页面地址与访问权限。'
        : undefined
    "
  />
</template>
<script setup lang="ts">
  import { requiredText } from '@fishing/domain/form-validation'
  import { useAuth } from '@/hooks/core/useAuth'
  import { MenuEditor, createMenuFields } from '@/management'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { feedback } from '@fishing/api/client'
  import { createConsoleMenuDirectory, moveConsoleMenu } from '@fishing/api/navigation'
  import type { ConsoleMenu } from '@fishing/domain/navigation'

  const emit = defineEmits<{ saved: [message: string] }>()
  const user = useFishingUserStore()
  const { hasAuth } = useAuth()
  const dialog = ref<InstanceType<typeof MenuEditor>>()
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
    path: '',
    component: '',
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

  const fields = computed<FormItem[]>(() => {
    const directory = form.value.kind === 'directory'
    const common = createMenuFields(directory ? 'folder' : 'menu', {
      route: { readonly: true },
      types: [
        { label: '目录', value: 'directory' },
        {
          label: '挂载现有页面',
          value: 'page',
          disabled: !canMove.value || !folders.value.length || !pages.value.length
        }
      ],
      titlePlaceholder: '输入目录名称',
      titleMaxLength: 30,
      iconRequired: true,
      sort: { min: 0, max: 9999, precision: 0 }
    })
    return [
      { ...common.type, key: 'kind', hidden: !!movingPageId.value },
      { ...common.title, hidden: !directory },
      {
        key: 'slug',
        label: '地址标识',
        type: 'input',
        hidden: !directory,
        formItemProps: requiredText('请填写地址标识'),
        props: { maxlength: 30, placeholder: '输入 2–30 位小写英文字母' }
      },
      { ...common.icon, hidden: !directory },
      { ...common.sort, hidden: !directory },
      {
        key: 'pageId',
        label: '现有页面',
        type: 'select',
        hidden: directory || !!movingPageId.value,
        formItemProps: requiredText('请选择现有页面'),
        options: pages.value.map((row) => ({ label: row.title + ' · ' + row.path, value: row.id }))
      },
      {
        key: 'destination',
        label: '目标目录',
        type: 'select',
        hidden: directory,
        span: movingPageId.value ? 24 : undefined,
        formItemProps: requiredText('请选择目标目录'),
        options: destinations.value
      },
      ...common.definition.filter(({ key }) => key === 'path' || key === 'component'),
      {
        key: 'reason',
        label: '变更说明',
        type: 'textarea',
        span: 24,
        formItemProps: requiredText('请填写变更说明'),
        props: { maxlength: 500, rows: 2, placeholder: '填写菜单变更原因' }
      }
    ]
  })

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
    () => [form.value.kind, form.value.slug, currentPage.value] as const,
    ([kind, slug, page]) => {
      const directory = kind === 'directory'
      form.value.path = directory ? '/fishingmenu/' + slug.trim() : (page?.path ?? '')
      form.value.component = directory ? '/index/index' : (page?.component ?? '')
    }
  )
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
      confirmText: '保存'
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
