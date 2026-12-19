<template>
  <MasterDataDeleteGuard ref="guard" />
  <ArtDialog ref="dialog" :confirm-disabled="!ready">
    <template v-if="detail">
      <UserIdentityCell
        class="mb-4"
        :name="detail.content.author || '钓友'"
        :account="detail.content.handle"
        :avatar="detail.content.avatarUrl"
      />
      <div
        v-if="action === 'reset_password'"
        class="mb-4 flex flex-wrap gap-x-4 gap-y-1 break-all text-sm"
      >
        <span v-if="detail.contact?.phoneConfirmedAt">手机号 {{ detail.contact.phone }}</span>
        <span v-if="detail.contact?.emailConfirmedAt">邮箱 {{ detail.contact.email }}</span>
      </div>
      <div v-if="generated" class="grid gap-3" role="status">
        <ElAlert type="success" title="密码已重置，原登录会话已撤销" :closable="false" show-icon />
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-g-100 p-3">
          <code class="select-all break-all text-base font-semibold" aria-label="新密码">{{
            generated
          }}</code>
          <ElButton type="primary" link @click="copyPassword">复制密码</ElButton>
        </div>
        <p class="text-sm leading-6 text-g-700"
          >新密码仅显示这一次，关闭后无法找回。请通过安全渠道交给钓友本人，并提醒对方登录后尽快修改。</p
        >
      </div>
      <template v-else>
        <ElAlert
          v-if="regionError && action === 'edit_profile'"
          class="mb-3"
          :title="regionError"
          type="warning"
          :closable="false"
        >
          <ElButton link type="primary" @click="readRegions">重新加载</ElButton>
        </ElAlert>
        <ElAlert
          v-if="dictError && action === 'edit_profile'"
          class="mb-3"
          :title="dictError"
          type="warning"
          :closable="false"
        >
          <ElButton link type="primary" @click="loadDictionaries">重新加载</ElButton>
        </ElAlert>
        <ElAlert
          v-if="action === 'edit_profile' && profile.method.length > 40"
          title="钓法合计不能超过 40 个字"
          type="warning"
          :closable="false"
        />
        <ElAlert
          v-if="warning"
          class="mb-4"
          type="warning"
          :title="warning"
          :closable="false"
          show-icon
        />
        <ArtForm v-model="form" root-class="p-0!" label-position="top" :span="24" :items="items" />
        <ElAlert
          v-if="reasonHasPassword"
          type="error"
          title="处理说明会记入操作记录，请移除其中的新密码。"
          :closable="false"
          show-icon
        />
        <ElAlert v-else-if="error" type="error" :title="error" :closable="false" show-icon />
      </template>
    </template>
    <template v-if="generated" #footer="{ api }">
      <ElButton type="primary" @click="api.handleClose()">我已保存，关闭</ElButton>
    </template>
  </ArtDialog>
