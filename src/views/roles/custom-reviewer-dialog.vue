<template>
  <ArtDialog ref="dialog" :confirm-disabled="!canSave">
    <div class="flex flex-col gap-4">
      <ElAlert :title="hint" type="info" :closable="false" show-icon />
      <ArtForm v-model="form" :items="fields" :span="24" label-position="top" />
      <ElCheckboxGroup
        v-if="mode === 'create' || mode === 'edit'"
        v-model="menus"
        aria-label="自定义审核员菜单"
      >
        <ElCheckbox v-for="choice in choices" :key="choice.id" :value="choice.id">
          {{ choice.title }}
        </ElCheckbox>
      </ElCheckboxGroup>
      <ElSelectV2
        v-if="mode === 'members'"
        v-model="members"
        :options="memberOptions"
        :multiple-limit="100"
        placeholder="搜索既有审核员 UUID"
        aria-label="已授权的审核员"
        multiple
        filterable
        clearable
        class="w-full"
      />
      <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />
    </div>
  </ArtDialog>
</template>

<script setup lang="ts">
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { feedback } from '@fishing/api/client'
  import {
    changeCustomReviewerRole,
    type CustomReviewerRole,
    type CustomRoleChange,
    type readConsoleRoles,
    type ReviewerChoice
  } from '@fishing/api/roles'

  type Mode = 'create' | 'edit' | 'members' | 'delete'
  const props = defineProps<{
    snapshot?: Awaited<ReturnType<typeof readConsoleRoles>>
    eligibleModeratorIds: string[]
    writable: boolean
  }>()
  const emit = defineEmits<{ saved: [] }>()
  const dialog = ref<ArtDialogExpose>()
  const mode = ref<Mode>('create')
  const target = shallowRef<CustomReviewerRole>()
  const form = ref({ name: '', reason: '' })
  const menus = ref<ReviewerChoice[]>([])
  const members = ref<string[]>([])
  const assignmentEditor = computed(() => mode.value === 'edit' || mode.value === 'create')
  const choices = computed(
    () =>
      props.snapshot?.menuCatalog.filter((row) =>
        props.snapshot?.reviewerMenuIds.some((id) => id === row.id)
      ) ?? []
  )
  const memberOptions = computed(() =>
    [...new Set([...props.eligibleModeratorIds, ...(target.value?.members ?? [])])].map((id) => ({
      label: id,
      value: id
    }))
  )
  const hint = computed(() => {
    if (mode.value === 'members')
      return '仅可选择现有审核员。一人只能分配到一个自定义角色；移除后恢复默认审核员权限。'
    if (mode.value === 'delete') return '有成员的角色不能删除。请先在分配用户界面移除成员。'
    return '自定义角色只能在当前默认审核员权限内缩小范围，不会增加业务权限。'
  })
  const error = ref('')
  const saving = ref(false)
  let requestId = ''
  const fields = computed<FormItem[]>(() => [
    ...(assignmentEditor.value
      ? [{ key: 'name', label: '角色名称', type: 'input' as const, props: { maxlength: 40 } }]
      : []),
    {
      key: 'reason',
      label: '变更原因',
      type: 'textarea',
      props: { rows: 2, maxlength: 500, showWordLimit: true }
    }
  ])
  const unchanged = (a: string[], b: string[]) =>
    [...a].sort().join(',') === [...b].sort().join(',')
  const canSave = computed(() => {
    if (!props.writable || saving.value || !form.value.reason.trim()) return false
    if (assignmentEditor.value && !form.value.name.trim()) return false
    if (mode.value === 'create') return true
    const role = target.value
    if (!role) return false
    if (mode.value === 'delete') return !role.members.length
    if (mode.value === 'members') return !unchanged(members.value, role.members)
    return form.value.name.trim() !== role.name || !unchanged(menus.value, role.menuIds)
  })
  watch(
    [form, menus, members],
    () => {
      requestId = ''
    },
    { deep: true }
  )

  async function open(next: Mode, role?: CustomReviewerRole) {
    if (!props.writable) return
    target.value = role
    mode.value = next
    form.value = { name: role?.name ?? '', reason: '' }
    menus.value =
      role?.menuIds.filter((item) => props.snapshot?.reviewerMenuIds.includes(item)) ?? []
    members.value = [...(role?.members ?? [])]
    error.value = ''
    requestId = ''
    const titles = {
      create: '新增角色',
      edit: '编辑角色与菜单',
      members: '分配用户',
      delete: '删除角色'
    }
    await dialog.value?.handleOpen(undefined, {
      title: role ? titles[next] + ' · ' + role.name : titles[next],
      size: 'md',
      confirmText: next === 'delete' ? '确认删除' : '保存',
      onConfirm: save
    })
  }

  async function save() {
    if (!canSave.value) return false
    const role = target.value
    const name = form.value.name.trim()
    const menuIds = [...menus.value]
    let action: CustomRoleChange
    if (mode.value === 'create') action = { action: 'custom_create', name, menuIds }
    else {
      if (!role) return false
      const identity = { id: role.id, version: role.version }
      if (mode.value === 'edit') action = { action: 'custom_update', ...identity, name, menuIds }
      else if (mode.value === 'members')
        action = { action: 'custom_members', ...identity, members: [...members.value] }
      else action = { action: 'custom_delete', ...identity }
    }

    saving.value = true
    error.value = ''
    requestId ||= crypto.randomUUID()
    try {
      await changeCustomReviewerRole({
        ...action,
        reason: form.value.reason.trim(),
        request_id: requestId
      })
      emit('saved')
      return true
    } catch (cause) {
      error.value = feedback(cause, '未能保存角色配置，请核对后重试。')
      return false
    } finally {
      saving.value = false
    }
  }

  defineExpose({ open })
</script>
