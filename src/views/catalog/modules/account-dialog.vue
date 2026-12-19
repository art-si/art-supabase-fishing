<template>
  <MasterDataDeleteGuard ref="guard" />
  <ArtDialog ref="dialog" :confirm-disabled="!ready">
    <template v-if="detail">
      <ElAlert
        v-if="regionError && action === 'edit_profile'"
        class="mb-3"
        :title="regionError"
        type="warning"
        :closable="false"
      >
        <ElButton link type="primary" @click="readRegions">重新加载</ElButton>
      </ElAlert>
      <ElAlert
        v-if="dictError && action === 'edit_profile'"
        class="mb-3"
        :title="dictError"
        type="warning"
        :closable="false"
      >
        <ElButton link type="primary" @click="loadDictionaries">重新加载</ElButton>
      </ElAlert>
      <ElAlert
        v-if="action === 'edit_profile' && profile.method.length > 40"
        title="钓法合计不能超过 40 个字"
        type="warning"
        :closable="false"
      />
      <ElAlert
        v-if="warning"
        class="mb-4"
        type="warning"
        :title="warning"
        :closable="false"
        show-icon
      />
      <ArtForm v-model="form" root-class="p-0!" label-position="top" :span="24" :items="items" />
      <ElAlert v-if="error" type="error" :title="error" :closable="false" show-icon />
    </template>
  </ArtDialog>
