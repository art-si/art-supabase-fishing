<template>
  <ArtLoginLayout
    :vision="vision"
    :title="mode === 'all' ? '欢迎使用' : methods[mode].label + '登录'"
    :subtitle="
      sms
        ? '使用钓友集已注册的手机号，获取短信验证码后登录。'
        : '使用钓友集移动端账号登录，在这里审核钓鱼圈动态、核实共享钓位，处理评论与举报。'
    "
    security-label="管理权限隔离"
  >
    <ElAlert
      v-if="error"
      class="auth-oauth-error"
      type="error"
      :title="error"
      show-icon
      @close="error = ''"
    />
    <LoginForm
      ref="formRef"
      v-model="fields"
      :key="mode"
      :identifier-label="current.label"
      :identifier-placeholder="current.placeholder"
      :identifier-icon="current.icon"
      :code-placeholder="sms ? '请输入短信验证码' : undefined"
      :loading="busy"
      :locked="busy || sending"
      :disabled="sending"
      @submit="submit"
    >
      <template v-if="sms" #options>
        <button
          type="button"
          class="auth-page__support-link text-theme cursor-pointer"
          :disabled="busy || sending"
          @click="switchTo('all')"
          >使用密码登录</button
        >
        <button
          type="button"
          class="auth-page__support-link text-theme cursor-pointer disabled:opacity-60"
          :disabled="!!seconds || sending || busy"
          @click="send"
        >
          {{ seconds ? seconds + ' 秒后重发' : '获取验证码' }}
        </button>
      </template>
      <template #recovery>
        <button
          type="button"
          class="auth-page__support-link text-theme cursor-pointer"
          :disabled="busy"
          @click="showHelp('reset')"
          >{{ $t('login.forgetPwd') }}</button
        >
      </template>
      <template #registration>
        <button
          type="button"
          class="auth-page__support-link text-theme cursor-pointer"
          :disabled="busy || sending"
          @click="showHelp('register')"
          >在钓友集注册</button
        >
      </template>
    </LoginForm>
    <ArtLoginChannels
      :channels="channels"
      :disabled="busy || sending"
      label="其他登录方式"
      hint="首次使用邮箱，请先在账号安全中完成绑定"
      @select="switchTo($event.key)"
    />
  </ArtLoginLayout>
  <ArtDialog
    ref="help"
    size="sm"
    :show-fullscreen-button="false"
    :show-form-focus-button="false"
    :show-confirm-button="false"
    cancel-text="知道了"
  >
    <ArtEntitySummary
      v-if="helpTopic === 'register'"
      icon="ri:user-add-line"
      title="在钓友集 App 注册"
      description="在移动端用手机号完成短信验证即可注册。已有账号可直接登录，管理权限由站点管理员授予。"
    />
    <template v-else>
      <ArtEntitySummary
        icon="ri:lock-password-line"
        title="使用手机号找回账号"
        description="可先使用短信验证码登录。如需重设密码，请在钓友集移动端完成验证并设置新密码。"
      />
      <ElButton class="mt-4" type="primary" @click="recover">使用短信验证码登录</ElButton>
    </template>
  </ArtDialog>
