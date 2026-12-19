<template>
  <ArtDialog ref="dialog" :confirm-disabled="!ready">
    <div class="grid min-w-0 gap-3">
      <ElAlert
        v-if="!finished"
        :closable="false"
        show-icon
        :type="removing ? 'warning' : 'info'"
        :title="hint"
      />
      <div class="flex flex-wrap items-center gap-2 text-sm" aria-live="polite">
        <strong>{{ entries.length }} 条已选</strong>
        <ElTag v-if="checking">正在核对内容…</ElTag>
        <ElTag v-else-if="!finished">待处理 {{ pending.length }} 条</ElTag>
        <ElTag v-if="success" type="success">已完成 {{ success }} 条</ElTag>
        <ElTag v-if="excluded" type="warning">未处理 {{ excluded }} 条</ElTag>
      </div>
      <ElScrollbar max-height="min(42vh, 430px)" class="rounded-lg border border-g-300">
        <ol class="divide-y divide-g-300">
          <li
            v-for="(entry, index) in entries"
            :key="entry.source + ':' + entry.row.id"
            class="grid gap-2 p-3 text-sm"
          >
            <div class="flex items-center gap-3">
              <span class="text-xs tabular-nums text-g-600">{{ index + 1 }}</span>
              <UserIdentityCell
                v-if="'state' in entry.row && entry.row.handle"
                class="min-w-0 flex-1"
                :name="entry.row.author || entry.row.title"
                :account="entry.row.handle"
                :avatar="entry.row.avatarUrl"
              />
              <strong v-else class="min-w-0 flex-1 break-all">{{
                'state' in entry.row
                  ? entry.row.title
                  : entry.row.category + ' · ' + entry.row.region
              }}</strong>
              <ElTag v-if="section === 'spots'" type="info" size="small">{{
                entry.source === 'spots' ? '共享钓位' : sections[entry.source].title
              }}</ElTag>
              <ElTag v-if="entry.done" type="success">已完成</ElTag>
              <ElTag v-else-if="entry.error" type="warning">未处理</ElTag>
              <ElTag v-else type="info">{{
                label('state' in entry.row ? entry.row.state : entry.row.status)
              }}</ElTag>
            </div>
            <p v-if="entry.error" class="break-all text-warning">{{ entry.error }}</p>
            <template v-if="entry.detail && section !== 'users'">
              <p v-if="entry.detail.report" class="break-all"
                >举报说明 · {{ entry.detail.report.reason }}</p
              >
              <p v-if="entry.detail.report?.changed" class="text-warning"
                >举报后内容已变更，请核对当前版本。</p
              >
              <p v-if="entry.detail.reviewReason">{{ entry.detail.reviewReason }}</p>
              <ContentEvidence
                :item="entry.detail.content"
                :heading="entry.detail.original ? '本次修改' : '当前内容'"
                :title-label="sections[entry.source].heading"
                @unavailable="mediaFailed(entry)"
              />
              <ContentEvidence
                v-if="entry.detail.original"
                :item="entry.detail.original"
                heading="原发布版本"
                title-label="原内容"
                @unavailable="mediaFailed(entry)"
              />
            </template>
            <p v-else-if="section !== 'users'" class="whitespace-pre-wrap break-all text-g-800">{{
              entry.caption
            }}</p>
          </li>
        </ol>
      </ElScrollbar>
      <ArtForm
        v-if="!finished"
        v-model="note"
        label-position="top"
        :items="fields"
        :span="24"
        root-class="p-0!"
      />
    </div>
  </ArtDialog>
