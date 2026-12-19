<template>
  <ArtException :btn-events="retry" :secondary-btn-events="logout" :data="notice" />
</template>

<script setup lang="ts">
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import ArtException from '@/components/core/views/exception/art-exception.vue'
  import unavailableImage from '@imgs/svg/500.svg'
  import { retryRouteWithFreshDocument } from '@/router/guards/error-recovery'
  import { resolveRouteInitializationTarget } from '@/router/guards/route-initialization'
  const userStore = useFishingUserStore()
  const { logout } = userStore

  const route = useRoute()
  const retry = () =>
    retryRouteWithFreshDocument(resolveRouteInitializationTarget(route.query.redirect))
  const notice = {
    title: '500',
    heading: '暂时无法打开管理页面',
    statusLabel: '页面加载失败',
    desc: '钓友集管理后台可能刚刚更新，或者网络连接已中断。',
    hint: '请检查网络后重试，无需重复提交登录密码。',
    btnText: '重新打开页面',
    secondaryBtnText: '退出登录',
    supportText: '多次重试仍无法打开时，请联系站点管理员。',
    visualLabel: '钓友集社区管理',
    icon: 'ri:server-line',
    primaryIcon: 'ri:restart-line',
    secondaryIcon: 'ri:logout-box-r-line',
    tone: 'danger' as const,
    imgUrl: unavailableImage
  }
</script>
