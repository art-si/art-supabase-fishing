<template>
  <ArtSectionCard title="登录与账号">
    <template #actions>
      <UserIdentityCell
        :name="detail.content.author || detail.content.title"
        :account="detail.content.handle"
        :avatar="detail.content.avatarUrl"
        :current="detail.self"
      />
    </template>
    <ArtDescriptions
      :data="detail"
      :items="login"
      :columns="2"
      :tablet-columns="2"
      :mobile-columns="1"
      :label-width="100"
    />
  </ArtSectionCard>
  <ArtSectionCard title="钓友资料">
    <ArtDescriptions
      :data="detail"
      :items="profile"
      :columns="2"
      :tablet-columns="2"
      :mobile-columns="1"
      :label-width="100"
    />
  </ArtSectionCard>
</template>
<script setup lang="ts">
  import { UserIdentityCell } from '@/management'
  import type { Review } from '@fishing/api/catalog'
  import { namesFor } from '@fishing/api/public-facts'
  import { displayTime, label } from '@fishing/domain/catalog'
  const { detail } = defineProps<{ detail: Review }>()
  const date = (v?: string) => (v && Number.isFinite(Date.parse(v)) ? displayTime(v) : '—')
  const field = (title: string, value?: string, span = 1) => ({
    key: title,
    label: title,
    value: value || '—',
    span
  })
  function channel(name: string, value?: string, confirmed?: string) {
    return [
      field(name, value || '未绑定'),
      field(name + '验证', !value ? '—' : confirmed ? '已验证 · ' + date(confirmed) : '未验证')
    ]
  }
  const login = computed(() => {
    const c = detail.contact
    const suspended = detail.status === 'suspended'
    const d = detail.content.details
    return [
      ...channel('手机号', c?.phone, c?.phoneConfirmedAt),
      ...channel('邮箱', c?.email, c?.emailConfirmedAt),
      field('账号角色', c?.roleName || label(c?.role || detail.status)),
      field('账号状态', suspended ? '已停用' : '正常'),
      field('最近登录', c?.lastSignInAt ? date(c.lastSignInAt) : '暂无记录'),
      field('注册时间', date(c?.registeredAt || detail.content.time)),
      field('评论权限', c?.commentLimited ? '个人限制' : '跟随社区'),
      field('发言权限', suspended ? '已停用' : d['限制发言至'] ? '限制发言' : '允许发言'),
      ...(suspended && c?.suspendedUntil ? [field('停用至', date(c.suspendedUntil), 2)] : []),
      ...(d['限制发言至']
        ? [field('限制发言至', date(d['限制发言至'])), field('限制原因', d['限制原因'])]
        : [])
    ]
  })
  const profile = computed(() => {
    const d = detail.content.details
    return [
      field('所在城市', detail.profile?.city || d['城市']),
      field('常用钓法', namesFor('fishingMethod', detail.profile?.method || d['常用钓法'] || '')),
      field('社区动态', d['社区动态']),
      field('共享钓位', d['共享钓位']),
      field('个人简介', detail.profile?.bio || detail.content.body, 2)
    ]
  })
</script>