</template>
<script setup lang="ts">
  import { requiredText } from '@fishing/domain/form-validation'
  import { ElMessage } from 'element-plus'
  import { UserIdentityCell } from '@/management'
  import { useAuth } from '@/hooks/core/useAuth'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { type Review, review, releaseReview, submitReview } from '@fishing/api/catalog'
  import { contentForm, deleteContent } from '@fishing/api/managed-content'
  import { decideWaterCase } from '@fishing/api/water-cases'
  import type { Point } from '@fishing/api/places'
  import { feedback, FishingError } from '@fishing/api/client'
  import { sections, label, deletionNotice } from '@fishing/domain/catalog'
  import {
    type BatchRow,
    type BatchCommand,
    batchSection,
    canBatch,
    commandInfo,
    decisionCode
  } from '@fishing/domain/batch'
  import ContentEvidence from './content-evidence.vue'

  interface Entry {
    row: BatchRow
    source: string
    detail?: Review
    caption: string
    token: string
    error: string
    done: boolean
  }
  const { section, origin } = defineProps<{ section: string; origin?: Point }>()
  const emit = defineEmits<{ changed: [removed: boolean] }>()
  const { staff } = storeToRefs(useFishingUserStore())
  const { hasAuth } = useAuth()
  const permission = (section === 'water' ? 'reports' : section) + ':Manage'
  const dialog = ref<ArtDialogExpose>()
  const entries = ref<Entry[]>([])
  const command = ref<BatchCommand>('delete')
  const removing = computed(() => command.value === 'delete')
  const note = ref({ reason: '' })
  const checking = ref(false),
    saving = ref(false),
    finished = ref(false)
  let sequence = 0
  let actor = ''
  const pending = computed(() => entries.value.filter((e) => !e.error && !e.done))
  const success = computed(() => entries.value.filter((e) => e.done).length)
  const excluded = computed(() => entries.value.filter((e) => e.error).length)
  const ready = computed(
    () =>
      !checking.value &&
      !saving.value &&
      !finished.value &&
      !!pending.value.length &&
      !!note.value.reason.trim() &&
      staff.value?.id === actor &&
      hasAuth(permission)
  )
  const hint = computed(() =>
    removing.value
      ? [
          ...new Set(
            entries.value
              .filter((entry) => entry.source !== 'water')
              .map((entry) => deletionNotice(entry.source))
          )
        ].join('')
      : section === 'water' || section === 'reports'
        ? '处理说明对提交人可见。请逐条核实，避免泄露个人信息。'
        : section === 'users'
          ? '本次调整只影响发言权限，已有内容将保留。'
          : '请逐条核对内容及附件。处理说明可能对作者可见。'
  )
  const fields = computed<FormItem[]>(() => [
    {
      key: 'reason',
      type: 'textarea',
      label: '处理说明',
      formItemProps: requiredText('请填写处理说明'),
      props: {
        placeholder: '填写本次批量操作的原因',
        maxlength: 500,
        rows: 2,
        showWordLimit: true,
        disabled: saving.value
      }
    }
  ])
  function allowed(entry: Entry) {
    return (
      staff.value?.id === actor &&
      hasAuth(permission) &&
      (section !== 'spots' || hasAuth(entry.source + ':Manage')) &&
      canBatch(entry.source, command.value, entry.row, staff.value, entry.detail)
    )
  }
  function mediaFailed(entry: Entry) {
    if (!entry.done && ['published', 'dismiss'].includes(decisionCode(command.value)))
      entry.error = '附件暂不可见，请单独复核。'
  }
  async function inspect(entry: Entry, version: number) {
    const row = entry.row
    if (!allowed(entry)) {
      entry.error = '当前状态或权限不适用，已跳过。'
      return
    }
    if (!('state' in row) || row.waterCase) return
    if (removing.value) {
      const form = await contentForm(entry.source, row)
      entry.caption = form.subject || '仅附件'
      entry.token = form.token
      return
    }
    const current = await review(entry.source, row.id, origin, actor)
    if (version !== sequence) return releaseReview(current)
    entry.detail = current
    if (
      current.status !== row.state ||
      (row.revision && current.revision && row.revision !== current.revision) ||
      (section === 'users' && (!current.token || current.content.handle !== row.handle))
    )
      throw new FishingError('REVIEW_CONFLICT', '')
    if (!allowed(entry)) {
      entry.error = current.self ? '本人相关内容须交其他审核员处理。' : '当前内容不支持这项操作。'
      return
    }
    if (
      [current.content, current.original].some(
        (item) => item?.mediaUnavailable || item?.media.some((m) => !m.url)
      )
    )
      mediaFailed(entry)
  }
  function clear() {
    sequence++
    for (const entry of entries.value) releaseReview(entry.detail)
    entries.value = []
    actor = ''
  }
  function handleOpen(key: BatchCommand, rows: BatchRow[]) {
    if (!staff.value || !hasAuth(permission) || !rows.length || actor) return
    const version = ++sequence
    actor = staff.value.id
    command.value = key
    note.value = { reason: '' }
    checking.value = true
    finished.value = false
    entries.value = rows.map((row) => ({
      row: 'state' in row && row.waterCase ? row.waterCase : row,
      source: batchSection(section, row),
      caption: 'state' in row ? row.body || row.title : row.summary,
      token: '',
      error: '',
      done: false
    }))
    const title = commandInfo(section, key).title
    void dialog.value?.handleOpen(undefined, {
      title: '批量' + title + ' · ' + (section === 'water' ? '水域上报' : sections[section].title),
      size: removing.value ? 'md' : 'lg',
      confirmText: '确认' + title,
      showConfirmButton: true,
      cancelText: '取消',
      onOpen: async () => {
        // Limit concurrent reads and keep the original selection order in the preview.
        const queue = entries.value.values()
        async function checkNext() {
          for (const entry of queue) {
            if (version !== sequence) return
            try {
              await inspect(entry, version)
            } catch (e) {
              entry.error = feedback(e)
            }
          }
        }
        await Promise.all([checkNext(), checkNext(), checkNext()])
        if (version === sequence) checking.value = false
      },
      onConfirm: submit,
      onClose: () => !saving.value,
      onReset: clear
    })
  }
  async function write(entry: Entry, reason: string) {
    const { row, detail, token } = entry
    const id = crypto.randomUUID()
    const key = command.value
    if (!('state' in row) && (key === 'actioned' || key === 'dismissed'))
      return decideWaterCase(row, key, reason, id)
    if (key === 'delete' && token) return deleteContent(entry.source, row.id, token, reason, id)
    if (!detail) throw new FishingError('REVIEW_CONFLICT', '')
    await submitReview(entry.source, detail, decisionCode(key), reason, id)
  }
  async function submit() {
    if (!ready.value) return false
    const version = sequence
    const reason = note.value.reason.trim()
    saving.value = true
    let stopped = false
    try {
      for (const entry of pending.value) {
        if (version !== sequence) return false
        if (entry.error) continue
        if (stopped || !allowed(entry)) {
          entry.error = '权限或操作条件已变化，请刷新后核对。'
          continue
        }
        try {
          await write(entry, reason)
          entry.done = true
        } catch (error) {
          entry.error = feedback(error)
          stopped =
            error instanceof FishingError &&
            [
              'FORBIDDEN',
              'NOT_AUTHENTICATED',
              'ACCOUNT_DISABLED',
              'PGRST301',
              'PGRST303',
              'RATE_LIMIT'
            ].includes(error.code)
        }
      }
      if (version !== sequence) return false
      finished.value = true
      emit('changed', removing.value && success.value > 0)
      if (excluded.value) {
        dialog.value?.setOptions({ showConfirmButton: false, cancelText: '关闭' })
        return false
      }
      ElMessage.success(
        '已' + commandInfo(section, command.value).title + ' ' + success.value + ' 条'
      )
      return true
    } finally {
      saving.value = false
    }
  }
  onBeforeUnmount(clear)
  defineExpose({ handleOpen })
</script>