</template>
<script setup lang="ts">
  import { storeToRefs } from 'pinia'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { useArtFeedback } from '@/hooks/core/useArtFeedback'
  import { ElMessage } from 'element-plus'
  import MasterDataDeleteGuard from '@/components/business/master-data-delete-guard/index.vue'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
  import { fetchRegionOptions, type RegionOption } from '@/api/region-options'
  import { dictError, loadDictionaries } from '@fishing/api/dictionaries'
  import { useAuth } from '@/hooks/core/useAuth'
  import { feedback, FishingError } from '@fishing/api/client'
  import {
    review,
    submitReview,
    type AccountAction,
    type Review,
    type Row
  } from '@fishing/api/catalog'
  import { label } from '@fishing/domain/catalog'
  const { staff } = storeToRefs(useFishingUserStore())

  const emit = defineEmits<{ saved: []; removed: [] }>()
  const { confirmDelete } = useArtFeedback()
  const dialog = ref<ArtDialogExpose>()
  const guard = ref<InstanceType<typeof MasterDataDeleteGuard>>()
  const { hasAuth } = useAuth()
  const action = ref<Exclude<AccountAction, 'delete_account'>>('edit_profile')
  const detail = shallowRef<Review>()
  const loadingId = ref('')
  const error = ref('')
  const stale = ref(false)
  const saving = ref(false)
  const methods = useDictionaryOptions('fishingMethod')
  const parseMethods = (text: string) =>
    text
      .split(/[、,，;；\n]/)
      .map((v) => v.trim())
      .filter(Boolean)
  const form = ref({
    nickname: '',
    city: '',
    method: [] as string[],
    bio: '',
    reason: ''
  })
  let requestId = ''
  const warning = computed(
    () =>
      ({
        edit_profile: '',
        disable_account:
          '停用会撤销该账号的移动端和后台会话，禁止再次登录。资料和已发布内容将保留。',
        enable_account: '恢复后可重新登录，原有角色和未到期的发言限制继续生效。'
      })[action.value]
  )
  const regions = shallowRef<RegionOption[]>([])
  const regionError = ref('')
  async function readRegions() {
    regionError.value = ''
    try {
      regions.value = await fetchRegionOptions()
    } catch {
      regionError.value = '行政区划暂时无法加载，已保留原城市。'
    }
  }
  // The mobile profile stores a city name, not a district or a full address.
  const cityTree = computed(() =>
    regions.value.map((province) => {
      const names = province.name.endsWith('市')
        ? [province.name]
        : (province.children || []).flatMap((city) =>
            city.name.endsWith('直辖县级行政区划')
              ? (city.children || []).map((c) => c.name)
              : [city.name]
          )
      return {
        value: province.code,
        label: province.name,
        children: names.map((name) => ({ value: name, label: name }))
      }
    })
  )
  const cities = computed(() => {
    const saved = detail.value?.profile?.city
    if (!saved || cityTree.value.some((p) => p.children.some((c) => c.value === saved)))
      return cityTree.value
    return [{ label: saved, value: saved }, ...cityTree.value]
  })
  const items = computed<FormItem[]>(() => {
    const fields: FormItem[] = []
    const disabled = saving.value || stale.value
    if (action.value === 'edit_profile') {
      fields.push(
        {
          key: 'nickname',
          label: '昵称',
          type: 'input',
          props: { placeholder: '请输入钓友昵称', maxlength: 30, showWordLimit: true, disabled }
        },
        {
          key: 'city',
          label: '城市',
          type: 'cascader',
          props: {
            placeholder: '请选择省份和城市',
            options: cities.value,
            props: { emitPath: false },
            filterable: true,
            clearable: true,
            showAllLevels: false,
            disabled: disabled || !cityTree.value.length
          }
        },
        {
          key: 'method',
          label: '常用钓法',
          type: 'select',
          props: {
            placeholder: '选择钓法（最多 6 项）',
            options: methods,
            multiple: true,
            multipleLimit: 6,
            collapseTags: true,
            maxCollapseTags: 3,
            collapseTagsTooltip: true,
            clearable: true,
            filterable: true,
            disabled: disabled || !methods.length
          }
        },
        {
          key: 'bio',
          label: '个人简介',
          type: 'textarea',
          props: {
            placeholder: '请输入个人简介',
            rows: 2,
            maxlength: 200,
            showWordLimit: true,
            disabled
          }
        }
      )
    }
    fields.push({
      key: 'reason',
      label: '处理说明',
      type: 'textarea',
      props: {
        placeholder: '请填写操作原因，将记入操作记录',
        rows: 2,
        maxlength: 500,
        showWordLimit: true,
        disabled
      }
    })
    return fields
  })
  const profile = computed(() => {
    const { nickname, city, method, bio } = form.value
    const old = detail.value?.profile?.method || ''
    const selected = (method || []).join('、')
    return {
      nickname: (nickname || '').trim(),
      city: (city || '').trim(),
      method: selected === parseMethods(old).join('、') ? old : selected,
      bio: (bio || '').trim()
    }
  })
  const ready = computed(() => {
    const d = detail.value
    if (
      !d ||
      !d.profile ||
      !staff.value?.owner ||
      !hasAuth('users:Manage') ||
      stale.value ||
      !form.value.reason.trim()
    )
      return false
    if (action.value === 'edit_profile') {
      const before = d.profile
      return (
        !!profile.value.nickname &&
        profile.value.method.length <= 40 &&
        (Object.keys(profile.value) as (keyof typeof before)[]).some(
          (key) => profile.value[key] !== before[key]
        )
      )
    }
    return true
  })
  watch(
    form,
    () => {
      requestId = ''
      if (!stale.value) error.value = ''
    },
    { deep: true }
  )

  async function handleOpen(row: Row, next: AccountAction) {
    if (
      loadingId.value ||
      saving.value ||
      row.own ||
      row.id === staff.value?.id ||
      row.role === 'owner' ||
      !staff.value?.owner ||
      !hasAuth('users:Manage')
    )
      return
    loadingId.value = row.id
    try {
      const fresh = await review('users', row.id, undefined, staff.value?.id)
      if (loadingId.value !== row.id) return
      if (
        !fresh.profile ||
        !fresh.token ||
        fresh.self ||
        fresh.status === 'owner' ||
        fresh.status !== row.state ||
        fresh.content.handle !== row.handle ||
        (next === 'enable_account' && fresh.status !== 'suspended') ||
        (next === 'disable_account' && fresh.status === 'suspended')
      ) {
        emit('saved')
        throw new FishingError('REVIEW_CONFLICT', '')
      }
      if (next === 'delete_account' && !fresh.canDelete) {
        await guard.value?.inspect({
          resourceLabel: '账号',
          resources: [
            { id: row.id, label: row.title, blockReason: '账号仍持有存储文件，请先核查文件归属。' }
          ],
          fetchDependencies: async () => []
        })
        return
      }
      if (next === 'delete_account') {
        const owner = staff.value.id
        if (!fresh.content.handle || !staff.value.owner) return
        await confirmDelete(
          '将永久删除「' +
            fresh.profile.nickname +
            ' · ' +
            fresh.content.handle +
            '」的账号、资料、动态、评论和钓位。删除后无法恢复。',
          {
            title: '永久删除账号',
            confirmButtonText: '确认永久删除',
            closeOnClickModal: false
          }
        )
        if (loadingId.value !== row.id || staff.value?.id !== owner || !staff.value.owner) return
        await submitReview(
          'users',
          fresh,
          next,
          '站点管理员确认永久删除账号',
          crypto.randomUUID(),
          { confirmation: fresh.content.handle }
        )
        ElMessage.success('账号已永久删除')
        emit('removed')
        return
      }
      if (next === 'edit_profile') void readRegions()
      action.value = next
      detail.value = fresh
      form.value = {
        ...fresh.profile,
        method: parseMethods(fresh.profile.method),
        reason: ''
      }
      stale.value = false
      error.value = ''
      requestId = ''
      await dialog.value?.handleOpen(undefined, {
        title: label(next),
        subtitle: fresh.profile.nickname + ' · ' + fresh.content.handle,
        size: next === 'edit_profile' ? 'md' : 'sm',
        confirmText: next === 'edit_profile' ? '保存修改' : label(next),
        onConfirm: submit,
        onClose: () => !saving.value,
        onReset: () => {
          detail.value = undefined
        }
      })
    } catch (e) {
      if (e === 'cancel' || e === 'close' || loadingId.value !== row.id) return
      ElMessage.error(feedback(e))
      if (
        e instanceof FishingError &&
        ['REVIEW_CONFLICT', 'NOT_FOUND', 'DELETE_BLOCKED'].includes(e.code)
      )
        emit('saved')
    } finally {
      loadingId.value = ''
    }
  }
  async function submit() {
    if (!ready.value || !detail.value || saving.value) return false
    saving.value = true
    requestId ||= crypto.randomUUID()
    try {
      const extra = action.value === 'edit_profile' ? { profile: profile.value } : undefined
      await submitReview(
        'users',
        detail.value,
        action.value,
        form.value.reason.trim(),
        requestId,
        extra
      )
      ElMessage.success(label(action.value) + '成功')
      emit('saved')
      return true
    } catch (e) {
      stale.value =
        e instanceof FishingError &&
        ['REVIEW_CONFLICT', 'INVALID_TRANSITION', 'NOT_FOUND', 'DELETE_BLOCKED'].includes(e.code)
      error.value = feedback(e)
      if (stale.value) emit('saved')
      return false
    } finally {
      saving.value = false
    }
  }
  onBeforeUnmount(() => {
    loadingId.value = ''
  })
  defineExpose({ handleOpen, loadingId })
</script>
