<template>
  <ManagementWorkspace
    ref="management"
    page-class="catalog"
    :title="pageTitle"
    :description="page.description"
    :eyebrow="groupTitle[page.group]"
    :icon="String(route.meta.icon || page.icon)"
    density="compact"
    v-model="filters"
    :api-fn="load"
    :columns-factory="tableColumns"
    :enable-cache="false"
    :search-items="search"
    @reset="resetScope"
    :header-actions="headerActions"
    :selection-actions="selectionActions"
    :search-bar-props="{
      showExpand: search.length > visibleFilters,
      defaultExpanded: false,
      span:
        search.length > visibleFilters
          ? 24 / (visibleFilters + 1)
          : scopeField && page.kinds
            ? 5
            : page.kinds
              ? 6
              : 7,
      labelWidth: waterList ? '46px' : '70px'
    }"
    :table-props="{
      rowKey: section === 'spots' || section === 'reports' ? itemKey : 'id',
      stripe: false,
      emptyText: '暂无匹配的记录',
      emptyDescription: '可调整筛选条件或重置查询。'
    }"
  >
    <template #feedback><slot name="feedback" /></template>
    <template v-if="segments.length > 1 || $slots.distance" #context>
      <div class="mb-3 flex shrink-0 flex-wrap items-center gap-3" data-testid="water-scope">
        <ManagementSectionSwitcher
          v-if="segments.length > 1"
          label="管理内容"
          :model-value="initialScope"
          :options="segments"
          @update:model-value="changeSegment"
        />
        <ElButton
          v-if="segments.length > 1 && initialScope"
          link
          type="primary"
          aria-label="清除管理内容"
          @click="changeSegment('')"
        >
          <ArtSvgIcon icon="ri:close-line" />清除
        </ElButton>
        <slot name="distance" />
      </div>
    </template>
    <slot />
    <BatchDialog
      v-if="selectionActions.length"
      ref="batchDialog"
      :section="section"
      :origin="origin"
      @changed="afterBatch"
    />
    <WaterCaseDrawer
      v-if="section === 'reports'"
      ref="waterDrawer"
      @changed="tableRef?.refreshData()"
    />
    <ReviewDrawer
      :key="detailSection"
      ref="drawer"
      :origin="origin"
      :section="detailSection"
      @saved="tableRef?.refreshData()"
    />
  </ManagementWorkspace>
