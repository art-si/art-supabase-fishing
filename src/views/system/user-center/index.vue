<template>
  <div :class="{ 'mx-auto max-w-6xl p-4': standalone }">
    <ElButton v-if="standalone" class="mb-4" @click="$router.push({ name: 'Account' })">
      <ArtSvgIcon icon="ri:arrow-left-line" />返回账号与安全
    </ElButton>
    <ElSkeleton v-if="loading" :rows="6" animated />
    <ElResult v-else-if="!current" icon="warning" title="无法加载个人资料" :sub-title="error">
      <template #extra><ElButton @click="load">重试</ElButton></template>
    </ElResult>
    <UserCenterWorkspace
      v-else
      v-model="activeTab"
      :display-name="current.nickname"
      :account-name="current.handle"
      :avatar="avatarUrl"
      :tabs="tabs"
      :summary="[
        { label: '城市', value: current.city || '未填写', icon: 'ri:map-pin-line' },
        { label: '常用钓法', value: current.method || '未填写', icon: 'ri:star-line' }
      ]"
    >
      <template #profile>
        <UserCenterPanel
          title="基本信息"
          description="保存后，钓友集移动端也会显示更新后的资料。"
          edit-label="编辑资料"
          save-label="保存资料"
          :editing="editing"
          :saving="saving"
          @edit="editing = true"
          @cancel="!saving && reset()"
          @save="save"
        >
          <ElAlert
            v-if="error || methodError"
            class="mb-4"
            type="error"
            show-icon
            :closable="false"
            :title="error || methodError"
          />
          <ElAlert
            v-if="regionError || dictError"
            class="mb-4"
            type="warning"
            :closable="false"
            :title="regionError || dictError"
          >
            <ElButton link type="primary" @click="loadOptions">重新加载选项</ElButton>
          </ElAlert>
          <ArtForm
            ref="editor"
            :key="String(editing)"
            v-model="form"
            :items="items"
            :span="8"
            :disabled="!editing || saving"
            label-position="top"
            root-class="user-center__form"
            @submit="save"
          />
          <div v-if="editing" class="max-w-xs px-4 text-g-700">
            <MediaPicker
              ref="picker"
              avatar
              :limit="1"
              :video="false"
              :disabled="saving"
              @change="removeAvatar = false"
            />
            <ElButton
              v-if="current.avatar && !picker?.count"
              link
              :type="removeAvatar ? 'primary' : 'danger'"
              :disabled="saving"
              @click="removeAvatar = !removeAvatar"
            >
              {{ removeAvatar ? '保存后将移除头像，点击撤销' : '移除当前头像' }}
            </ElButton>
          </div>
        </UserCenterPanel>
      </template>
      <template #security><AccountSecurity embedded /></template>
    </UserCenterWorkspace>
  </div>
</template>
<script setup lang="ts">
  import { storeToRefs } from 'pinia'
  import { ElMessage } from 'element-plus'
  import ArtForm from '@/components/core/forms/art-form/index.vue'
  import { UserCenterWorkspace, UserCenterPanel } from '@/management'
  import { readMyProfile, saveMyProfile, type MyProfile } from '@fishing/api/account'
  import { feedback } from '@fishing/api/client'
  import { groups, dictError, loadDictionaries } from '@fishing/api/dictionaries'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import MediaPicker from '@fishing/views/community/modules/media-picker.vue'
  import { useProfileFields, parseMethods, type ProfileForm } from '../use-profile-fields'
  import AccountSecurity from '../security/index.vue'

  defineProps<{ standalone?: boolean }>()
  const tabs = [
    { name: 'profile', label: '个人资料', icon: 'ri:id-card-line' },
    { name: 'security', label: '账号与安全', icon: 'ri:shield-check-line' }
  ]
  const activeTab = ref('profile')
  const store = useFishingUserStore()
  const { identity, avatarUrl } = storeToRefs(store)
  const current = shallowRef<MyProfile>()
  const editor = ref<InstanceType<typeof ArtForm>>()
  const form = ref<ProfileForm>({ nickname: '', city: '', method: [], bio: '' })
  const picker = ref<InstanceType<typeof MediaPicker>>()
  const loading = ref(false)
  const editing = ref(false)
  const saving = ref(false)
  const removeAvatar = ref(false)
  const error = ref('')
  const { profile, profileFields, regionError, readRegions } = useProfileFields(
    () => current.value,
    () => form.value
  )
  const items = computed(() => profileFields(!editing.value || saving.value))
  const methodError = computed(() =>
    editing.value && profile.value.method.length > 40 ? '常用钓法最多 40 个字。' : ''
  )

  function reset() {
    editing.value = false
    error.value = ''
    removeAvatar.value = false
    if (!current.value) return
    const { nickname, city, method, bio } = current.value
    form.value = { nickname, city, method: parseMethods(method), bio }
  }
  function loadOptions() {
    if (!groups.value.length || dictError.value) void loadDictionaries()
    void readRegions()
  }
  async function load() {
    const id = identity.value?.id
    current.value = undefined
    if (!id) return
    loading.value = true
    loadOptions()
    try {
      const data = await readMyProfile(id)
      if (identity.value?.id !== id) return
      current.value = data
      store.syncMyProfile(data)
      reset()
    } catch (e) {
      error.value = feedback(e)
    } finally {
      loading.value = false
    }
  }
  watch(() => identity.value?.id, load, { immediate: true })
  async function save() {
    const before = current.value
    if (!editing.value || saving.value || !before || before.id !== identity.value?.id) return
    error.value = ''
    if (methodError.value || !(await editor.value?.validate().catch(() => false))) return
    if (!editing.value || saving.value || before !== current.value) return
    const next = profile.value
    saving.value = true
    try {
      const avatarId = picker.value?.count
        ? (await picker.value.send())[0].id
        : removeAvatar.value
          ? null
          : undefined
      if (before.id !== identity.value?.id) return
      const data = await saveMyProfile(before, next, avatarId)
      if (before !== current.value) return
      current.value = data
      store.syncMyProfile(data)
      reset()
      ElMessage.success('个人资料已保存')
    } catch (e) {
      error.value = feedback(e)
    } finally {
      saving.value = false
    }
  }
</script>