</template>
<script setup lang="ts">
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import ArtLoginLayout from '@/components/core/views/login/art-login-layout.vue'
  import ArtLoginChannels from '@/components/core/views/login/art-login-channels.vue'
  import LoginForm from '@/views/auth/login/modules/login-form.vue'
  import {
    readRememberedIdentifier,
    readRememberPasswordPreference,
    requestBrowserPasswordSave,
    writeRememberPasswordPreference,
    writeRememberedIdentifier
  } from '@/views/auth/login/modules/remember-password'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import { useIntervalFn } from '@vueuse/core'
  import { ElMessage } from 'element-plus'
  import { feedback } from '@fishing/api/client'
  import { loginIdentifier } from '@fishing/domain/identity'
  import { resolveRouteInitializationTarget } from '@/router/guards/route-initialization'
  import { vision } from './vision'
  const userStore = useFishingUserStore()
  const { authenticate, sendCode } = userStore

  const methods = {
    all: {
      key: 'all',
      label: '手机号、钓友号或邮箱',
      placeholder: '请输入手机号、钓友号或已验证邮箱',
      icon: 'ri:user-3-line'
    },
    sms: {
      key: 'sms',
      label: '短信验证码',
      placeholder: '请输入注册手机号',
      icon: 'ri:smartphone-line'
    },
    email: { key: 'email', label: '邮箱', placeholder: '请输入已验证邮箱', icon: 'ri:mail-line' },
    handle: { key: 'handle', label: '钓友号', placeholder: '请输入钓友号', icon: 'ri:user-3-line' }
  } as const
  type Method = keyof typeof methods
  const router = useRouter(),
    route = useRoute(),
    formRef = ref<InstanceType<typeof LoginForm>>()
  const mode = ref<Method>('all'),
    current = computed(() => methods[mode.value]),
    sms = computed(() => mode.value === 'sms')
  const channels = computed(() => Object.values(methods).filter((m) => m.key !== mode.value))
  const fields = ref({
    identifier: readRememberedIdentifier(),
    password: '',
    rememberPassword: readRememberPasswordPreference()
  })
  const busy = ref(false),
    sending = ref(false),
    seconds = ref(0)
  const error = ref(route.query.expired ? '会话已过期或权限已变更，请重新登录。' : '')
  const help = ref<ArtDialogExpose>(),
    helpTopic = ref<'register' | 'reset'>('register')
  function showHelp(topic: typeof helpTopic.value) {
    helpTopic.value = topic
    void help.value?.handleOpen({}, { title: topic === 'register' ? '注册钓友集' : '忘记密码' })
  }
  async function recover() {
    await help.value?.handleClose()
    switchTo('sms')
  }
  function switchTo(key: Method) {
    const account = loginIdentifier(fields.value.identifier)
    if (key !== 'all' && !account?.[key === 'sms' ? 'phone' : key]) fields.value.identifier = ''
    fields.value.password = ''
    mode.value = key
    error.value = ''
    void nextTick(() => formRef.value?.focusIdentifier())
  }
  watch(
    () => fields.value.rememberPassword,
    (enabled) => {
      writeRememberPasswordPreference(enabled)
      if (!enabled) writeRememberedIdentifier('')
    }
  )
  const timer = useIntervalFn(
    () => {
      if (--seconds.value <= 0) timer.pause()
    },
    1000,
    { immediate: false }
  )

  async function send() {
    if (seconds.value || sending.value) return
    sending.value = true
    error.value = ''
    try {
      await sendCode(fields.value.identifier)
      seconds.value = 60
      timer.resume()
      ElMessage.success('验证码已发送')
    } catch (e) {
      error.value = feedback(e)
    } finally {
      sending.value = false
    }
  }

  async function submit() {
    if (busy.value || sending.value || !formRef.value) return
    error.value = ''
    if (!(await formRef.value.validate().catch(() => false))) return
    const { identifier, password, rememberPassword } = fields.value
    const id = loginIdentifier(identifier)
    if ((mode.value === 'email' && !id?.email) || (mode.value === 'handle' && !id?.handle)) {
      error.value = current.value.placeholder
      return
    }
    busy.value = true
    let signedIn = false
    try {
      await authenticate(identifier, password, sms.value ? 'sms' : 'password')
      signedIn = true
      fields.value.password = ''
      if (!sms.value && rememberPassword) {
        writeRememberedIdentifier(identifier)
        void requestBrowserPasswordSave(identifier, password)
      }
      await router.replace(resolveRouteInitializationTarget(route.query.redirect))
    } catch (e) {
      error.value = signedIn ? '账号验证已通过，管理页面未能载入。请刷新页面重试。' : feedback(e)
    } finally {
      busy.value = false
    }
  }
</script>
