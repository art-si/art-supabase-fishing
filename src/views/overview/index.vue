<template>
  <div class="business-workspace-page">
    <BusinessWorkspaceHeader
      title="社区工作台"
      :description="who"
      icon="ri:dashboard-line"
      eyebrow="COMMUNITY OVERVIEW"
      :tags="[
        {
          label: staff?.comments ? '评论已开启' : '评论已关闭',
          type: staff?.comments ? 'success' : 'info'
        }
      ]"
      :metrics="metrics"
      refreshable
      :refresh-loading="loading"
      @refresh="refresh"
      @metric-click="openQueue"
    />
    <ArtSectionCard
      title="社区概况"
      subtitle="今日新增按北京时间统计，仅计入可管理的记录。"
      :loading="loading"
      :error="error"
      @retry="refresh"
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
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import ArtSvgIcon from '@/components/core/base/art-svg-icon/index.vue'
  import type { BusinessWorkspaceMetric } from '@/components/business/business-workspace-header/index.vue'
  import type { ColumnOption } from '@/types'
  import { overview, type Stats } from '@fishing/api/catalog'
  import { feedback } from '@fishing/api/client'
  import { sections, sectionPath } from '@fishing/domain/catalog'
  import { staff, staffRole } from '@fishing/api/account'
  const router = useRouter(),
    stats = ref<Record<string, Stats>>({}),
    loading = ref(false),
    error = ref('')
  const queues = [
    ['reports', '待处理举报', 'danger'],
    ['posts', '待审动态', 'primary'],
    ['spots', '待审钓位', 'success'],
    ['updates', '待审修改稿', 'warning'],
    ['zones', '待审禁钓提醒', 'info']
  ] as const
  const metrics = computed<BusinessWorkspaceMetric[]>(() =>
    error.value
      ? []
      : queues
          .filter(([id]) => staff.value?.pages.includes(id))
          .map(([key, label, tone]) => ({
            key,
            label,
            tone,
            icon: sections[key].icon,
            interactive: true,
            loading: loading.value,
            value: stats.value[key]?.waiting ?? 0,
            description: '今日新增 ' + (stats.value[key]?.today ?? 0)
          }))
  )
  function openQueue({ key }: BusinessWorkspaceMetric) {
    if (key && staff.value?.pages.includes(key))
      void router.push({ path: sectionPath(key), query: { state: 'pending' } })
  }
  const who = computed(() => [staff.value?.name, staffRole()].join(' · '))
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
    {
      prop: 'name',
      label: '业务',
      minWidth: 150,
      formatter: (row) => (
        <span class="art-icon-label">
          <ArtSvgIcon class="text-theme" icon={sections[row.id].icon} />
          {row.name}
        </span>
      )
    },
    { prop: 'total', label: '总量', minWidth: 110 },
    { prop: 'today', label: '今日新增', minWidth: 116 },
    {
      prop: 'operation',
      label: '操作',
      fixed: 'right',
      width: 82,
      formatter: (row) => (
        <BusinessTableRowActions>
          <ArtButtonTable
            type="view"
            icon="ri:arrow-right-line"
            label="进入"
            permission={row.id + ':View'}
            onClick={() => router.push(sectionPath(row.id))}
          />
        </BusinessTableRowActions>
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