</template>
<script setup lang="tsx">
  import type { VNodeChild } from 'vue'
  import { useListScope } from './use-list-scope'
  import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
  import type { ArtTableQueryHeaderAction } from '@/components/core/tables/art-table-query/index.vue'
  import type { ColumnOption } from '@/types'
  import { ManagementWorkspace, ManagementSectionSwitcher } from '@/management'
  import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
  import BusinessTableRowActions from '@/components/business/business-table-row-actions/index.vue'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import type { Row } from '@fishing/api/catalog'
  import { useReviewProgress } from './use-review-progress'
  import type { Point } from '@fishing/api/places'
  import { isPendingPublication, label, rowSection, sections } from '@fishing/domain/catalog'
  import WaterCaseDrawer from '../reports/modules/water-case-drawer.vue'
  import ReviewDrawer from './review-drawer.vue'
  import BatchDialog from './batch-dialog.vue'
  import { useBatchActions } from './use-batch-actions'
  const {
    section,
    columns,
    rowActions,
    headerActions,
    actionWidth = 82,
    origin,
    topic,
    keywordPlaceholder = '搜索内容或钓友'
  } = defineProps<{
    section: string
    columns: () => ColumnOption<Row>[]
    headerActions?: ArtTableQueryHeaderAction[]
    rowActions?: (row: Row) => VNodeChild
    actionWidth?: number
    origin?: Point
    topic?: string
    keywordPlaceholder?: string
  }>()
  const groupTitle: Record<string, string> = {
    community: 'COMMUNITY MODERATION',
    waters: 'FISHING WATERS',
    system: 'ADMINISTRATION'
  }
  const page = sections[section],
    route = useRoute()
  const { scopeField, spotTypes, initialScope, segments, changeSegment, resetScope } = useListScope(
    section,
    applyFilter
  )
  const itemKey = (row: Record<string, unknown>) =>
    (row.waterCase ? 'water' : rowSection(section, String(row.kind))) + ':' + row.id
  function applyFilter() {
    tableRef.value?.clearSelection()
    void nextTick(() => tableRef.value?.getData())
  }
  const pageTitle = computed(() =>
    ['comments', 'updates', 'discussions'].includes(section)
      ? page.title
      : String(route.meta.title || page.title)
  )
  const waterDrawer = ref<InstanceType<typeof WaterCaseDrawer>>()
  const drawer = ref<InstanceType<typeof ReviewDrawer>>()
  const detailSection = ref(section)
  const management = ref<InstanceType<typeof ManagementWorkspace>>()
  const tableRef = computed(() => management.value?.table)
  const { batchDialog, selectionColumns, selectionActions } = useBatchActions<Row>(section)
  function afterBatch(removed: boolean) {
    tableRef.value?.clearSelection()
    if (removed) void tableRef.value?.refreshRemove()
    else void tableRef.value?.refreshData()
  }
  const waterList = section === 'spots' || section === 'leads'
  const availableStates = computed(() =>
    spotTypes.value ? [...new Set([...page.states, ...sections.leads.states])] : page.states
  )
  const filters = ref({
    ...(scopeField.value ? { scope: initialScope } : {}),
    water_type: '',
    fishing_status: '',
    keyword: typeof route.query.author === 'string' ? route.query.author : '',
    state: availableStates.value.includes(String(route.query.state))
      ? String(route.query.state)
      : '',
    kind: spotTypes.value && route.query.tab === 'leads' ? 'lead' : ''
  })
  const waterTypes = useDictionaryOptions('waterType'),
    fishingStatuses = useDictionaryOptions('fishingStatus')
  const states = useDictionaryOptions('fishingState'),
    kinds = useDictionaryOptions(section === 'posts' ? 'postKind' : 'fishingKind')
  const options = (values: string[], source: typeof states) =>
    source.length
      ? source.filter((o) => values.includes(o.value))
      : values.map((value) => ({ label: label(value), value }))
  // Pro reserves one grid slot for the search controls when collapsed.
  const visibleFilters = waterList ? (spotTypes.value ? 3 : 2) : 4
  const search = computed(() => {
    const fields: SearchFormItem[] = [
      {
        key: 'keyword',
        label: '关键词',
        span: waterList ? 5 : undefined,
        labelWidth: waterList ? '58px' : undefined,
        type: 'input',
        props: {
          placeholder: keywordPlaceholder,
          maxlength: 100,
          clearable: true
        }
      }
    ]
    if (scopeField.value) fields.push(scopeField.value)
    if (spotTypes.value)
      fields.push({
        key: 'kind',
        type: 'select',
        label: '钓位类型',
        span: 4,
        labelWidth: '70px',
        props: {
          options: [
            { label: '共享钓位', value: 'spot' },
            { label: sections.leads.title, value: 'lead' }
          ],
          clearable: true,
          placeholder: '请选择',
          onChange: applyFilter
        }
      })
    if (availableStates.value.length)
      fields.push({
        key: 'state',
        label: '状态',
        type: 'select',
        props: {
          options: options(availableStates.value, states).map((option) =>
            isPendingPublication(section, String(option.value))
              ? { ...option, label: '待审核' }
              : option
          ),
          clearable: true,
          placeholder: '请选择'
        }
      })
    if (page.kinds)
      fields.push({
        key: 'kind',
        label: section === 'reports' ? '举报对象' : '类型',
        type: 'select',
        props: { options: options(page.kinds, kinds), clearable: true, placeholder: '请选择' }
      })
    if (waterList)
      fields.push(
        {
          key: 'water_type',
          label: '水域',
          type: 'select',
          props: { options: waterTypes, clearable: true, placeholder: '请选择' }
        },
        {
          key: 'fishing_status',
          labelWidth: '70px',
          label: '垂钓状态',
          span: 4,
          type: 'select',
          props: { options: fishingStatuses, clearable: true, placeholder: '请选择' }
        }
      )
    return fields.length > visibleFilters
      ? fields.map((field) => ({ ...field, span: field.span ?? 4 }))
      : fields
  })

  const getPage = useReviewProgress(() => void tableRef.value?.refreshUpdate())
  async function load(params: Record<string, unknown>) {
    const query = { ...params }
    delete query.scope
    return getPage(section, {
      ...query,
      ...(section === 'reports' ? { include_water: !params.scope && !params.kind } : {}),
      ...(section === 'spots'
        ? {
            include_leads: spotTypes.value,
            include_related:
              !initialScope && !params.kind && !params.water_type && !params.fishing_status
          }
        : {}),
      ...(origin ? { origin } : {}),
      ...(topic ? { topic } : {})
    })
  }
  async function openDetail(item: Row | string, processing = false) {
    if (typeof item !== 'string' && item.waterCase) return waterDrawer.value?.open(item.waterCase)
    const target = typeof item === 'string' ? section : rowSection(section, item.kind)
    if (target !== detailSection.value) {
      detailSection.value = target
      await nextTick()
    }
    return drawer.value?.handleOpen(typeof item === 'string' ? item : item.id, processing)
  }
  function tableColumns(): ColumnOption<Row>[] {
    return [
      ...selectionColumns.value,
      ...columns(),
      {
        prop: 'operation',
        label: '操作',
        fixed: 'right',
        width: actionWidth,
        formatter: (row: Row) => (
          <BusinessTableRowActions>
            <ArtButtonTable
              type="view"
              permission={rowSection(section, row.kind) + ':View'}
              label={
                row.waterCase && !row.waterCase.self && row.state === 'pending'
                  ? '查看并处理'
                  : '查看'
              }
              icon="ri:eye-line"
              onClick={() => openDetail(row)}
            />
            {!row.waterCase && rowActions?.(row)}
          </BusinessTableRowActions>
        )
      }
    ]
  }
  function refreshCreate() {
    filters.value = {
      ...filters.value,
      keyword: '',
      state: '',
      kind: '',
      water_type: '',
      fishing_status: ''
    }
    nextTick(() => tableRef.value?.refreshCreate())
  }
  defineExpose({
    openDetail,
    refreshCreate,
    refresh: () => tableRef.value?.refreshData(),
    refreshRemove: () => tableRef.value?.refreshRemove()
  })
</script>