</template>
<script setup lang="ts">
  import { h } from 'vue'
  import { storeToRefs } from 'pinia'
  import { UserIdentityCell } from '@/management'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { useArtFeedback } from '@/hooks/core/useArtFeedback'
  import { ElMessage } from 'element-plus'
  import MasterDataDeleteGuard from '@/components/business/master-data-delete-guard/index.vue'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { parseMethods, useProfileFields } from '../../use-profile-fields'
  import { dictError, loadDictionaries } from '@fishing/api/dictionaries'
  import { useAuth } from '@/hooks/core/useAuth'
  import { feedback, FishingError, isObject, str } from '@fishing/api/client'
  import {
    canResetPassword,
    review,
    submitReview,
    type AccountAction,
    type Review,
    type Row
  } from '@fishing/api/catalog'
  import { label } from '@fishing/domain/catalog'
  import { passwordIssue } from '@fishing/domain/identity'
  import { requiredText } from '@fishing/domain/form-validation'
  const { staff } = storeToRefs(useFishingUserStore())

  const emit = defineEmits<{ saved: []; removed: [] }>()
  const { confirm } = useArtFeedback()
  const dialog = ref<ArtDialogExpose>()
  const guard = ref<InstanceType<typeof MasterDataDeleteGuard>>()
  const { hasAuth } = useAuth()
  const action = ref<Exclude<AccountAction, 'delete_account'>>('edit_profile')
  const detail = shallowRef<Review>()
  const loadingId = ref('')
  const error = ref('')
  const stale = ref(false)
  const saving = ref(false)
  const generated = ref('')
  const manager = computed(() =>
    staff.value?.owner && hasAuth('users:Manage') ? staff.value.id : ''
  )
  async function copyPassword() {
    if (!generated.value || !manager.value) return
    try {
      await navigator.clipboard.writeText(generated.value)
      ElMessage.success('密码已复制，请妥善保管')
    } catch {
      ElMessage.warning('无法自动复制，请选中新密码后手动复制。')
    }
  }
  function blankReset() {
    return { resetMode: 'random', newPassword: '', confirmPassword: '' }
  }
  const form = ref({
    ...blankReset(),
    nickname: '',
    city: '',
    method: [] as string[],
    bio: '',
    reason: ''
  })
  const custom = computed(
    () => action.value === 'reset_password' && form.value.resetMode === 'custom'
  )
  const passwordError = computed(() => (custom.value ? passwordIssue(form.value.newPassword) : ''))
  const mismatch = computed(
    () => custom.value && form.value.confirmPassword !== form.value.newPassword
  )
  const reasonHasPassword = computed(
    () =>
      custom.value && !!form.value.newPassword && form.value.reason.includes(form.value.newPassword)
  )
  function clearPasswords() {
    generated.value = ''
    if (form.value.newPassword && form.value.reason.includes(form.value.newPassword))
      form.value.reason = ''
    form.value.newPassword = ''
    form.value.confirmPassword = ''
  }
  watch(() => form.value.resetMode, clearPasswords)
  let requestId = ''
  const warning = computed(
    () =>
      ({
        edit_profile: '',
        reset_password: custom.value
          ? '重置后旧密码立即失效，钓友需重新登录。指定密码不会回显，请先核对账号。'
          : '重置后旧密码立即失效，钓友需重新登录。随机生成的新密码仅显示一次，请先核对账号。',
        disable_account:
          '停用会撤销该账号的移动端和后台会话，禁止再次登录。资料和已发布内容将保留。',
        enable_account: '恢复后可重新登录，原有角色和未到期的发言限制继续生效。'
      })[action.value]
  )
  const { profile, profileFields, regionError, readRegions } = useProfileFields(
    () => detail.value?.profile,
    () => form.value
  )
  const items = computed<FormItem[]>(() => {
    const fields: FormItem[] = []
    const disabled = saving.value || stale.value
    if (action.value === 'reset_password') {
      fields.push({
        key: 'resetMode',
        type: 'segment',
        label: '重置方式',
        props: {
          options: [
            { label: '随机密码', value: 'random' },
            { label: '指定密码', value: 'custom' }
          ],
          disabled,
          block: true,
          ariaLabel: '重置方式'
        }
      })
      if (custom.value) {
        const input = {
          type: 'password',
          autocomplete: 'new-password',
          showPassword: true,
          disabled,
          validateEvent: false
        }
        fields.push(
          {
            key: 'newPassword',
            type: 'input',
            label: '新密码',
            props: { ...input, placeholder: '至少 6 位，可用纯数字' },
            formItemProps: { required: true, error: form.value.newPassword && passwordError.value }
          },
          {
            key: 'confirmPassword',
            type: 'input',
            label: '确认新密码',
            props: { ...input, placeholder: '再次输入新密码' },
            formItemProps: {
              required: true,
              error: form.value.confirmPassword && mismatch.value ? '两次输入的密码不一致' : ''
            }
          }
        )
      }
    }
    if (action.value === 'edit_profile') fields.push(...profileFields(disabled))
    fields.push({
      key: 'reason',
      label: '处理说明',
      type: 'textarea',
      formItemProps: requiredText('请填写处理说明'),
      props: {
        placeholder: '请填写操作原因，将记入操作记录',
        rows: 2,
        maxlength: 500,
        showWordLimit: true,
        disabled
      }
    })
    return fields
  })
  const ready = computed(() => {
    const d = detail.value
    if (
      !d ||
      !d.profile ||
      !manager.value ||
      generated.value ||
      passwordError.value ||
      mismatch.value ||
      reasonHasPassword.value ||
      stale.value ||
      !form.value.reason.trim()
    )
      return false
    if (action.value === 'edit_profile') {
      const before = d.profile
      return (
        !!profile.value.nickname &&
        profile.value.method.length <= 40 &&
        (Object.keys(profile.value) as (keyof typeof before)[]).some(
          (key) => profile.value[key] !== before[key]
        )
      )
    }
    return true
  })
  watch(
    form,
    () => {
      requestId = ''
      if (!stale.value) error.value = ''
    },
    { deep: true }
  )

  async function handleOpen(row: Row, next: AccountAction) {
    if (
      loadingId.value ||
      saving.value ||
      row.own ||
      row.id === staff.value?.id ||
      row.role === 'owner' ||
      !staff.value?.owner ||
      !hasAuth('users:Manage')
    )
      return
    const operator = manager.value
    loadingId.value = row.id
    try {
      const fresh = await review('users', row.id, undefined, staff.value?.id)
      if (loadingId.value !== row.id || !operator || operator !== manager.value) return
      if (
        !fresh.profile ||
        !fresh.token ||
        fresh.self ||
        fresh.status === 'owner' ||
        fresh.status !== row.state ||
        fresh.content.handle !== row.handle ||
        (next === 'reset_password' && !canResetPassword(fresh.status, fresh.contact)) ||
        (next === 'enable_account' && fresh.status !== 'suspended') ||
        (next === 'disable_account' && fresh.status === 'suspended')
      ) {
        emit('saved')
        throw new FishingError('REVIEW_CONFLICT', '')
      }
      if (next === 'delete_account' && !fresh.canDelete) {
        await guard.value?.inspect({
          resourceLabel: '账号',
          resources: [
            { id: row.id, label: row.title, blockReason: '账号仍持有存储文件，请先核查文件归属。' }
          ],
          fetchDependencies: async () => []
        })
        return
      }
      if (next === 'delete_account') {
        const owner = staff.value.id
        if (!fresh.content.handle || !staff.value.owner) return
        await confirm(
          h('div', { class: 'grid min-w-0 gap-3' }, [
            h(UserIdentityCell, {
              name: fresh.profile.nickname || '钓友',
              account: fresh.content.handle,
              avatar: fresh.content.avatarUrl
            }),
            h('p', '将永久删除这位钓友的账号、资料、动态、评论和钓位。删除后无法恢复。')
          ]),
          {
            title: '永久删除账号',
            confirmButtonText: '确认永久删除',
            closeOnClickModal: false
          }
        )
        if (loadingId.value !== row.id || staff.value?.id !== owner || !staff.value.owner) return
        await submitReview(
          'users',
          fresh,
          next,
          '站点管理员确认永久删除账号',
          crypto.randomUUID(),
          { confirmation: fresh.content.handle }
        )
        ElMessage.success('账号已永久删除')
        emit('removed')
        return
      }
      if (next === 'edit_profile') void readRegions()
      action.value = next
      detail.value = fresh
      form.value = {
        ...blankReset(),
        ...fresh.profile,
        method: parseMethods(fresh.profile.method),
        reason: ''
      }
      stale.value = false
      error.value = ''
      requestId = ''
      await dialog.value?.handleOpen(undefined, {
        title: label(next),
        size: next === 'edit_profile' ? 'md' : 'sm',
        confirmText:
          next === 'edit_profile'
            ? '保存修改'
            : next === 'reset_password'
              ? '确认重置'
              : label(next),
        onConfirm: submit,
        onClose: () => !saving.value,
        onReset: () => {
          clearPasswords()
          detail.value = undefined
        }
      })
    } catch (e) {
      if (e === 'cancel' || e === 'close' || loadingId.value !== row.id) return
      ElMessage.error(feedback(e))
      if (
        e instanceof FishingError &&
        ['REVIEW_CONFLICT', 'NOT_FOUND', 'DELETE_BLOCKED'].includes(e.code)
      )
        emit('saved')
    } finally {
      loadingId.value = ''
    }
  }
  function accountChanges() {
    if (action.value === 'edit_profile') return { profile: profile.value }
    if (action.value === 'reset_password')
      return custom.value
        ? ({ password_mode: 'custom', new_password: form.value.newPassword } as const)
        : ({ password_mode: 'random' } as const)
  }
  async function submit() {
    if (!ready.value || !detail.value || saving.value) return false
    saving.value = true
    const operator = manager.value
    const current = detail.value
    requestId ||= crypto.randomUUID()
    try {
      const extra = accountChanges()
      const result = await submitReview(
        'users',
        current,
        action.value,
        form.value.reason.trim(),
        requestId,
        extra
      )
      if (action.value === 'reset_password') {
        if (current !== detail.value || !operator || manager.value !== operator) return true
        stale.value = true
        clearPasswords()
        emit('saved')
        if (isObject(result) && result.ok === true) {
          if (custom.value && result.password_mode === 'custom') {
            ElMessage.success('指定密码已生效，原登录会话已撤销')
            return true
          }
          if (!custom.value) generated.value = str(result.password)
        }
        if (!generated.value)
          error.value = '重置请求已处理，无法再次查看密码。如需更改，请关闭后重新操作。'
        return false
      }
      ElMessage.success(label(action.value) + '成功')
      emit('saved')
      return true
    } catch (e) {
      stale.value =
        e instanceof FishingError &&
        [
          'REVIEW_CONFLICT',
          'INVALID_TRANSITION',
          'NOT_FOUND',
          'DELETE_BLOCKED',
          'PASSWORD_RESET_UNAVAILABLE'
        ].includes(e.code)
      error.value = feedback(e)
      if (stale.value) clearPasswords()
      if (stale.value) emit('saved')
      return false
    } finally {
      saving.value = false
    }
  }
  function clearSensitiveData() {
    loadingId.value = ''
    if (action.value !== 'reset_password') return
    clearPasswords()
    detail.value = undefined
    void dialog.value?.handleClose(true)
  }
  watch(manager, clearSensitiveData, { flush: 'sync' })
  onDeactivated(clearSensitiveData)
  onBeforeUnmount(clearSensitiveData)
  defineExpose({ handleOpen, loadingId })
</script>
