<template>
  <RoleDefinitionDialog
    ref="dialog"
    v-model="form"
    :dialog-type="target ? 'edit' : 'add'"
    description="自定义角色只能在当前默认审核员权限内缩小范围，不会增加业务权限。"
    :rules="rules"
    :form-items="fields"
    :disabled="!canSave"
    :error="error"
    :save="save"
  />
  <RoleUserDialog ref="members" :source="memberSource" @success="emit('saved')" />
</template>

<script setup lang="ts">
  import { ElMessage, type FormRules } from 'element-plus'
  import { RoleDefinitionDialog, RoleUserDialog, type RoleMemberSource } from '@/management'
  import { useArtFeedback } from '@/hooks/core/useArtFeedback'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { feedback, FishingError } from '@fishing/api/client'
  import { visibleAssets } from '@fishing/api/catalog'
  import {
    changeCustomReviewerRole,
    readCustomReviewerRoles,
    type CustomReviewerRole,
    type readConsoleRoles,
    type ReviewerChoice
  } from '@fishing/api/roles'

  type Mode = 'create' | 'edit' | 'members' | 'delete'
  const props = defineProps<{
    snapshot?: Awaited<ReturnType<typeof readConsoleRoles>>
    writable: boolean
  }>()
  const emit = defineEmits<{ saved: [] }>()
  const { promptReason } = useArtFeedback()
  const dialog = ref<InstanceType<typeof RoleDefinitionDialog>>()
  const members = ref<InstanceType<typeof RoleUserDialog>>()
  const target = shallowRef<CustomReviewerRole>()
  const form = ref<{ roleName: string; reason: string; menus: ReviewerChoice[] }>({
    roleName: '',
    reason: '',
    menus: []
  })
  const choices = computed(
    () =>
      props.snapshot?.menuCatalog.filter((row) =>
        props.snapshot?.reviewerMenuIds.some((id) => id === row.id)
      ) ?? []
  )
  const memberSource: RoleMemberSource = {
    writable: () => props.writable,
    notice: () => '仅可选择现有审核员。一人只能分配到一个自定义角色。',
    emptyDescription: '暂无可分配的审核员，请先在钓友管理中授权。',
    placeholder: '搜索审核员昵称、钓友号或 UUID',
    description: '移除成员后，该账号恢复默认审核员权限。',
    requiresReason: true,
    requireChange: true,
    limit: 100,
    explain: feedback,
    async load(roleId) {
      const { roles, eligibleModeratorIds, moderatorProfile } = await readCustomReviewerRoles(
        undefined,
        roleId
      )
      const role = roles.find((row) => row.id === roleId)
      if (!role) throw new FishingError('ROLE_CONFLICT', '角色已变更，请刷新列表。')
      const eligible = new Set(eligibleModeratorIds)
      const people = [...new Set([...eligible, ...role.members])].map((value) => ({
        value,
        ...moderatorProfile(value)
      }))
      const avatars = await visibleAssets(people.map((person) => person.avatarPath || ''))
      return {
        selected: role.members,
        options: people.map(({ value, nickname, handle, avatarPath }) => ({
          value,
          label: nickname || value,
          nickName: nickname,
          userName: value,
          avatar: avatars.get(avatarPath || ''),
          secondaryText:
            (handle ? '@' + handle + ' · ' : '') + (eligible.has(value) ? '审核员' : '仅可移出'),
          disabled: !eligible.has(value)
        })),
        async save(selected, reason, requestId) {
          if (
            !props.writable ||
            selected.some((id) => !eligible.has(id) && !role.members.includes(id))
          )
            throw new FishingError('FORBIDDEN', '请重新核对可分配的审核员。')
          await changeCustomReviewerRole({
            action: 'custom_members',
            id: role.id,
            version: role.version,
            members: selected,
            reason,
            request_id: requestId
          })
        }
      }
    }
  }
  const error = ref('')
  const saving = ref(false)
  let requestId = ''
  const fields = computed<FormItem[]>(() => [
    {
      key: 'roleName',
      label: '角色名称',
      type: 'input',
      span: 24,
      props: { maxlength: 32, placeholder: '如：钓友圈审核员' }
    },
    {
      key: 'menus',
      label: '可访问菜单',
      type: 'checkboxGroup',
      span: 24,
      options: choices.value.map((item) => ({ label: item.title, value: item.id }))
    },
    {
      key: 'reason',
      label: '变更原因',
      type: 'textarea',
      span: 24,
      props: { rows: 2, maxlength: 500, showWordLimit: true }
    }
  ])
  const rules: FormRules = {
    roleName: [{ required: true, whitespace: true, message: '请输入角色名称', trigger: 'blur' }],
    reason: [{ required: true, whitespace: true, message: '请填写变更原因', trigger: 'blur' }]
  }
  const canSave = computed(() => {
    if (!props.writable || saving.value || !form.value.reason.trim() || !form.value.roleName.trim())
      return false
    const role = target.value
    return (
      !role ||
      form.value.roleName.trim() !== role.name ||
      form.value.menus.length !== role.menuIds.length ||
      role.menuIds.some((id) => !form.value.menus.includes(id))
    )
  })
  watch(
    form,
    () => {
      requestId = ''
    },
    { deep: true }
  )

  async function open(next: Mode, role?: CustomReviewerRole) {
    if (!props.writable || saving.value || (next !== 'create' && !role)) return
    if (next === 'members' && role) {
      await members.value?.handleOpen({
        id: role.id,
        roleName: role.name,
        description: '自定义审核角色',
        enabled: true
      })
      return
    }
    if (next === 'delete' && role) {
      if (role.members.length) return
      const reason = await promptReason(
        '确定删除「' + role.name + '」吗？仅可删除无成员的角色。',
        '删除角色',
        {
          maxLength: 500,
          confirmButtonText: '确认删除',
          confirmButtonType: 'danger'
        }
      ).catch(() => '')
      if (!reason || !props.writable) return
      saving.value = true
      try {
        await changeCustomReviewerRole({
          action: 'custom_delete',
          id: role.id,
          version: role.version,
          reason,
          request_id: crypto.randomUUID()
        })
        emit('saved')
      } catch (cause) {
        ElMessage.error(feedback(cause, '未能删除角色，请核对成员后重试。'))
      } finally {
        saving.value = false
      }
      return
    }
    target.value = role
    form.value = {
      roleName: role?.name ?? '',
      reason: '',
      menus: role?.menuIds.filter((item) => props.snapshot?.reviewerMenuIds.includes(item)) ?? []
    }
    error.value = ''
    requestId = ''
    await dialog.value?.handleOpen({ onClose: () => !saving.value })
  }

  async function save() {
    if (!canSave.value) return false
    const role = target.value
    const name = form.value.roleName.trim()
    const menuIds = [...form.value.menus]
    saving.value = true
    error.value = ''
    requestId ||= crypto.randomUUID()
    try {
      await changeCustomReviewerRole({
        ...(role
          ? { action: 'custom_update' as const, id: role.id, version: role.version }
          : { action: 'custom_create' as const }),
        name,
        menuIds,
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
