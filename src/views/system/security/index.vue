<template>
  <UserCenter v-if="!staff && !embedded && $route.query.panel === 'profile'" standalone />
  <div v-else class="business-workspace-page" :class="{ 'mx-auto max-w-2xl p-6': !staff }">
    <BusinessWorkspaceHeader
      v-if="!embedded"
      icon="ri:shield-check-line"
      title="账号与安全"
      eyebrow="ACCOUNT SECURITY"
      description="登录方式和移动端共用同一份钓友资料。"
      density="compact"
    >
      <template #actions>
        <ElButton
          v-if="!staff"
          :disabled="busy"
          type="primary"
          plain
          @click="$router.push({ name: 'Account', query: { panel: 'profile' } })"
        >
          <ArtSvgIcon icon="ri:user-3-line" />个人中心
        </ElButton>
        <ElButton :disabled="busy" @click="leave"
          ><ArtSvgIcon icon="ri:logout-box-r-line" />退出登录</ElButton
        >
      </template>
    </BusinessWorkspaceHeader>
    <ElAlert
      v-if="!staff && !embedded"
      type="warning"
      show-icon
      :closable="false"
      title="当前账号未开通管理权限。你仍可修改个人资料、绑定邮箱或切换账号。"
    />
    <ArtSectionCard
      title="邮箱登录"
      subtitle="验证后可用邮箱和原密码登录，手机号和钓友号仍可使用。"
    >
      <template v-if="staff" #actions>
        <UserIdentityCell
          class="max-w-55"
          :name="staff.name"
          :account="staff.handle"
          :avatar="avatarUrl"
        />
      </template>
      <ArtEntitySummary
        class="[&_strong]:wrap-anywhere [&_strong]:whitespace-normal!"
        :icon="identity?.email ? 'ri:mail-check-line' : 'ri:mail-line'"
        :title="identity?.email ? '当前邮箱 · ' + identity.email : '暂未绑定邮箱'"
        spaced
      >
        <template #aside>
          <ElTag round :type="pendingMail ? 'warning' : identity?.email ? 'success' : 'info'">{{
            pendingMail ? '待验证' : identity?.email ? '已绑定' : '未绑定'
          }}</ElTag>
        </template>
      </ArtEntitySummary>
      <div class="max-w-2xl">
        <ElAlert
          v-if="message"
          class="mb-4"
          :type="failed ? 'error' : 'success'"
          :title="message"
          :closable="false"
          show-icon
        />
        <ArtForm
          v-model="form"
          novalidate
          root-class="p-0!"
          :items="items"
          :span="24"
          label-position="top"
          @submit="submit()"
        />
        <div class="flex flex-wrap items-center gap-3">
          <ElButton type="primary" :loading="busy" @click="submit()"
            ><ArtSvgIcon :icon="form.code ? 'ri:mail-check-line' : 'ri:mail-send-line'" />{{
              form.code ? (identity?.email ? '验证新邮箱' : '验证邮箱') : '发送验证邮件'
            }}</ElButton
          >
          <ElButton
            v-if="pendingMail && identity?.email && form.code"
            :disabled="busy"
            @click="submit(true)"
            >验证原邮箱</ElButton
          >
          <ElButton v-if="pendingMail" :disabled="busy" @click="refresh"
            ><ArtSvgIcon icon="ri:refresh-line" />已完成验证，刷新状态</ElButton
          >
        </div>
        <p class="mt-5 text-sm leading-6 text-g-700"
          >收到验证码请在此填写。若邮件只有链接，请点击后返回刷新，即使跳转失败也可核对结果。更换邮箱时请检查新旧邮箱。</p
        >
        <p class="mt-2 text-sm text-g-700">尚未设置密码的账号，请先在移动端设置密码。</p>
      </div>
    </ArtSectionCard>
  </div>
</template>
<script setup lang="ts">
  import { defineAsyncComponent } from 'vue'
  import { storeToRefs } from 'pinia'
  import { UserIdentityCell } from '@/management'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'

  import { feedback } from '@fishing/api/client'
  const UserCenter = defineAsyncComponent(() => import('../user-center/index.vue'))
  const userStore = useFishingUserStore()
  const { identity, staff, avatarUrl, pendingMail } = storeToRefs(userStore)
  const { requestBinding, verifyBinding, restore, logout } = userStore

  defineProps<{ embedded?: boolean }>()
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
            label: '邮箱验证码',
            props: {
              placeholder: '请输入邮件中的验证码',
              inputmode: 'numeric',
              maxlength: 10,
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
  defineExpose({ leave, busy })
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
  watch(pendingMail, (pending, previous) => {
    if (
      pending ||
      !previous ||
      !identity.value?.email_confirmed_at ||
      identity.value.email?.toLowerCase() !== previous.toLowerCase()
    )
      return
    form.value = { email: '', code: '' }
    failed.value = false
    message.value = '邮箱已验证，可使用原登录密码。'
  })
  const submit = (original = false) =>
    work(async () => {
      if (form.value.code) {
        if (form.value.email.trim().toLowerCase() !== pendingMail.value) {
          failed.value = true
          message.value = '验证码与当前邮箱不匹配。'
          return
        }
        await verifyBinding(form.value.code, original)
        form.value.code = ''
        await check()
        if (pendingMail.value && identity.value?.email) {
          failed.value = false
          message.value = '请继续验证另一个邮箱。'
        }
        return
      }
      await requestBinding(form.value.email)
      message.value = '请查收验证邮件，确认后回到此页刷新。'
    })
</script>
