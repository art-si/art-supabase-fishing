<template><CatalogList :key="route.fullPath" :section="String(route.meta.section)" /></template>
<script setup lang="ts">
  import CatalogList from './modules/catalog-list.vue'
  const route = useRoute()
</script>
