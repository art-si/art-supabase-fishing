<template>
  <ArtDrawer ref="drawer" size="min(640px, 100vw)" :confirm-disabled="!ready">
    <div v-if="selected" class="business-workspace-page">
      <ArtSectionCard :title="selected.category" :subtitle="selected.region">
        <ArtDescriptions
          :columns="1"
          :data="selected"
          :items="[
            { key: 'summary', label: '上报说明', value: selected.summary },
            { key: 'observedAt', label: '发现时间', value: displayTime(selected.observedAt) },
            { key: 'createdAt', label: '提交时间', value: displayTime(selected.createdAt) },
            { key: 'status', label: '当前状态', value: label(selected.status) },
            ...(selected.status !== 'pending'
              ? [
                  { key: 'resolution', label: '处理说明', value: selected.resolution },
                  {
                    key: 'resolvedAt',
                    label: '处理时间',
                    value: displayTime(selected.resolvedAt)
                  }
                ]
              : [])
          ]"
        />
      </ArtSectionCard>
      <ElAlert
        v-if="selected.self && selected.status === 'pending'"
        type="info"
        show-icon
        :closable="false"
        title="本人提交的上报须由其他审核员处理。"
      />
      <ArtSectionCard
        v-if="canDecide(selected)"
        title="处理决定"
        subtitle="处理说明对提交人可见，平台不会代为向主管部门提交。"
      >
        <ArtForm v-model="form" root-class="p-0!" label-position="top" :span="24" :items="fields" />
      </ArtSectionCard>
      <ElAlert v-if="error" type="error" :closable="false" show-icon :title="error" />
    </div>
  </ArtDrawer>
</template>

<script setup lang="ts">
  import { requiredText } from '@fishing/domain/form-validation'
  import { ElMessage } from 'element-plus'
  import { useAuth } from '@/hooks/core/useAuth'
  import type { ArtDrawerExpose } from '@/components/core/drawers/art-drawer/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { displayTime, label } from '@fishing/domain/catalog'
  import { feedback, FishingError } from '@fishing/api/client'
  import { decideWaterCase, type WaterCase, type CaseDecision } from '@fishing/api/water-cases'

  const emit = defineEmits<{ changed: [] }>()
  const { hasAuth } = useAuth()
  const drawer = ref<ArtDrawerExpose>()
  const selected = shallowRef<WaterCase>()
  const actions = [
    { label: '标记已处理', value: 'actioned' },
    { label: '不采取措施', value: 'dismissed' }
  ]
  const busy = ref(false)
  const stale = ref(false)
  const locked = computed(() => busy.value || stale.value)
  const fields = computed<FormItem[]>(() => [
    {
      key: 'decision',
      label: '处理结果',
      type: 'select',
      formItemProps: requiredText('请选择处理结果'),
      props: { placeholder: '请选择处理结果', options: actions, disabled: locked.value }
    },
    {
      key: 'reason',
      label: '处理说明',
      type: 'textarea',
      formItemProps: requiredText('请填写处理说明'),
      props: {
        placeholder: '填写核实情况或处理依据',
        rows: 4,
        maxlength: 500,
        showWordLimit: true,
        disabled: locked.value
      }
    }
  ])
  const form = ref<{ decision: CaseDecision | ''; reason: string }>({ decision: '', reason: '' })
  const error = ref('')
  let requestId = ''
  const canDecide = (row: WaterCase) =>
    !row.self && row.status === 'pending' && hasAuth('reports:Manage')
  const ready = computed(
    () =>
      !!selected.value &&
      canDecide(selected.value) &&
      !locked.value &&
      !!form.value.decision &&
      !!form.value.reason.trim()
  )
  watch(
    form,
    () => {
      requestId = ''
      if (!stale.value) error.value = ''
    },
    { deep: true }
  )
  function open(row: WaterCase) {
    if (busy.value) return
    selected.value = row
    error.value = ''
    stale.value = false
    form.value = { decision: '', reason: '' }
    void drawer.value?.handleOpen(undefined, {
      title: canDecide(row) ? '处理水域上报' : '水域上报详情',
      headerIcon: 'ri:map-pin-line',
      showConfirmButton: canDecide(row),
      confirmText: '提交决定',
      cancelText: canDecide(row) ? '取消' : '关闭',
      showFormFocusButton: false,
      onClose: () => !busy.value,
      onConfirm: submit,
      onReset: () => {
        selected.value = undefined
      }
    })
  }
  async function submit() {
    if (!ready.value || !selected.value || !form.value.decision) return false
    busy.value = true
    error.value = ''
    requestId ||= crypto.randomUUID()
    try {
      await decideWaterCase(
        selected.value,
        form.value.decision,
        form.value.reason.trim(),
        requestId
      )
      ElMessage.success('处理结果已保存')
      emit('changed')
      return true
    } catch (e) {
      stale.value =
        e instanceof FishingError &&
        ['REVIEW_CONFLICT', 'NOT_FOUND', 'INVALID_TRANSITION', 'FORBIDDEN'].includes(e.code)
      if (stale.value) emit('changed')
      error.value = stale.value
        ? `${feedback(e)} 请关闭详情，在刷新后的列表中核对处理状态。`
        : feedback(e)
      return false
    } finally {
      busy.value = false
    }
  }
  defineExpose({ open })
</script>
