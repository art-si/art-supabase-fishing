<template>
  <ArtDialog ref="dialog" :confirm-disabled="!valid">
    <template v-if="form">
      <ElAlert
        v-if="deleting"
        type="error"
        :closable="false"
        show-icon
        class="mb-4"
        :title="notice"
      />
      <ArtForm v-model="model" label-position="top" :items="items" root-class="p-0!" :span="24" />
      <ElAlert v-if="error" type="error" :title="error" :closable="false" show-icon />
    </template>
  </ArtDialog>
</template>
<script setup lang="ts">
  import { ElMessage } from 'element-plus'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
  import { staff } from '@fishing/api/account'
  import { feedback, rpc, FishingError, isObject, str } from '@fishing/api/client'
  import type { Row } from '@fishing/api/catalog'
  import { sections } from '@fishing/domain/catalog'

  const props = defineProps<{ section: string }>()
  const emit = defineEmits<{ saved: [] }>()
  const dialog = ref<ArtDialogExpose>()
  const loadingId = ref('')
  const saving = ref(false)
  const form = shallowRef<{ id: string; token: string; fields: Record<string, string> }>()
  const model = ref<Record<string, string>>({})
  const deleting = ref(false),
    stale = ref(false),
    error = ref('')
  let requestId = ''
  const waters = useDictionaryOptions('waterType')
  const fees = useDictionaryOptions('spotFee')
  const labels: Record<string, [string, number, number]> = {
    title: ['动态标题', 0, 60],
    body: ['正文', 0, 2000],
    report_reason: ['举报说明', 1, 500],
    resolution: ['处理结果', 1, 500],
    name: ['钓位名称', 1, 60],
    description: ['钓位介绍', 0, 1000],
    water_type: ['水域类型', 1, 30],
    fee_note: ['费用说明', 0, 200],
    zone_title: ['提醒标题', 2, 80],
    zone_description: ['提醒说明', 10, 1000],
    notice_title: ['公告标题', 2, 160],
    notice_description: ['公告说明', 10, 3000],
    display_name: ['线索显示名称', 1, 120],
    setting: ['环境说明', 0, 500]
  }
  function config(key: string): [string, number, number] {
    if (key === 'body' && ['comments', 'discussions'].includes(props.section))
      return [props.section === 'comments' ? '评论内容' : '讨论内容', 1, 500]
    return labels[key]
  }
  const notice = computed(
    () =>
      (
        ({
          reports: '仅删除这条举报及其关联通知，保留被举报的原内容和已有处理记录。',
          posts: '删除动态后，相关评论和附件将不再展示。',
          spots: '删除此钓位会同时移除相关讨论和附件。',
          leads: '删除这条线索会一并清除线索点位和关联讨论。',
          updates: '仅删除修改稿，已发布的原文不变。',
          official: '删除此公告后，地图不再展示这条官方禁钓区信息。',
          zones: '删除这条提醒后，地图将不再展示它。'
        }) as Record<string, string>
      )[props.section] || '删除后，正文和关联附件将不再展示。已有回复保留。'
  )
  const items = computed<FormItem[]>(() => {
    const fields: FormItem[] = []
    if (!form.value) return fields
    for (const [key, value] of Object.entries(form.value.fields)) {
      const [label, min, max] = config(key)
      if (deleting.value && !value) continue
      const options = key === 'water_type' ? waters : key === 'fee_note' ? fees : null
      if (options && !deleting.value) {
        fields.push({
          key,
          label,
          type: 'select',
          props: {
            options:
              value && !options.some((o) => o.value === value)
                ? [{ label: value, value }, ...options]
                : options,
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
            rows: deleting.value ? 2 : 4,
            showWordLimit: !deleting.value,
            disabled: deleting.value || saving.value,
            placeholder: min ? '请填写' + label + '，至少 ' + min + ' 个字' : '可选'
          }
        })
    }
    if (deleting.value)
      fields.push({
        key: 'confirmation',
        label: '删除确认',
        type: 'input',
        props: { placeholder: '请输入“删除”确认操作', disabled: saving.value }
      })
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
  const payload = computed(() =>
    Object.fromEntries(
      Object.keys(form.value?.fields || {}).map((key) => [key, model.value[key] ?? ''])
    )
  )
  const valid = computed(() => {
    if (
      !staff.value?.owner ||
      !form.value ||
      stale.value ||
      saving.value ||
      !model.value.reason?.trim()
    )
      return false
    if (deleting.value) return model.value.confirmation === '删除'
    const entries = Object.entries(payload.value)
    const old = form.value.fields
    return (
      entries.some(([k, v]) => v !== old[k]) &&
      entries.every(([k, v]) => {
        const [, min, max] = config(k)
        return v.trim().length >= min && v.length <= max
      })
    )
  })
  watch(
    model,
    () => {
      requestId = ''
      if (!stale.value) error.value = ''
    },
    { deep: true }
  )
  async function handleOpen(row: Row, remove = false) {
    if (!staff.value?.owner || loadingId.value || saving.value) return
    loadingId.value = row.id
    try {
      const data = await rpc('fishing_admin', 'content_form', {
        section: props.section,
        id: row.id
      })
      if (
        !isObject(data) ||
        data.id !== row.id ||
        data.section !== props.section ||
        !str(data.token) ||
        data.status !== row.state ||
        data.kind !== row.kind ||
        !isObject(data.fields) ||
        !Object.keys(data.fields).length ||
        Object.entries(data.fields).some(
          ([k, v]) => !Object.hasOwn(labels, k) || typeof v !== 'string'
        )
      ) {
        emit('saved')
        throw new FishingError('REVIEW_CONFLICT', '')
      }
      const fields = data.fields as Record<string, string>
      form.value = { id: row.id, token: str(data.token), fields }
      deleting.value = remove
      stale.value = false
      error.value = ''
      model.value = { ...fields, reason: '', confirmation: '' }
      await dialog.value?.handleOpen(undefined, {
        title: (remove ? '删除' : '编辑') + ' · ' + sections[props.section].title,
        subtitle: [row.author, row.title].filter(Boolean).join(' · ').slice(0, 60),
        size: 'md',
        confirmText: remove ? '确认删除' : '保存修改',
        onConfirm: save,
        onClose: () => !saving.value,
        onReset: () => {
          form.value = undefined
        }
      })
    } catch (e) {
      ElMessage.error(feedback(e))
    } finally {
      loadingId.value = ''
    }
  }
  async function save() {
    if (!valid.value || !form.value) return false
    saving.value = true
    try {
      requestId ||= crypto.randomUUID()
      const result = await rpc(
        'fishing_admin',
        deleting.value ? 'delete_content' : 'edit_content',
        {
          section: props.section,
          id: form.value.id,
          token: form.value.token,
          reason: model.value.reason.trim(),
          request_id: requestId,
          ...(deleting.value
            ? { confirmation: model.value.confirmation }
            : { fields: payload.value })
        }
      )
      if (!isObject(result) || result.ok !== true)
        throw new FishingError('contract', '提交结果无法确认，请刷新后核对。')
      ElMessage.success(deleting.value ? '已删除' : '修改已保存')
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
  defineExpose({ handleOpen, loadingId })
</script>
