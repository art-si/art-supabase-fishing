<template>
  <div class="business-workspace-page">
    <BusinessWorkspaceHeader
      title="社区工作台"
      :description="who"
      icon="ri:dashboard-line"
      density="compact"
      refreshable
      :refresh-loading="loading"
      @refresh="refresh"
    />
    <ArtSectionCard title="待处理" :loading="loading" :error="error" @retry="refresh">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <router-link
          v-for="id in tasks"
          :key="id"
          :to="{ path: sectionPath(id), query: { state: 'pending' } }"
          class="flex flex-col gap-3 rounded-lg bg-g-100 p-4 hover:text-theme"
        >
          <span class="art-icon-label text-sm"
            ><ArtSvgIcon :icon="sections[id].icon" />{{ sections[id].title }}</span
          >
          <span class="flex items-center justify-between"
            ><strong class="text-3xl tabular-nums">{{ stats[id]?.waiting || 0 }}</strong
            ><ArtSvgIcon icon="ri:arrow-right-line"
          /></span>
        </router-link>
      </div>
    </ArtSectionCard>
    <ArtSectionCard
      v-if="!error"
      title="社区概况"
      subtitle="今日新增按北京时间统计，仅计入可管理的记录。"
      :loading="loading"
    >
      <template #actions
        ><ElTag :type="staff?.comments ? 'success' : 'info'">{{
          staff?.comments ? '评论已开启' : '评论已关闭'
        }}</ElTag></template
      >
      <ArtTable
        :data="rows"
        :columns="columns"
        :border="false"
        :stripe="false"
        height="auto"
        row-key="id"
      />
    </ArtSectionCard>
  </div>
</template>
<script setup lang="tsx">
  import { ElButton } from 'element-plus'
  import type { ColumnOption } from '@/types'
  import { overview, type Stats } from '@fishing/api/catalog'
  import { feedback } from '@fishing/api/client'
  import { sections, sectionPath } from '@fishing/domain/catalog'
  import { staff } from '@fishing/api/account'
  const router = useRouter(),
    stats = ref<Record<string, Stats>>({}),
    loading = ref(false),
    error = ref('')
  const tasks = ['reports', 'updates', 'posts', 'spots', 'zones']
  const who = computed(() =>
    [staff.value?.name, staff.value?.owner ? '站点管理员' : '审核员'].join(' · ')
  )
  const rows = computed(() =>
    Object.keys(sections)
      .filter((key) => staff.value?.pages.includes(key) && !['history', 'settings'].includes(key))
      .map((id) => ({
        id,
        name: sections[id].title,
        total: stats.value[id]?.total || 0,
        today: stats.value[id]?.today || 0
      }))
  )
  const columns: ColumnOption<{ name: string; id: string; total: number; today: number }>[] = [
    { prop: 'name', label: '业务', minWidth: 140 },
    { prop: 'total', label: '总量', minWidth: 110 },
    { prop: 'today', label: '今日新增', minWidth: 116 },
    {
      prop: 'operation',
      label: '操作',
      fixed: 'right',
      width: 100,
      formatter: (row) => (
        <ElButton type="primary" link onClick={() => router.push(sectionPath(row.id))}>
          进入
        </ElButton>
      )
    }
  ]
  async function refresh() {
    if (loading.value) return
    loading.value = true
    error.value = ''
    try {
      stats.value = await overview()
    } catch (e) {
      error.value = feedback(e)
    } finally {
      loading.value = false
    }
  }
  onMounted(refresh)
</script>
