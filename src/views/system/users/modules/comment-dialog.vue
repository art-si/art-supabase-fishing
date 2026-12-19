<template>
  <ArtDialog
    ref="dialog"
    :loading="loading"
    loading-text="正在读取评论设置"
    :confirm-disabled="!ready"
  >
    <ElAlert v-if="loadError" :title="loadError" type="error" show-icon :closable="false">
      <ElButton type="primary" link @click="load">重新读取</ElButton>
    </ElAlert>
    <div v-if="form" class="grid min-w-0 gap-4">
      <div v-if="personal" class="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <UserIdentityCell
          v-if="person"
          class="min-w-0 flex-1"
          :name="person.author || '钓友'"
          :account="person.handle"
          :avatar="person.avatarUrl"
        />
        <ElButton size="small" :disabled="busy" @click="resetLimit">解除个人限制</ElButton>
      </div>
      <ArtEntitySummary
        v-else
        title="社区评论总开关"
        icon="ri:chat-check-line"
        description="统一控制钓友圈动态、共享钓位和钓位线索下的评论与回复。关闭后仍可在后台管理历史评论。"
      >
        <template #aside>
          <ElSwitch
            v-model="form.master"
            aria-label="社区评论总开关"
            :disabled="busy"
            inline-prompt
            active-text="开"
            inactive-text="关"
          />
        </template>
      </ArtEntitySummary>
      <ElAlert
        v-if="!form.master"
        type="warning"
        :closable="false"
        show-icon
        title="社区评论已关闭。下方设置会保留，重新开启后生效。"
      />
      <div
        class="overflow-hidden rounded-lg border border-g-300"
        role="table"
        aria-label="评论权限"
      >
        <div
          class="grid grid-cols-[minmax(0,1fr)_21%_21%] items-center bg-g-200 px-3 py-2 text-sm font-medium text-g-800"
          role="row"
        >
          <span role="columnheader">权限</span>
          <span
            v-for="channel in channels"
            :key="channel.id"
            role="columnheader"
            class="text-center"
            >{{ channel.name }}<span class="hidden sm:inline">评论</span></span
          >
        </div>
        <div
          v-for="item in controls"
          :key="item.id"
          role="row"
          class="grid grid-cols-[minmax(0,1fr)_21%_21%] items-center border-t border-g-300 px-3 py-2"
        >
          <div role="rowheader">
            <div class="flex items-center gap-2 text-sm font-medium text-g-900">
              <ArtSvgIcon :icon="item.icon" class="text-theme" />{{ item.name }}
            </div>
            <div class="mt-1 text-xs leading-5 text-g-600">{{ item.description }}</div>
          </div>
          <div v-for="channel in channels" :key="channel.id" role="cell" class="text-center">
            <ElSwitch
              v-model="form.rules[channel.id][item.id]"
              :aria-label="
                channel.name + '评论' + (item.id === 'enabled' ? '开关' : ' · ' + item.name)
              "
              :disabled="
                busy ||
                (item.id !== 'enabled' && !form.rules[channel.id].enabled) ||
                (item.id === 'reply' &&
                  (!form.rules[channel.id].read || !form.rules[channel.id].write))
              "
            />
          </div>
        </div>
      </div>
      <div v-if="form.master" class="flex flex-wrap gap-2">
        <ElTag
          v-for="channel in channels"
          :key="channel.id"
          :type="effective(channel.id).write ? 'success' : 'info'"
        >
          {{ channel.name }} · {{ effective(channel.id).label }}
        </ElTag>
      </div>
      <ArtForm v-model="note" :items="fields" label-position="top" :span="24" root-class="p-0!" />
      <ElAlert v-if="error" type="error" :closable="false" :title="error" show-icon>
        <ElButton v-if="stale" type="primary" link @click="load">重新读取</ElButton>
      </ElAlert>
    </div>
  </ArtDialog>
