import { shallowRef } from 'vue'
import type { User } from '@supabase/supabase-js'
import { fishing, FishingError, isObject, rpc, str } from './client'
import { loginIdentifier } from '@fishing/domain/identity'

export interface Staff {
  id: string
  name: string
  handle: string
  email: string
  owner: boolean
  pages: string[]
  comments: boolean
  postComments: boolean
  spotComments: boolean
}
export const staff = shallowRef<Staff>()
export const avatarUrl = shallowRef('')
let avatarPath = ''
function refreshAvatar(value?: unknown) {
  const path = isObject(value) ? str(value.path) : ''
  if (path === avatarPath) return
  avatarPath = path
  if (avatarUrl.value) URL.revokeObjectURL(avatarUrl.value)
  avatarUrl.value = ''
  if (!path || path.includes('..')) return
  // Keep the private image in memory for the current account only.
  void fishing.storage
    .from('fishing-media')
    .download(path)
    .then(({ data }) => {
      if (avatarPath !== path) return
      if (data && data.type.startsWith('image/')) avatarUrl.value = URL.createObjectURL(data)
      else avatarPath = ''
    })
    .catch(() => {
      if (avatarPath === path) avatarPath = ''
    })
}
export const staffRole = () => (staff.value?.owner ? '站点管理员' : '审核员')
export const identity = shallowRef<User>()
export const pendingMail = shallowRef('')
const phoneOf = (value: string) => {
  const phone = loginIdentifier(value)?.phone
  if (!phone) throw new FishingError('phone', '请填写有效的手机号。')
  return phone
}
export async function sendCode(id: string) {
  const { error } = await fishing.auth.signInWithOtp({
    phone: phoneOf(id),
    options: { shouldCreateUser: false }
  })
  if (error) throw new FishingError(error.code || 'sms', '未能发送验证码，请检查账号和短信服务。')
}
export async function authenticate(identifier: string, secret: string, mode: 'password' | 'sms') {
  const id = loginIdentifier(identifier)
  if (!id || !secret) throw new FishingError('id', '请填写正确的账号和登录凭据。')
  if (mode === 'sms') {
    const { error } = await fishing.auth.verifyOtp({
      phone: phoneOf(identifier),
      type: 'sms',
      token: secret.trim()
    })
    if (error) throw new FishingError(error.code || 'sms', '验证失败，请核对手机号和验证码。')
  } else if (id.handle) {
    const { data, error } = await fishing.functions.invoke<unknown>('account-login', {
      body: { identifier: id.handle, password: secret }
    })
    if (error || !isObject(data) || !str(data.access_token) || !str(data.refresh_token))
      throw new FishingError('login', '钓友号登录未完成，请检查凭据或使用手机号登录。')
    const result = await fishing.auth.setSession({
      access_token: str(data.access_token),
      refresh_token: str(data.refresh_token)
    })
    if (result.error) throw new FishingError('session', '无法建立会话，请重新登录。')
  } else {
    const { error } = await fishing.auth.signInWithPassword(
      id.email
        ? { email: id.email, password: secret }
        : { phone: phoneOf(identifier), password: secret }
    )
    if (error) throw new FishingError(error.code || 'login', '登录失败，请检查登录信息和网络。')
  }
  await restore()
}
export async function restore() {
  const { data: session } = await fishing.auth.getSession()
  if (!session.session) {
    clearIdentity()
    return
  }
  const { data, error } = await fishing.auth.getUser()
  if (!data.user && error && error.status !== 401 && error.status !== 403)
    throw new FishingError('network', '请检查网络，再刷新账号状态。')
  if (error || !data.user) {
    clearIdentity()
    throw new FishingError('session', '无法验证登录状态，请重新登录。')
  }
  if (staff.value && staff.value.id !== data.user.id) {
    clearIdentity()
    window.dispatchEvent(new Event('fishing-access-changed'))
    return
  }
  identity.value = data.user
  pendingMail.value = data.user.new_email || ''
  const result = await rpc('fishing_moderation', 'access')
  if (!isObject(result) || result.allowed !== true) {
    const hadAccess = !!staff.value
    refreshAvatar()
    staff.value = undefined
    if (hadAccess) window.dispatchEvent(new Event('fishing-access-changed'))
    return
  }
  const profile = await rpc('fishing_admin', 'session')
  if (
    !isObject(profile) ||
    !isObject(profile.profile) ||
    profile.profile.id !== data.user.id ||
    !Array.isArray(profile.pages)
  )
    throw new FishingError('identity', '账号校验未通过，请重新登录。')
  refreshAvatar(profile.profile.avatar)
  staff.value = {
    id: data.user.id,
    name: str(profile.profile.nickname) || str(profile.profile.handle),
    handle: str(profile.profile.handle),
    email: data.user.email || '',
    owner: profile.owner === true,
    comments: profile.comments === true,
    postComments: profile.postComments === true,
    spotComments: profile.spotComments === true,
    pages: profile.pages.filter((p): p is string => typeof p === 'string')
  }
}
export function clearIdentity() {
  refreshAvatar()
  staff.value = undefined
  identity.value = undefined
  pendingMail.value = ''
}
export async function signOut() {
  try {
    const { error } = await fishing.auth.signOut({ scope: 'local' })
    if (error) throw new FishingError('logout', '请检查网络后重试退出。')
  } finally {
    clearIdentity()
    window.sessionStorage.removeItem('fishing-console-auth')
  }
}
export async function requestBinding(email: string) {
  const address = loginIdentifier(email)?.email
  if (!address || !identity.value) throw new FishingError('email', '请先登录并填写有效邮箱。')
  const { data, error } = await fishing.auth.updateUser(
    { email: address },
    { emailRedirectTo: new URL(import.meta.env.BASE_URL, location.origin).href }
  )
  if (error)
    throw new FishingError(error.code || 'mail', '验证邮件未发送成功，请检查邮箱或稍后再试。')
  if (data.user?.id !== identity.value.id)
    throw new FishingError('email', '账号已切换，请重新登录。')
  pendingMail.value = address
}
export async function verifyBinding(code: string, original = false) {
  const current = identity.value?.id
  const email = original ? identity.value?.email : pendingMail.value
  if (!current || !pendingMail.value || !email || !/^\d{6,10}$/.test(code.trim()))
    throw new FishingError('otp', '请填写邮件中的验证码。')
  const { data, error } = await fishing.auth.verifyOtp({
    email,
    token: code.trim(),
    type: 'email_change'
  })
  if (error) throw new FishingError(error.code || 'otp', '无法验证邮箱，请检查验证码。')
  if (data.user && data.user.id !== current) {
    await signOut()
    throw new FishingError('email', '账号不匹配，请重新登录。')
  }
}
export async function finishLink() {
  const url = new URL(location.href)
  const code = url.searchParams.get('code')
  if (!code && !url.searchParams.has('error')) return
  history.replaceState(null, '', url.pathname + '#/auth/account')
  if (!code) return
  const prior = (await fishing.auth.getSession()).data.session?.user.id
  const { data, error } = await fishing.auth.exchangeCodeForSession(code)
  if (error || !prior || data.user?.id !== prior) {
    if (!error) await signOut()
    return
  }
}
