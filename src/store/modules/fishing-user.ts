import { computed, onScopeDispose, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import type { User } from '@supabase/supabase-js'
import type { SessionEffects } from '@/router/session'
import {
  readAccountIdentity,
  readStaffProfile,
  sendCode,
  signIn,
  signOut,
  type MyProfile,
  type Staff
} from '@fishing/api/account'
import { fishing, FishingError, isObject, str } from '@fishing/api/client'
import { resetDictionaries } from '@fishing/api/dictionaries'
import { loginIdentifier } from '@fishing/domain/identity'

type CloseReason = 'logout' | 'expired'

export const useFishingUserStore = defineStore('fishing-user', () => {
  const staff = shallowRef<Staff>()
  const avatarUrl = shallowRef('')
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
  const staffRole = computed(() =>
    staff.value?.canManageConfiguration
      ? '平台管理员'
      : staff.value?.owner
        ? '站点管理员'
        : '审核员'
  )
  const identity = shallowRef<User>()
  const pendingMail = shallowRef('')
  async function authenticate(identifier: string, secret: string, mode: 'password' | 'sms') {
    await signIn(identifier, secret, mode)
    await restore()
  }
  async function restore() {
    let currentUser: User | undefined
    try {
      currentUser = await readAccountIdentity()
    } catch (error) {
      if (error instanceof FishingError && error.code === 'session') clearIdentity()
      throw error
    }
    if (!currentUser) {
      clearIdentity()
      return
    }
    if (staff.value && staff.value.id !== currentUser.id) {
      clearIdentity()
      window.dispatchEvent(new Event('fishing-access-changed'))
      return
    }
    identity.value = currentUser
    pendingMail.value = currentUser.new_email || ''
    const profile = await readStaffProfile(currentUser.id)
    if (!profile) {
      const hadAccess = !!staff.value
      refreshAvatar()
      staff.value = undefined
      if (hadAccess) window.dispatchEvent(new Event('fishing-access-changed'))
      return
    }
    refreshAvatar(profile.profile.avatar)
    staff.value = {
      id: currentUser.id,
      name: str(profile.profile.nickname) || str(profile.profile.handle),
      handle: str(profile.profile.handle),
      email: currentUser.email || '',
      owner: profile.owner,
      canManageConfiguration: profile.canManageConfiguration,
      menuOrdering: profile.menuOrdering,
      menuLifecycle: profile.menuLifecycle,
      dictionaryManagement: profile.dictionaryManagement,
      reviewerMenuRevision: profile.reviewerMenuRevision,
      comments: profile.comments,
      postComments: profile.postComments,
      spotComments: profile.spotComments,
      pages: profile.pages
    }
  }
  function updateCommentStatus(accountId: string, enabled: boolean) {
    if (staff.value?.id === accountId) staff.value = { ...staff.value, comments: enabled }
  }
  function syncMyProfile(profile: MyProfile) {
    if (identity.value?.id !== profile.id) return
    if (staff.value?.id === profile.id)
      staff.value = { ...staff.value, name: profile.nickname, handle: profile.handle }
    refreshAvatar(profile.avatar)
  }
  function clearIdentity() {
    refreshAvatar()
    staff.value = undefined
    identity.value = undefined
    pendingMail.value = ''
  }
  async function requestBinding(email: string) {
    const address = loginIdentifier(email)?.email
    if (!identity.value) throw new FishingError('email', '请先登录后再绑定邮箱。')
    if (!address) throw new FishingError('email', '请输入有效的邮箱地址。')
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
  async function verifyBinding(code: string, original = false) {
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
      try {
        await signOut()
      } finally {
        clearIdentity()
      }
      throw new FishingError('email', '账号不匹配，请重新登录。')
    }
  }
  let currentEffects: SessionEffects | undefined
  let detach: (() => void) | undefined
  let closing = false

  function fishingCapabilityKey() {
    const info = staff.value
    return info
      ? JSON.stringify([
          info.id,
          info.owner,
          info.canManageConfiguration,
          info.menuOrdering,
          info.menuLifecycle,
          info.dictionaryManagement,
          info.reviewerMenuRevision,
          [...info.pages].sort()
        ])
      : ''
  }

  /** Clear only the local auth shell. The caller decides whether and where to navigate. */
  function clearFishingSession() {
    clearIdentity()
    resetDictionaries()
  }
  const shouldRevalidate = () => !closing && !!(staff.value || pendingMail.value)

  async function closeSession(reason: CloseReason) {
    clearFishingSession()
    await currentEffects?.closed(reason)
  }

  async function logout() {
    if (closing) return
    closing = true
    // Match Pro's sequencing: stop the shell before revoking the remote session.
    clearFishingSession()
    try {
      await signOut()
    } finally {
      try {
        await closeSession('logout')
      } finally {
        closing = false
      }
    }
  }

  function setupFishingSession(effects: SessionEffects) {
    detach?.()
    currentEffects = effects
    const controller = new AbortController()

    const expire = () => {
      if (!closing) void closeSession('expired').catch(() => {})
    }
    window.addEventListener('fishing-access-changed', expire, { signal: controller.signal })
    const { data } = fishing.auth.onAuthStateChange((event) => {
      // Keep async account/route actions out of the SDK auth callback.
      if (event === 'SIGNED_OUT' && identity.value)
        setTimeout(() => {
          if (!controller.signal.aborted && identity.value) expire()
        }, 0)
    })

    detach = () => {
      controller.abort()
      data.subscription.unsubscribe()
    }
  }

  onScopeDispose(() => {
    detach?.()
    refreshAvatar()
  })
  return {
    staff,
    identity,
    pendingMail,
    avatarUrl,
    staffRole,
    updateCommentStatus,
    syncMyProfile,
    authenticate,
    sendCode,
    restore,
    requestBinding,
    verifyBinding,
    fishingCapabilityKey,
    clearFishingSession,
    shouldRevalidate,
    logout,
    setupFishingSession
  }
})
