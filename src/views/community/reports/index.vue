<template>
  <WaterCases v-if="$route.query.tab === 'water'" :key="$route.fullPath" />
  <ContentList v-else :key="$route.fullPath" section="reports" />
</template>

<script setup lang="ts">
  import ContentList from '@fishing/views/community/modules/content-list.vue'
  import WaterCases from './modules/water-cases.vue'
</script>
