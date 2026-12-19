<template>
  <ArtDialog ref="dialog" :confirm-disabled="!valid">
    <template v-if="form">
      <UserIdentityCell
        v-if="form.author || form.handle"
        class="mb-4"
        :name="form.author || '已注销'"
        :account="form.handle"
        :avatar="form.avatarUrl"
      />
      <ElAlert
        v-if="form.mediaUnavailable"
        type="warning"
        title="附件暂不可见，本次只能修改文字。"
        :closable="false"
      />
      <ArtForm v-model="model" label-position="top" :items="items" root-class="p-0!" :span="24">
        <template #attachments>
          <MediaPicker
            v-if="form.files"
            ref="media"
            class="w-full"
            :initial="form.files"
            :limit="form.limit"
            :video="form.video"
            :disabled="saving || stale"
            @change="resetAttempt"
          />
        </template>
      </ArtForm>
      <ElAlert v-if="error" type="error" :title="error" :closable="false" show-icon />
    </template>
  </ArtDialog>
</template>
<script setup lang="ts">
  import { storeToRefs } from 'pinia'
  import { UserIdentityCell } from '@/management'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { useArtFeedback } from '@/hooks/core/useArtFeedback'
  import { ElMessage } from 'element-plus'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
  import { feedback, rpc, FishingError, isObject } from '@fishing/api/client'
  import type { Row } from '@fishing/api/catalog'
  import { editableAttachments, type Attachment } from '@fishing/api/author'
  import MediaPicker from './media-picker.vue'
  import { contentForm, deleteContent, labels } from '@fishing/api/managed-content'
  import { sections, deletionNotice, rowSection } from '@fishing/domain/catalog'
  const { staff } = storeToRefs(useFishingUserStore())

  const props = defineProps<{ section: string }>()
  const targetSection = ref(props.section)
  const emit = defineEmits<{ saved: []; removed: [] }>()
  const { confirmDelete } = useArtFeedback()
  const dialog = ref<ArtDialogExpose>()
  const loadingId = ref('')
  const saving = ref(false)
  const media = ref<InstanceType<typeof MediaPicker>>()
  const form = shallowRef<{
    id: string
    owner: string
    author: string
    handle: string
    avatarUrl: string
    mediaUnavailable: boolean
    token: string
    fields: Record<string, string>
    files?: Attachment[]
    limit: number
    video: boolean
  }>()
  const model = ref<Record<string, string | string[]>>({})
  const deletingId = ref(''),
    stale = ref(false),
    error = ref('')
  let requestId = ''
  const waters = useDictionaryOptions('waterType')
  const fees = useDictionaryOptions('spotFee')
  const statuses = useDictionaryOptions('fishingStatus')
  const species = useDictionaryOptions('fishSpecies')
  function config(key: string): [string, number, number] {
    if (key === 'body' && ['comments', 'discussions'].includes(targetSection.value))
      return [
        targetSection.value === 'comments' ? '评论内容' : '讨论内容',
        form.value?.files ? 0 : 1,
        500
      ]
    return labels[key]
  }
  const items = computed<FormItem[]>(() => {
    const fields: FormItem[] = []
    if (!form.value) return fields
    for (const [key, value] of Object.entries(form.value.fields)) {
      const [label, min, max] = config(key)
      const options =
        key === 'water_type'
          ? waters
          : key === 'fee_note'
            ? fees
            : key === 'species'
              ? species
              : key === 'fishing_status'
                ? statuses
                : null
      if (options) {
        const multi = key === 'species'
        const historical = (multi ? value.split('、') : [value]).filter(
          (v) => v && !options.some((o) => o.value === v)
        )
        fields.push({
          key,
          label,
          type: 'select',
          props: {
            multiple: multi,
            options: [...historical.map((value) => ({ label: value, value })), ...options],
            filterable: true,
            clearable: min === 0,
            disabled: saving.value || !options.length
          }
        })
      } else
        fields.push({
          key,
          label,
          type: max >= 200 ? 'textarea' : 'input',
          props: {
            maxlength: max,
            minlength: min,
            rows: 4,
            showWordLimit: true,
            disabled: saving.value,
            placeholder: min ? '请填写' + label + '，至少 ' + min + ' 个字' : '可选'
          }
        })
    }
    if (form.value.files) fields.push({ key: 'attachments', type: 'slot', label: '' })
    fields.push({
      key: 'reason',
      label: '处理说明',
      type: 'textarea',
      props: {
        maxlength: 500,
        rows: 2,
        placeholder: '请填写操作原因，将记入操作记录',
        disabled: saving.value
      }
    })
    return fields
  })
  function textField(key: string) {
    const v = model.value[key]
    return Array.isArray(v) ? v.join('、') : (v ?? '')
  }
  const payload = computed(() =>
    Object.fromEntries(Object.keys(form.value?.fields || {}).map((key) => [key, textField(key)]))
  )
  const valid = computed(() => {
    if (
      !staff.value?.owner ||
      !form.value ||
      form.value.owner !== staff.value.id ||
      stale.value ||
      saving.value ||
      !textField('reason').trim()
    )
      return false
    const entries = Object.entries(payload.value)
    const old = form.value.fields
    if (form.value.files && 'body' in old && !textField('body').trim() && !media.value?.count)
      return false
    return (
      (media.value?.changed || entries.some(([k, v]) => v !== old[k])) &&
      entries.every(([k, v]) => {
        const [, min, max] = config(k)
        return v.trim().length >= min && v.length <= max
      })
    )
  })
  function resetAttempt() {
    requestId = ''
    if (!stale.value) error.value = ''
  }
  watch(model, resetAttempt, { deep: true })
  async function handleOpen(row: Row, remove = false) {
    if (!staff.value?.owner || loadingId.value || deletingId.value || saving.value) return
    targetSection.value = rowSection(props.section, row.kind)
    const pending = remove ? deletingId : loadingId
    pending.value = row.id
    const owner = staff.value.id
    try {
      const { data, fields, subject, token } = await contentForm(targetSection.value, row)
      if (pending.value !== row.id || owner !== staff.value?.id || !staff.value.owner) return
      if (remove) {
        const caption = subject.length > 50 ? subject.slice(0, 50) + '…' : subject
        await confirmDelete('确认删除「' + caption + '」？' + deletionNotice(targetSection.value), {
          title: '删除' + sections[targetSection.value].heading.replace('名称', ''),
          confirmButtonText: '确认删除',
          closeOnClickModal: false
        })
        if (pending.value !== row.id || owner !== staff.value?.id || !staff.value.owner) return
        await deleteContent(
          targetSection.value,
          row.id,
          token,
          '站点管理员确认删除 · ' + sections[targetSection.value].title,
          crypto.randomUUID()
        )
        ElMessage.success('已删除')
        emit('removed')
        return
      }
      const limit = typeof data.mediaLimit === 'number' ? data.mediaLimit : 0
      const video = data.allowVideo === true
      const files =
        limit > 0
          ? await editableAttachments(
              data.media,
              limit,
              video,
              ['comments', 'discussions'].includes(targetSection.value)
            )
          : undefined
      if (pending.value !== row.id || owner !== staff.value?.id || !staff.value.owner) return
      form.value = {
        id: row.id,
        owner,
        token,
        fields,
        files,
        limit,
        video,
        author: row.author,
        handle: row.handle,
        avatarUrl: row.avatarUrl,
        mediaUnavailable: data.media_unavailable === true
      }
      stale.value = false
      error.value = ''
      model.value = { ...fields, reason: '' }
      if ('species' in fields) model.value.species = fields.species.split('、').filter(Boolean)
      await dialog.value?.handleOpen(undefined, {
        title: '编辑 · ' + sections[targetSection.value].title,
        subtitle: files ? '附件有变动时，须由其他审核员复核。' : row.title.slice(0, 60),
        size: 'md',
        confirmText: '保存修改',
        onConfirm: save,
        onClose: () => !saving.value,
        onReset: () => {
          form.value = undefined
        }
      })
    } catch (e) {
      if (e === 'cancel' || e === 'close' || pending.value !== row.id) return
      ElMessage.error(feedback(e))
      if (e instanceof FishingError && ['REVIEW_CONFLICT', 'NOT_FOUND'].includes(e.code))
        emit('saved')
    } finally {
      pending.value = ''
    }
  }
  async function save() {
    if (!valid.value || !form.value) return false
    saving.value = true
    try {
      requestId ||= crypto.randomUUID()
      const current = form.value
      const files = media.value?.changed ? await media.value.send() : undefined
      if (form.value !== current || current.owner !== staff.value?.id || !staff.value.owner)
        return false
      const result = await rpc('fishing_admin', 'edit_content', {
        section: targetSection.value,
        id: form.value.id,
        token: form.value.token,
        reason: textField('reason').trim(),
        request_id: requestId,
        fields: payload.value,
        ...(files ? { media: files } : {})
      })
      if (!isObject(result) || result.ok !== true)
        throw new FishingError('contract', '提交结果无法确认，请刷新后核对。')
      ElMessage.success(result.status === 'pending' ? '修改已保存，等待审核' : '修改已保存')
      emit('saved')
      return true
    } catch (e) {
      error.value = feedback(e)
      if (e instanceof FishingError && ['REVIEW_CONFLICT', 'NOT_FOUND'].includes(e.code)) {
        stale.value = true
        emit('saved')
      }
      return false
    } finally {
      saving.value = false
    }
  }
  onBeforeUnmount(() => {
    loadingId.value = ''
    deletingId.value = ''
  })
  defineExpose({ handleOpen, loadingId, deletingId })
</script>
