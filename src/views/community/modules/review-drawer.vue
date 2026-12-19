<template>
  <ArtDrawer ref="drawer" :loading="loading" :confirm-disabled="!ready" size="min(760px, 100vw)">
    <ArtAsyncState :error="loadError" :min-height="280" @retry="reload">
      <div class="business-workspace-page">
        <template v-if="detail">
          <ElAlert
            v-if="detail.reviewPhase === 'automatic'"
            type="info"
            :closable="false"
            title="AI 正在审核这条评论，合规后自动发布。需要人工复核时会在列表中提示。"
          />
          <ElAlert
            v-if="detail.reviewReason"
            type="warning"
            :closable="false"
            show-icon
            :title="detail.reviewReason"
          />
          <ElAlert
            v-if="section === 'comments' && detail.status === 'hidden' && !staff?.postComments"
            type="warning"
            :closable="false"
            title="当前评论已隐藏。钓友圈重新开启评论后才能恢复。"
          />
          <ElAlert
            v-if="
              detail.self &&
              detail.reviewPhase !== 'automatic' &&
              section !== 'history' &&
              (processing || awaitingPublication || (detail.report && detail.status === 'pending'))
            "
            type="info"
            :closable="false"
            show-icon
            :title="
              detail.report
                ? '你是举报提交人或被举报内容的作者。为避免自审，站点管理员也需由另一位审核员处理这条举报。'
                : section === 'users'
                  ? '不能更改自己的权限。'
                  : awaitingPublication
                    ? '你不能审核自己提交的内容。请另一位审核员点「审核发布」，选择「通过并发布」并填写处理说明。'
                    : '与当前账号相关，请交由其他审核员处理。'
            "
          >
            <template
              v-if="
                (awaitingPublication || (detail.report && detail.status === 'pending')) &&
                staff?.owner &&
                hasAuth('users:Manage') &&
                router.hasRoute('Fishing_users')
              "
            >
              可在可信成员的「更多 → 权限与发言限制」中授予审核权限。
              <ElButton link type="primary" @click="router.push(sectionTarget('users'))">
                前往钓友管理
              </ElButton>
            </template>
          </ElAlert>
          <ArtSectionCard v-if="detail.report" title="举报说明">
            <div class="grid gap-3">
              <ArtDescriptions
                :columns="1"
                :tablet-columns="1"
                :label-width="108"
                :data="detail.report"
                :items="[
                  { key: 'reason', label: '举报原因', value: detail.report.reason },
                  { key: 'status', label: '处理状态' },
                  ...(detail.report.resolution
                    ? [{ key: 'resolution', label: '处理结果', value: detail.report.resolution }]
                    : [])
                ]"
              >
                <template #item-status
                  ><ElTag :type="tone(detail.status)" round>{{
                    dictionaryLabel('fishingState', detail.status)
                  }}</ElTag></template
                >
              </ArtDescriptions>
              <ElAlert
                v-if="detail.report.changed && detail.status === 'pending'"
                type="warning"
                :closable="false"
                title="内容已在举报后更新，请按当前版本复核。"
              />
              <ElAlert
                v-if="detail.status === 'pending' && detail.report.hidden"
                type="info"
                :closable="false"
                title="内容已隐藏。确认举报成立会维持隐藏，驳回这条举报也不会撤销此前的隐藏决定。"
              />
              <ElAlert
                v-else-if="detail.status === 'pending' && !detail.report.available"
                type="info"
                :closable="false"
                title="被举报内容已隐藏或不可用。可由无关审核员按内容不可用结案，原内容状态不变。"
              />
              <div
                v-if="
                  !processing &&
                  !detail.self &&
                  detail.status === 'pending' &&
                  hasAuth('reports:Manage')
                "
              >
                <ElButton type="primary" plain @click="processing = true">处理举报</ElButton>
              </div>
            </div>
          </ArtSectionCard>
          <UserDetail v-if="section === 'users' && staff?.owner" :detail="detail" />
          <ContentEvidence
            v-else
            :item="detail.content"
            :heading="
              detail.original ? '本次修改' : detail.report ? '当前内容' : page.heading + '详情'
            "
            :title-label="detail.report ? '内容' : page.heading"
            :history="section === 'history'"
            @unavailable="mediaFailed = true"
          />
          <ContentEvidence
            v-if="detail.original"
            :item="detail.original"
            heading="原发布版本"
            title-label="原内容"
            @unavailable="mediaFailed = true"
          />
          <div
            v-if="processing && section === 'users' && detail.content.handle"
            class="flex flex-wrap gap-4"
          >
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
            :title="processing ? '附件加载失败，请重新打开详情后再审核。' : '部分附件暂不可用。'"
            :closable="false"
          />
        </template>
        <ArtSectionCard
          v-if="readOnlyDecisions.length"
          title="处理决定"
          subtitle="当前账号仅可查看。由另一位审核员核对内容、选择处理方式并填写说明后，决定才生效。"
        >
          <ElRadioGroup disabled aria-label="其他审核员可选的处理方式">
            <ElRadio v-for="choice in readOnlyDecisions" :key="choice.code" :value="choice.code">{{
              choice.title
            }}</ElRadio>
          </ElRadioGroup>
        </ArtSectionCard>
        <ArtSectionCard v-if="actions.length" title="处理决定" :subtitle="hint">
          <ArtForm
            v-model="form"
            root-class="p-0!"
            label-position="top"
            :span="24"
            :items="items"
          />
          <div v-if="selectableImages.length" class="mb-4 grid gap-2">
            <div class="font-medium">标记违规图片（选填）</div>
            <p class="text-sm text-g-700"
              >只勾选图片本身违规的项。提交决定后，系统会拦截相同图片。仅文字违规时请留空。</p
            >
            <ElCheckboxGroup
              v-model="blockedImages"
              aria-label="标记违规图片"
              class="flex flex-wrap gap-3"
              :disabled="busy || stale"
            >
              <ElCheckbox
                v-for="file in selectableImages"
                :key="file.id"
                :value="file.id"
                class="h-auto!"
              >
                <span class="inline-flex items-center gap-2"
                  ><img
                    :src="file.url"
                    width="56"
                    height="56"
                    alt=""
                    class="size-14 rounded-md object-cover"
                  />图片 {{ file.index + 1 }}</span
                >
              </ElCheckbox>
            </ElCheckboxGroup>
          </div>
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
  import { requiredText } from '@fishing/domain/form-validation'
  import { storeToRefs } from 'pinia'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import type { ArtDrawerExpose } from '@/components/core/drawers/art-drawer/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { ElMessage } from 'element-plus'
  import { feedback, FishingError } from '@fishing/api/client'
  import type { Point } from '@fishing/api/places'
  import { review, releaseReview, submitReview, type Review } from '@fishing/api/catalog'
  import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
  import { useAuth } from '@/hooks/core/useAuth'
  import { dictionaryLabel } from '@fishing/api/dictionaries'
  import {
    decisions,
    isPendingPublication,
    sections,
    sectionTarget,
    tone
  } from '@fishing/domain/catalog'
  import ContentEvidence from './content-evidence.vue'
  import UserDetail from '@fishing/views/system/users/modules/user-detail.vue'
  const { staff } = storeToRefs(useFishingUserStore())

  const { section, origin } = defineProps<{ section: string; origin?: Point }>()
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
  const processing = ref(false)
  const awaitingPublication = computed(() =>
    isPendingPublication(section, detail.value?.status || '')
  )
  const decisionLabels = useDictionaryOptions('fishingDecision')
  const readOnlyDecisions = computed(() => {
    const d = detail.value
    return d?.report && d.self && d.status === 'pending'
      ? decisions('reports', d.status, !!staff.value?.owner, false, d.report)
      : []
  })
  const actions = computed(() => {
    if (!processing.value) return []
    if (!hasAuth(section + ':Manage')) return []
    const d = detail.value
    if (d && section === 'comments' && d.status === 'hidden' && !staff.value?.postComments)
      return []
    if (!d || d.reviewPhase === 'automatic') return []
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
        title:
          section === 'reports'
            ? item.title
            : code === 'approve' && awaitingPublication.value
              ? '通过并发布'
              : decisionLabels.find((option) => option.value === code)?.label || item.title
      }
    })
  })
  const active = computed(() => actions.value.find((a) => a.code === form.value.decision))
  const blockedImages = ref<string[]>([])
  const selectableImages = computed(() => {
    if (
      !detail.value ||
      mediaFailed.value ||
      !['hide', 'hidden', 'rejected'].includes(active.value?.code || '')
    )
      return []
    return detail.value.content.media
      .map((file, index) => ({ ...file, index }))
      .filter((file) => file.id && file.url && !file.video)
  })
  watch(
    () => form.value.decision,
    () => {
      blockedImages.value = []
    }
  )
  watch(
    blockedImages,
    () => {
      requestId = ''
      saveError.value = ''
    },
    { deep: true }
  )
  const ready = computed(
    () =>
      !stale.value &&
      !loading.value &&
      !!active.value &&
      !!form.value.reason.trim() &&
      (!mediaFailed.value || !['published', 'dismiss', 'hide'].includes(form.value.decision))
  )
  const hints: Record<string, string> = {
    users: '授权立即生效。限制发言不会删除历史内容，撤销审核员资格后才能限制发言。',
    reports:
      '提交举报不会自动隐藏内容。确认成立后才隐藏，驳回则保留内容。处理说明会反馈给举报人，隐藏说明也对作者可见。',
    leads: '重新核验不会直接发布。'
  }
  const hint = computed(() =>
    detail.value?.report?.hidden
      ? '请核对当前版本。无需重复隐藏，处理说明会反馈给举报人。'
      : detail.value?.report && !detail.value.report.available
        ? '请说明结案原因，举报人可查看处理说明。'
        : hints[section] || '说明可能对作者可见，请写清原因，避免包含个人信息。'
  )
  const items = computed<FormItem[]>(() => [
    {
      key: 'decision',
      label: '操作',
      formItemProps: requiredText('请选择处理方式'),
      type: section === 'reports' ? 'radioGroup' : 'select',
      props: {
        options: actions.value.map((a) => ({ label: a.title, value: a.code })),
        placeholder: '请选择处理方式',
        disabled: busy.value || stale.value
      }
    },
    {
      key: 'reason',
      label: '处理说明',
      formItemProps: requiredText('请填写处理说明'),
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
    if (author) void router.push(sectionTarget(key, { author }))
  }
  function clear() {
    version++
    releaseReview(detail.value)
    detail.value = undefined
    saveError.value = ''
    loadError.value = ''
    stale.value = false
    blockedImages.value = []
    form.value = { decision: '', reason: '' }
    mediaFailed.value = false
    requestId = ''
  }
  async function reload() {
    clear()
    const batch = version
    loading.value = true
    try {
      const result = await review(section, id, origin, staff.value?.id)
      if (batch !== version) return releaseReview(result)
      detail.value = result
      mediaFailed.value =
        result.content.mediaUnavailable ||
        !!result.original?.mediaUnavailable ||
        [...result.content.media, ...(result.original?.media || [])].some((m) => !m.url)
    } catch (e) {
      if (batch === version) loadError.value = feedback(e)
    } finally {
      if (batch === version) loading.value = false
    }
  }
  async function handleOpen(target: string, permissions = false) {
    processing.value = permissions
    id = target
    clear()
    await drawer.value?.handleOpen(
      { id },
      {
        title: permissions
          ? section === 'users'
            ? '权限与发言限制'
            : section === 'reports'
              ? '处理举报'
              : '审核与处理'
          : page.title,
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
        requestId,
        selectableImages.value.length && blockedImages.value.length
          ? { blocked_images: [...blockedImages.value] }
          : undefined
      )
      ElMessage.success(
        awaitingPublication.value && active.value?.code === 'published'
          ? '审核通过，已发布'
          : '处理结果已保存'
      )
      emit('saved')
      return true
    } catch (e) {
      stale.value =
        e instanceof FishingError &&
        ['REVIEW_CONFLICT', 'INVALID_TRANSITION', 'NOT_FOUND', 'ZONE_CONFLICT'].includes(e.code)
      if (stale.value) {
        loadError.value = feedback(e)
        releaseReview(detail.value)
        detail.value = undefined
      } else saveError.value = feedback(e)
      return false
    } finally {
      busy.value = false
    }
  }
  onBeforeUnmount(clear)
  defineExpose({ handleOpen })
</script>