</template>
<script setup lang="ts">
  import { storeToRefs } from 'pinia'
  import { UserIdentityCell } from '@/management'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { ElMessage } from 'element-plus'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { review, type Evidence } from '@fishing/api/catalog'
  import { FishingError, feedback, isObject, rpc } from '@fishing/api/client'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  const { staff } = storeToRefs(useFishingUserStore())

  const channels = [
    { id: 'posts', name: '钓友圈' },
    { id: 'spots', name: '钓位' }
  ] as const
  const controls = [
    {
      id: 'enabled',
      name: '开放评论区',
      icon: 'ri:chat-1-line',
      description: '关闭后隐藏评论与附件。'
    },
    {
      id: 'read',
      name: '查看他人评论',
      icon: 'ri:eye-line',
      description: '关闭后只能查看自己的评论，无法回复。'
    },
    {
      id: 'write',
      name: '发表评论',
      icon: 'ri:edit-2-line',
      description: '关闭后不能发新评论或回复，仍可按权限查看。'
    },
    {
      id: 'reply',
      name: '回复评论',
      icon: 'ri:chat-quote-line',
      description: '关闭后仍可单独发表评论。'
    }
  ] as const
  type Channel = (typeof channels)[number]['id']
  type Actions = Record<'enabled' | 'read' | 'write' | 'reply', boolean>
  type Rules = Record<Channel, Actions>
  interface Policy {
    id: string
    master: boolean
    rules: Rules
    site: Rules
    version: number
  }
  const emit = defineEmits<{ saved: [] }>()
  const dialog = ref<ArtDialogExpose>()
  const id = ref('site')
  const personal = computed(() => id.value !== 'site')
  const form = ref<Policy>(),
    note = ref({ reason: '' }),
    person = shallowRef<Evidence>()
  const loading = ref(false),
    busy = ref(false),
    stale = ref(false)
  const loadError = ref(''),
    error = ref(''),
    baseline = ref('')
  const fields: FormItem[] = [
    {
      key: 'reason',
      label: '操作原因',
      type: 'textarea',
      props: {
        rows: 2,
        placeholder: '请填写变更原因，将记入操作记录',
        maxlength: 500,
        showWordLimit: true
      }
    }
  ]
  const dirty = computed(() => !!form.value && JSON.stringify(form.value) !== baseline.value)
  const ready = computed(
    () =>
      staff.value?.owner &&
      dirty.value &&
      !!note.value.reason.trim() &&
      !busy.value &&
      !stale.value &&
      form.value?.id === id.value
  )
  let sequence = 0,
    requestId = ''
  watch(
    [form, note],
    () => {
      requestId = ''
    },
    { deep: true }
  )
  function effective(channel: Channel) {
    const data = form.value!
    const rule = data.rules[channel],
      site = personal.value ? data.site[channel] : rule
    const live = data.master && rule.enabled && site.enabled
    const read = rule.read && site.read,
      write = live && rule.write && site.write
    const canReply = read && write && rule.reply && site.reply
    return {
      write,
      label: !live
        ? '评论区关闭'
        : (read ? '可看他人' : '仅看自己') +
          ' · ' +
          (!write ? '只读' : canReply ? '可评论和回复' : '可评论，不可回复')
    }
  }
  function resetLimit() {
    if (!personal.value || !form.value) return
    for (const { id } of channels)
      form.value.rules[id] = { enabled: true, read: true, write: true, reply: true }
  }
  function install(value: unknown) {
    if (
      !isObject(value) ||
      value.id !== id.value ||
      typeof value.master !== 'boolean' ||
      !Number.isInteger(value.version)
    )
      throw new FishingError('policy', '评论设置读取失败，请刷新重试。')
    for (const group of [value.rules, value.site])
      for (const key of ['posts', 'spots']) {
        const item = isObject(group) && group[key]
        if (
          !isObject(item) ||
          ['enabled', 'read', 'write', 'reply'].some((flag) => typeof item[flag] !== 'boolean')
        )
          throw new FishingError('policy', '评论设置不完整，请刷新重试。')
      }
    const data = value as unknown as Policy
    form.value = data
    baseline.value = JSON.stringify(data)
    note.value.reason = ''
    stale.value = false
    if (staff.value)
      staff.value = {
        ...staff.value,
        comments: data.master,
        postComments: data.master && data.site.posts.enabled,
        spotComments: data.master && data.site.spots.enabled
      }
  }
  async function load() {
    const seq = ++sequence
    loading.value = true
    form.value = undefined
    loadError.value = error.value = ''
    try {
      const [value, user] = await Promise.all([
        rpc('fishing_admin', 'comment_settings', { id: id.value }),
        personal.value ? review('users', id.value, undefined, staff.value?.id) : undefined
      ])
      if (seq !== sequence) return
      person.value = user?.content
      install(value)
    } catch (e) {
      if (seq === sequence) loadError.value = feedback(e)
    } finally {
      if (seq === sequence) loading.value = false
    }
  }
  async function save() {
    const data = form.value
    if (!ready.value || !data) return false
    busy.value = true
    error.value = ''
    const seq = sequence
    requestId ||= crypto.randomUUID()
    try {
      const result = await rpc('fishing_admin', 'save_comments', {
        id: data.id,
        version: data.version,
        rules: data.rules,
        ...(personal.value ? {} : { master: data.master }),
        reason: note.value.reason.trim(),
        request_id: requestId
      })
      if (seq !== sequence) return false
      install(result)
      ElMessage.success('评论设置已保存')
      emit('saved')
      return true
    } catch (e) {
      if (seq !== sequence) return false
      stale.value = e instanceof FishingError && e.code === 'REVIEW_CONFLICT'
      error.value = feedback(e)
      return false
    } finally {
      busy.value = false
    }
  }
  function handleOpen(userId = 'site') {
    if (!staff.value?.owner || busy.value) return
    id.value = userId
    person.value = undefined
    note.value.reason = ''
    void load()
    return dialog.value?.handleOpen(undefined, {
      title: personal.value ? '个人评论设置' : '评论设置',
      subtitle: personal.value
        ? '仅限制这位钓友，不能放开社区已关闭的权限，不影响发布动态或举报。'
        : '适用于全体钓友，个人限制会继续生效。',
      size: 'md',
      confirmText: '保存评论设置',
      onConfirm: save,
      onClose: () => !busy.value,
      onReset: () => {
        sequence++
        form.value = undefined
        person.value = undefined
      }
    })
  }
  defineExpose({ handleOpen })
</script>
