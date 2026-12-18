<template>
  <div class="business-workspace-page" :class="{ 'mx-auto max-w-2xl p-6': !staff }">
    <BusinessWorkspaceHeader
      icon="ri:shield-check-line"
      title="账号安全"
      description="登录方式和移动端共用同一份钓友资料。"
      density="compact"
    >
      <template #actions><ElButton @click="leave">退出登录</ElButton></template>
    </BusinessWorkspaceHeader>
    <ElAlert
      v-if="!staff"
      type="warning"
      show-icon
      :closable="false"
      title="当前账号未开通管理权限。你仍可绑定邮箱或切换账号。"
    />
    <ArtSectionCard
      title="邮箱登录"
      :subtitle="staff ? staff.name + ' · ' + staff.handle : '钓友集账号'"
    >
      <div class="max-w-xl">
        <p class="mb-4 text-sm">{{
          identity?.email ? '当前邮箱 · ' + identity.email : '暂未绑定邮箱'
        }}</p>
        <ElAlert
          v-if="message"
          class="mb-4"
          :type="failed ? 'error' : 'success'"
          :title="message"
          :closable="false"
          show-icon
        />
        <ArtForm v-model="form" :items="items" :span="24" label-position="top" @submit="submit" />
        <div class="flex flex-wrap items-center gap-3">
          <ElButton type="primary" :loading="busy" @click="submit">{{
            form.code ? '验证邮箱' : '发送验证邮件'
          }}</ElButton>
          <ElButton :disabled="busy" @click="refresh">已完成验证，刷新状态</ElButton>
        </div>
        <p class="mt-5 text-sm leading-6 text-g-700"
          >请在邮件里确认地址。更换邮箱时请同时检查新旧邮箱。验证完成后，使用该邮箱和钓友集原密码登录，钓友号与手机号仍可使用。</p
        >
        <p class="mt-2 text-sm text-g-700">尚未设置密码的账号，请先在移动端设置密码。</p>
      </div>
    </ArtSectionCard>
  </div>
</template>
<script setup lang="ts">
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import {
    identity,
    staff,
    pendingMail,
    requestBinding,
    verifyBinding,
    restore
  } from '@fishing/api/account'
  import { logout } from '@fishing/router'
  import { feedback } from '@fishing/api/client'
  const form = ref({ email: pendingMail.value, code: '' }),
    message = ref(''),
    failed = ref(false),
    busy = ref(false)
  const items = computed<FormItem[]>(() => [
    {
      key: 'email',
      type: 'input',
      label: identity.value?.email ? '新邮箱' : '登录邮箱',
      props: {
        type: 'email',
        maxlength: 254,
        autocomplete: 'email',
        placeholder: '请输入自己的邮箱地址',
        disabled: busy.value
      }
    },
    ...(pendingMail.value
      ? [
          {
            key: 'code',
            type: 'input' as const,
            label: '邮件验证码（邮件内有验证码时填写）',
            props: {
              placeholder: '收到验证链接时请直接点击链接',
              autocomplete: 'one-time-code',
              disabled: busy.value
            }
          }
        ]
      : [])
  ])
  async function work(task: () => Promise<void>) {
    if (busy.value) return
    busy.value = true
    failed.value = false
    message.value = ''
    try {
      await task()
    } catch (e) {
      failed.value = true
      message.value = feedback(e)
    } finally {
      busy.value = false
    }
  }
  const leave = () => work(logout)
  async function check() {
    const wanted = pendingMail.value || form.value.email.trim().toLowerCase()
    await restore()
    if (
      identity.value?.email &&
      identity.value.email_confirmed_at &&
      !pendingMail.value &&
      (!wanted || wanted === identity.value.email.toLowerCase())
    ) {
      message.value = '邮箱已验证，可使用原登录密码。'
      form.value = { email: '', code: '' }
    } else {
      failed.value = true
      message.value = '尚未确认绑定，请检查验证邮件后再刷新。'
    }
  }
  const refresh = () => work(check)
  const submit = () =>
    work(async () => {
      if (form.value.code) {
        if (form.value.email.trim().toLowerCase() !== pendingMail.value) {
          failed.value = true
          message.value = '验证码与当前邮箱不匹配。'
          return
        }
        await verifyBinding(form.value.code)
        await check()
        return
      }
      await requestBinding(form.value.email)
      message.value = '请查收验证邮件，确认后回到此页刷新。'
    })
</script>
