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
  import { storeToRefs } from 'pinia'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import ArtSvgIcon from '@/components/core/base/art-svg-icon/index.vue'
  import type { BusinessWorkspaceMetric } from '@/components/business/business-workspace-header/index.vue'
  import type { ColumnOption } from '@/types'
  import { useMenuStore } from '@/store/modules/menu'
  import { overview, type Stats } from '@fishing/api/catalog'
  import { feedback } from '@fishing/api/client'
  import { sections, sectionTarget } from '@fishing/domain/catalog'
  const userStore = useFishingUserStore()
  const { staff, staffRole } = storeToRefs(userStore)

  const router = useRouter(),
    stats = ref<Record<string, Stats>>({}),
    loading = ref(false),
    error = ref('')
  const menuStore = useMenuStore()
  function canOpen(id: string) {
    if (!staff.value?.pages.includes(id)) return false
    const { path } = sectionTarget(id)
    return menuStore.menuList.some(
      (row) =>
        row.meta.canonicalPath === path ||
        row.children?.some((child) => child.meta.canonicalPath === path)
    )
  }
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
          .filter(([id]) => canOpen(id))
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
    if (key && canOpen(key))
      void router.push(
        sectionTarget(
          key,
          key === 'spots' ? { tab: 'spots', state: 'pending' } : { state: 'pending' }
        )
      )
  }
  const who = computed(() => [staff.value?.name, staffRole.value].join(' · '))
  const rows = computed(() =>
    Object.keys(sections)
      .filter((key) => canOpen(key) && key !== 'history')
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
            onClick={() => router.push(sectionTarget(row.id))}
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
      const accountId = staff.value?.id
      const result = await overview()
      if (!accountId || staff.value?.id !== accountId) return
      stats.value = result.stats
      userStore.updateCommentStatus(accountId, result.comments)
    } catch (e) {
      error.value = feedback(e)
    } finally {
      loading.value = false
    }
  }
  onMounted(refresh)
</script>
