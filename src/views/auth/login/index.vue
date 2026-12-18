<template>
  <div class="auth-page auth-login-page">
    <aside class="fishing-brand hidden min-[1181px]:flex" aria-label="钓友集">
      <div class="flex items-center gap-3 text-xl font-semibold"
        ><img :src="logo" alt="" width="44" height="44" class="rounded-xl" />钓友集</div
      >
      <div class="relative">
        <p class="mb-5 text-sm tracking-widest">钓友集 · 社区管理</p>
        <h1 class="text-5xl font-semibold leading-tight">钓鱼圈与水域管理</h1>
        <p class="mt-5 text-lg">审核社区内容，核实钓位信息，处理钓友反馈。</p>
      </div>
      <div class="flex items-center gap-8 text-sm">
        <span class="art-icon-label"><ArtSvgIcon icon="ri:file-text-line" />内容审核</span>
        <span class="art-icon-label"><ArtSvgIcon icon="ri:map-pin-line" />钓位管理</span>
        <span class="art-icon-label"><ArtSvgIcon icon="ri:shield-check-line" />举报处理</span>
      </div>
    </aside>
    <div class="auth-page__panel"
      ><AuthTopBar />
      <div class="auth-right-wrap"
        ><div class="form">
          <div class="form__eyebrow"
            ><span><ArtSvgIcon icon="ri:shield-check-line" /></span>社区管理后台</div
          >
          <h2 class="title">登录钓友集</h2>
          <p class="sub-title">使用钓友集移动端已注册的账号</p>
          <ElAlert
            v-if="error"
            class="mt-4"
            type="error"
            :title="error"
            :closable="false"
            show-icon
          />
          <ArtForm
            v-model="fields"
            root-class="p-0!"
            class="mt-4"
            :items="items"
            :span="24"
            label-position="top"
            @submit="submit"
          >
            <template #footer
              ><ElButton
                native-type="submit"
                type="primary"
                size="large"
                class="w-full justify-center!"
                :loading="busy"
                >登录</ElButton
              ></template
            >
          </ArtForm>
          <div class="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              class="auth-page__support-link text-theme cursor-pointer disabled:opacity-50"
              :disabled="busy || sending"
              @click="toggle"
              >{{ sms ? '使用密码登录' : '短信验证码登录' }}</button
            >
            <button
              v-if="sms"
              type="button"
              class="auth-page__support-link text-theme cursor-pointer disabled:opacity-50"
              :disabled="!!seconds || sending || busy"
              @click="send"
              >{{ seconds ? seconds + ' 秒后重发' : '获取验证码' }}</button
            >
            <span v-else class="text-xs text-g-600">忘记密码可在移动端找回</span>
          </div>
          <p class="mt-5 text-xs text-g-600">首次登录后，可在「账号安全」中绑定邮箱。</p>
        </div></div
      >
    </div>
  </div>
</template>
<script setup lang="ts">
  import '@/views/auth/login/style.css'
  import logo from '@fishing/logo.png'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { authenticate, sendCode } from '@fishing/api/account'
  import { feedback } from '@fishing/api/client'
  import { useIntervalFn } from '@vueuse/core'
  import { ElMessage } from 'element-plus'
  const route = useRoute(),
    router = useRouter()
  const sms = ref(false),
    busy = ref(false),
    sending = ref(false),
    seconds = ref(0)
  const error = ref(route.query.expired ? '会话已过期或权限已变更，请重新登录。' : '')
  const fields = ref({ identifier: '', secret: '' })
  const items = computed<FormItem[]>(() => [
    {
      key: 'identifier',
      label: sms.value ? '手机号' : '手机号、钓友号或邮箱',
      type: 'input',
      props: {
        name: 'username',
        autocomplete: 'username',
        size: 'large',
        placeholder: sms.value ? '请输入注册手机号' : '请输入手机号、钓友号或已验证邮箱',
        maxlength: 254,
        disabled: busy.value
      }
    },
    {
      key: 'secret',
      label: sms.value ? '验证码' : '登录密码',
      type: 'input',
      props: {
        type: sms.value ? 'text' : 'password',
        name: sms.value ? 'code' : 'password',
        size: 'large',
        autocomplete: sms.value ? 'one-time-code' : 'current-password',
        placeholder: sms.value ? '请输入短信验证码' : '请输入密码',
        showPassword: !sms.value,
        disabled: busy.value
      }
    }
  ])
  const timer = useIntervalFn(
    () => {
      if (--seconds.value <= 0) timer.pause()
    },
    1000,
    { immediate: false }
  )
  function toggle() {
    sms.value = !sms.value
    fields.value.secret = ''
    error.value = ''
  }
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
    if (busy.value) return
    busy.value = true
    error.value = ''
    try {
      await authenticate(
        fields.value.identifier,
        fields.value.secret,
        sms.value ? 'sms' : 'password'
      )
      fields.value.secret = ''
      await router.replace('/')
    } catch (e) {
      error.value = feedback(e)
    } finally {
      busy.value = false
    }
  }
</script>
<style lang="scss" scoped>
  .auth-login-page {
    --fishing-brand-bg:
      radial-gradient(circle at 15% 8%, rgb(43 221 255 / 23%), transparent 30%),
      linear-gradient(138deg, #101b5e, #3b1fa8 50%, #087bff);
  }

  .fishing-brand {
    position: relative;
    flex: 0 0 53%;
    flex-direction: column;
    justify-content: space-between;
    padding: clamp(40px, 5vw, 92px);
    overflow: hidden;
    color: white;
    background: var(--fishing-brand-bg);

    &::before,
    &::after {
      position: absolute;
      right: -32%;
      bottom: -26%;
      width: 90%;
      aspect-ratio: 1;
      pointer-events: none;
      content: '';
      border: 1px solid rgb(255 255 255 / 20%);
      border-radius: 50%;
      box-shadow:
        0 0 0 70px rgb(255 255 255 / 4%),
        0 0 0 140px rgb(255 255 255 / 3%);
    }

    &::after {
      bottom: -12%;
      width: 60%;
    }
  }

  @media (width <= 1040px) {
    .auth-login-page {
      background: var(--fishing-brand-bg);
    }
  }

  @media (height < 710px) {
    .auth-page__panel {
      overflow-y: auto;
    }

    .auth-right-wrap {
      position: relative;
      margin: 88px auto 24px;
    }
  }
</style>
