<template><CatalogList :key="route.fullPath" :section="section" /></template>
<script setup lang="ts">
  import { storeToRefs } from 'pinia'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { workspaceFor } from '@fishing/domain/catalog'
  import CatalogList from './modules/catalog-list.vue'
  const { staff } = storeToRefs(useFishingUserStore())

  const route = useRoute()
  const section = computed(() => {
    const id = String(route.meta.section)
    const tabs = workspaceFor(id)?.tabs.filter((key) => staff.value?.pages.includes(key))
    const tab = String(route.query.tab || '')
    return tabs?.includes(tab) ? tab : (tabs?.[0] ?? id)
  })
</script>
