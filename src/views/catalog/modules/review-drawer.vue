<template>
  <ArtDrawer ref="drawer" :loading="loading" :confirm-disabled="!ready" size="min(760px, 100vw)">
    <ArtAsyncState :error="loadError" :min-height="280" @retry="reload">
      <div class="business-workspace-page">
        <template v-if="detail">
          <ElAlert
            v-if="section === 'comments' && detail.status === 'hidden' && !staff?.comments"
            type="warning"
            :closable="false"
            title="当前评论已隐藏。全站重新开启评论后才能恢复。"
          />
          <ElAlert
            v-if="detail.self && section !== 'history'"
            type="info"
            :closable="false"
            show-icon
            :title="
              section === 'users'
                ? '不能更改自己的权限。'
                : '与当前账号相关，请交由其他审核员处理。'
            "
          />
          <ArtSectionCard v-if="detail.report" title="举报说明">
            <template #actions
              ><ElTag :type="tone(detail.status)" round>{{ label(detail.status) }}</ElTag></template
            >
            <p class="whitespace-pre-wrap break-words">{{ detail.report.reason }}</p>
            <p v-if="detail.report.resolution" class="mt-3 break-words"
              >处理结果 · {{ detail.report.resolution }}</p
            >
            <ElAlert
              v-if="detail.report.changed"
              class="mt-3"
              type="warning"
              :closable="false"
              title="内容已在举报后更新，请按当前版本复核。"
            />
          </ArtSectionCard>
          <ContentEvidence
            :item="detail.content"
            :heading="
              detail.original ? '本次修改' : detail.report ? '当前内容' : page.heading + '详情'
            "
            @unavailable="mediaFailed = true"
          >
            <template #actions>
              <ElButton :disabled="busy || loading" @click="reload"
                ><ArtSvgIcon icon="ri:refresh-line" />重新读取</ElButton
              >
            </template>
          </ContentEvidence>
          <ContentEvidence
            v-if="detail.original"
            :item="detail.original"
            heading="原发布版本"
            @unavailable="mediaFailed = true"
          />
          <div v-if="section === 'users' && detail.content.handle" class="flex flex-wrap gap-4">
            <ElButton
              v-for="key in ['posts', 'comments', 'spots', 'discussions']"
              :key="key"
              link
              type="primary"
              @click="openAuthor(key)"
              >查看{{ sections[key].heading }}</ElButton
            >
          </div>
          <ElAlert
            v-if="mediaFailed"
            type="warning"
            title="附件加载失败，请重新读取后再通过或保留内容。"
            :closable="false"
          />
        </template>
        <ArtSectionCard v-if="actions.length" title="处理决定" :subtitle="hint">
          <ArtForm
            v-model="form"
            root-class="p-0!"
            label-position="top"
            :span="24"
            :items="items"
          />
          <ElAlert
            v-if="saveError"
            class="mb-3"
            type="error"
            :title="saveError"
            :closable="false"
            show-icon
          />
        </ArtSectionCard>
      </div>
    </ArtAsyncState>
  </ArtDrawer>
