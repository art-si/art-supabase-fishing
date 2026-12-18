<template>
  <div class="business-workspace-page art-full-height">
    <BusinessWorkspaceHeader
      :title="page.title"
      :description="page.description"
      :eyebrow="groupTitle[page.group]"
      :icon="page.icon"
      density="compact"
    >
      <template #actions><BusinessTableWorkspaceActions :table="tableRef" /></template>
    </BusinessWorkspaceHeader>
    <ElAlert
      v-if="['comments', 'discussions'].includes(section) && !staff?.comments"
      :closable="false"
      show-icon
      type="warning"
      title="全站评论已关闭。历史记录仍可审核，移动端不展示评论和附件。"
    />
    <div class="catalog-table business-workspace-content min-h-0 flex-1">
      <ArtTableQuery
        ref="tableRef"
        v-model="filters"
        class="h-full"
        focusable
        focus-scope-selector=".catalog-table"
        :api-fn="load"
        :columns-factory="columns"
        :enable-cache="false"
        :search-items="search"
        :search-bar-props="{ showExpand: false, span: 7 }"
        :table-header-props="{ layout: 'refresh,size' }"
        :table-props="{
          rowKey: 'id',
          stripe: false,
          emptyText: '暂无匹配的记录',
          emptyDescription: search.length ? '可调整筛选条件或重置查询。' : '请刷新后重试。'
        }"
      />
    </div>
    <ReviewDrawer ref="drawer" :section="section" @saved="tableRef?.refreshData()" />
  </div>
</template>
<script setup lang="tsx">
  import type { ColumnOption } from '@/types'
  import type { ArtTableQueryExpose } from '@/components/core/tables/art-table-query/index.vue'
  import type { SearchFormItem } from '@/components/core/forms/art-search-bar/index.vue'
  import { ElTag } from 'element-plus'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import { getPage, type Row } from '@fishing/api/catalog'
  import { staff } from '@fishing/api/account'
  import { displayTime, label, sections, tone } from '@fishing/domain/catalog'
  import ReviewDrawer from './review-drawer.vue'
  const { section } = defineProps<{ section: string }>()
  const groupTitle: Record<string, string> = {
    community: 'COMMUNITY MODERATION',
    waters: 'FISHING WATERS',
    system: 'ADMINISTRATION'
  }
  const page = sections[section],
    route = useRoute()
  const drawer = ref<InstanceType<typeof ReviewDrawer>>(),
    tableRef = ref<ArtTableQueryExpose>()
  const filters = ref({
    keyword: typeof route.query.author === 'string' ? route.query.author : '',
    state: page.states.includes(String(route.query.state)) ? String(route.query.state) : '',
    kind: ''
  })
  const options = (values: string[]) => values.map((value) => ({ label: label(value), value }))
  const search: SearchFormItem[] =
    section === 'settings'
      ? []
      : [
          {
            key: 'keyword',
            label: '关键词',
            type: 'input',
            props: {
              placeholder:
                section === 'users'
                  ? '昵称、钓友号、完整手机或邮箱'
                  : section === 'reports'
                    ? '问题说明、处理结果'
                    : '搜索内容或钓友',
              maxlength: 100,
              clearable: true
            }
          }
        ]
  if (page.states.length)
    search.push({
      key: 'state',
      label: '状态',
      type: 'select',
      props: { options: options(page.states), clearable: true, placeholder: '全部状态' }
    })
  if (page.kinds)
    search.push({
      key: 'kind',
      label: '类型',
      type: 'select',
      props: { options: options(page.kinds), clearable: true, placeholder: '全部类型' }
    })
  function load(params: Record<string, unknown>) {
    return getPage(section, params)
  }
  function columns(): ColumnOption<Row>[] {
    const items: ColumnOption<Row>[] = [
      {
        prop: 'title',
        label: page.heading,
        minWidth: 240,
        formatter: (row) => (
          <div class="py-1">
            <p class="line-clamp-2 break-all font-semibold text-g-900" title={row.title}>
              {row.title || '未填写标题'}
            </p>
            {row.summary && row.summary !== row.title && (
              <p class="mt-1 line-clamp-2 break-all text-xs text-g-700">{row.summary}</p>
            )}
          </div>
        )
      }
    ]
    if (page.kinds)
      items.push({ prop: 'kind', label: '类型', width: 114, formatter: (row) => label(row.kind) })
    if (!['reports', 'users', 'leads', 'official', 'settings'].includes(section))
      items.push({
        prop: 'author',
        label: section === 'history' ? '处理人' : '发布者',
        minWidth: 160,
        formatter: (row) => (
          <div>
            <p class="line-clamp-1 break-all" title={row.author}>
              {row.author || '已注销'}
            </p>
            <span class="text-xs text-g-600">{row.handle}</span>
          </div>
        )
      })
    items.push({
      prop: 'state',
      label: section === 'history' ? '处理结果' : '状态',
      minWidth: section === 'history' ? 165 : 120,
      formatter: (row) => <ElTag type={tone(row.state)}>{label(row.state)}</ElTag>
    })
    if (section !== 'settings')
      items.push({
        prop: 'created_at',
        label:
          section === 'users'
            ? '注册时间'
            : section === 'leads'
              ? '核验时间'
              : section === 'history'
                ? '操作时间'
                : '提交时间',
        width: 180,
        formatter: (row) => displayTime(row.created_at)
      })
    items.push({
      prop: 'operation',
      label: '操作',
      fixed: 'right',
      width: 110,
      formatter: (row) => (
        <ArtButtonTable
          type="view"
          showLabel
          permission={section + ':View'}
          label={row.state === 'pending' ? '审核' : '查看'}
          icon={row.state === 'pending' ? 'ri:checkbox-circle-line' : 'ri:eye-line'}
          onClick={() => drawer.value?.handleOpen(row.id)}
        />
      )
    })
    return items
  }
</script>
