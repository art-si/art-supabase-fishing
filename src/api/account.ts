import { fishing, FishingError, isObject, rpc, str } from './client'
import { loginIdentifier } from '@fishing/domain/identity'
import type { Profile } from './catalog'

function myProfile(value: unknown, userId: string) {
  if (!isObject(value) || value.id !== userId || !str(value.handle) || !str(value.nickname))
    throw new FishingError('profile', '无法核对当前账号资料，请刷新后重试。')
  const avatar = isObject(value.avatar) ? value.avatar : null
  return {
    id: userId,
    handle: str(value.handle),
    nickname: str(value.nickname),
    city: str(value.city),
    method: str(value.method),
    bio: str(value.bio),
    avatar: avatar ? { id: str(avatar.id), path: str(avatar.path) } : null
  }
}
export type MyProfile = ReturnType<typeof myProfile>
export async function readMyProfile(userId: string) {
  const data = await rpc('fishing_read', 'profile')
  return myProfile(isObject(data) ? data.profile : null, userId)
}
export async function saveMyProfile(before: MyProfile, next: Profile, avatarId?: string | null) {
  // The server identifies the writer from the session. Omit untouched fields, including the avatar.
  const changes: Partial<Profile> & { avatar_id?: string | null } = {}
  for (const field of ['nickname', 'city', 'method', 'bio'] as const)
    if (next[field] !== before[field]) changes[field] = next[field]
  if (avatarId !== undefined) changes.avatar_id = avatarId
  if (!Object.keys(changes).length) return before
  return myProfile(await rpc('fishing_write', 'update_profile', changes), before.id)
}

export interface Staff {
  id: string
  name: string
  handle: string
  email: string
  owner: boolean
  canManageConfiguration: boolean
  menuOrdering: boolean
  menuLifecycle: boolean
  dictionaryManagement: boolean
  reviewerMenuRevision: number | null
  pages: string[]
  comments: boolean
  postComments: boolean
  spotComments: boolean
}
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
export async function signIn(identifier: string, secret: string, mode: 'password' | 'sms') {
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
}
export async function readAccountIdentity() {
  const { data: session } = await fishing.auth.getSession()
  if (!session.session) {
    return
  }
  const { data, error } = await fishing.auth.getUser()
  if (!data.user && error && error.status !== 401 && error.status !== 403)
    throw new FishingError('network', '请检查网络，再刷新账号状态。')
  if (error || !data.user) {
    throw new FishingError('session', '无法验证登录状态，请重新登录。')
  }
  return data.user
}
export async function readStaffProfile(userId: string) {
  const result = await rpc('fishing_moderation', 'access')
  if (!isObject(result) || result.allowed !== true) {
    return undefined
  }
  const profile = await rpc('fishing_admin', 'session')
  if (
    !isObject(profile) ||
    !isObject(profile.profile) ||
    profile.profile.id !== userId ||
    !Array.isArray(profile.pages)
  )
    throw new FishingError('identity', '账号校验未通过，请重新登录。')
  return {
    owner: profile.owner === true,
    canManageConfiguration: profile.canManageConfiguration === true,
    menuOrdering: profile.menuOrdering === true,
    menuLifecycle: profile.menuLifecycle === true,
    dictionaryManagement: profile.dictionaryManagement === true,
    reviewerMenuRevision:
      typeof profile.reviewerMenuRevision === 'number' &&
      Number.isSafeInteger(profile.reviewerMenuRevision)
        ? profile.reviewerMenuRevision
        : null,
    comments: profile.comments === true,
    postComments: profile.postComments === true,
    spotComments: profile.spotComments === true,
    profile: profile.profile,
    pages: profile.pages.filter((p): p is string => typeof p === 'string')
  }
}
export async function signOut() {
  try {
    const { error } = await fishing.auth.signOut({ scope: 'local' })
    if (error) throw new FishingError('logout', '请检查网络后重试退出。')
  } finally {
    window.sessionStorage.removeItem('fishing-console-auth')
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