</template>
<script setup lang="ts">
  import type { ArtDrawerExpose } from '@/components/core/drawers/art-drawer/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { ElMessage } from 'element-plus'
  import { staff } from '@fishing/api/account'
  import { feedback, FishingError } from '@fishing/api/client'
  import { review, submitReview, type Review } from '@fishing/api/catalog'
  import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
  import { useAuth } from '@/hooks/core/useAuth'
  import { decisions, sections, sectionPath, label, tone } from '@fishing/domain/catalog'
  import ContentEvidence from './content-evidence.vue'
  const { section } = defineProps<{ section: string }>()
  const emit = defineEmits<{ saved: [] }>()
  const router = useRouter(),
    page = sections[section],
    drawer = ref<ArtDrawerExpose<{ id: string }>>()
  const detail = shallowRef<Review>(),
    loading = ref(false),
    busy = ref(false),
    mediaFailed = ref(false)
  const loadError = ref(''),
    saveError = ref(''),
    stale = ref(false),
    form = ref({ decision: '', reason: '' })
  let version = 0,
    id = '',
    requestId = ''
  const { hasAuth } = useAuth()
  const manageRole = ref(false)
  const decisionLabels = useDictionaryOptions('fishingDecision')
  const actions = computed(() => {
    if (section === 'users' && !manageRole.value) return []
    if (!hasAuth(section + ':Manage')) return []
    const d = detail.value
    if (d && section === 'comments' && d.status === 'hidden' && !staff.value?.comments) return []
    if (!d) return []
    return decisions(section, d.status, !!staff.value?.owner, d.self, d.report).map((item) => {
      const code =
        item.code === 'published'
          ? d.status === 'pending'
            ? 'approve'
            : 'restore'
          : item.code === 'rejected'
            ? 'reject'
            : item.code === 'hidden'
              ? section === 'official'
                ? 'remove_notice'
                : 'unpublish'
              : item.code
      return {
        ...item,
        title: decisionLabels.find((option) => option.value === code)?.label || item.title
      }
    })
  })
  const active = computed(() => actions.value.find((a) => a.code === form.value.decision))
  const ready = computed(
    () =>
      !stale.value &&
      !loading.value &&
      !!active.value &&
      !!form.value.reason.trim() &&
      (!mediaFailed.value || !['published', 'dismiss'].includes(form.value.decision))
  )
  const hints: Record<string, string> = {
    users: '授权立即生效。限制发言不会删除历史内容，撤销审核员资格后才能限制发言。',
    settings: '开关影响全站评论、回复、讨论和相关媒体，变更会记入操作记录。',
    reports: '处理说明对举报人可见，隐藏说明也会提供给作者。请勿泄露举报人信息。',
    leads: '重新核验不会直接发布。'
  }
  const hint = computed(
    () => hints[section] || '说明可能对作者可见，请写清原因，避免包含个人信息。'
  )
  const items = computed<FormItem[]>(() => [
    {
      key: 'decision',
      label: '操作',
      type: 'select',
      props: {
        options: actions.value.map((a) => ({ label: a.title, value: a.code })),
        placeholder: '请选择处理方式',
        disabled: busy.value || stale.value
      }
    },
    {
      key: 'reason',
      label: '处理说明',
      type: 'textarea',
      props: {
        maxlength: 500,
        rows: 3,
        showWordLimit: true,
        placeholder: '请填写处理依据，最多 500 字',
        disabled: busy.value || stale.value
      }
    }
  ])
  watch([actions, active], ([choices, choice]) => {
    drawer.value?.setOptions({
      showConfirmButton: choices.length > 0,
      cancelText: choices.length ? '取消' : '关闭',
      confirmText: choice?.title || '提交决定',
      showFormFocusButton: choices.length > 0
    })
  })
  watch(
    form,
    () => {
      requestId = ''
      if (!stale.value) saveError.value = ''
    },
    { deep: true }
  )
  function openAuthor(key: string) {
    const author = detail.value?.content.handle
    if (author) void router.push({ path: sectionPath(key), query: { author } })
  }
  function clear() {
    version++
    detail.value = undefined
    saveError.value = ''
    loadError.value = ''
    stale.value = false
    form.value = { decision: '', reason: '' }
    mediaFailed.value = false
    requestId = ''
  }
  async function reload() {
    clear()
    const batch = version
    loading.value = true
    try {
      const result = await review(section, id)
      if (batch !== version) return
      detail.value = result
      if (section === 'settings' && staff.value) {
        staff.value = { ...staff.value, comments: result.status === 'enabled' }
        form.value.decision = actions.value[0]?.code || ''
      }
      mediaFailed.value = [...result.content.media, ...(result.original?.media || [])].some(
        (m) => !m.url
      )
    } catch (e) {
      if (batch === version) loadError.value = feedback(e)
    } finally {
      if (batch === version) loading.value = false
    }
  }
  async function handleOpen(target: string, permissions = false) {
    manageRole.value = permissions
    id = target
    clear()
    await drawer.value?.handleOpen(
      { id },
      {
        title: permissions ? '权限与发言限制' : page.title,
        headerIcon: page.icon,
        subtitle: page.description,
        showConfirmButton: false,
        cancelText: '关闭',
        showFormFocusButton: false,
        onConfirm: submit,
        onOpen: reload,
        onClose: () => !busy.value,
        onReset: clear
      }
    )
  }
  async function submit() {
    if (!ready.value || busy.value || !detail.value || !active.value) return false
    busy.value = true
    saveError.value = ''
    requestId ||= crypto.randomUUID()
    try {
      await submitReview(
        section,
        detail.value,
        active.value.code,
        form.value.reason.trim(),
        requestId
      )
      if (section === 'settings' && staff.value)
        staff.value = { ...staff.value, comments: active.value.code === 'enable' }
      ElMessage.success('处理结果已保存')
      emit('saved')
      return true
    } catch (e) {
      stale.value =
        e instanceof FishingError &&
        ['REVIEW_CONFLICT', 'INVALID_TRANSITION', 'NOT_FOUND', 'ZONE_CONFLICT'].includes(e.code)
      saveError.value = feedback(e)
      return false
    } finally {
      busy.value = false
    }
  }
  onBeforeUnmount(clear)
  defineExpose({ handleOpen })
</script>
