<template>
  <ContentList
    v-if="section"
    :key="section + ':' + $route.fullPath"
    :section="section"
    :extra-columns="postColumns"
  />
</template>
<script setup lang="ts">
  import ContentList from '@fishing/views/community/modules/content-list.vue'
  import { useCatalogSection } from '@fishing/views/community/modules/use-catalog-section'
  import { postColumns } from './modules/columns'

  const section = useCatalogSection('posts')
</script>
