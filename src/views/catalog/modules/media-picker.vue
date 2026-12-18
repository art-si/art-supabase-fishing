<template>
  <div class="space-y-2">
    <div v-if="items.length" class="flex flex-wrap gap-2">
      <div v-for="(item, index) in items" :key="item.url" class="relative">
        <video
          v-if="item.video"
          controls
          preload="metadata"
          :src="item.url"
          class="h-24 w-40 rounded-lg bg-black"
        />
        <ElImage
          v-else
          :src="item.url"
          :alt="item.file?.name || '已上传照片 ' + (index + 1)"
          fit="cover"
          class="size-24 rounded-lg"
          :preview-src-list="[item.url]"
          preview-teleported
        />
        <ElButton
          type="danger"
          size="small"
          class="absolute! right-1 top-1"
          :disabled="disabled"
          :aria-label="'移除附件 ' + (index + 1)"
          @click="remove(index)"
          ><ArtSvgIcon icon="ri:delete-bin-line"
        /></ElButton>
      </div>
    </div>
    <ElUpload
      ref="upload"
      :auto-upload="false"
      :show-file-list="false"
      :disabled="disabled || items.length >= limit"
      :accept="accept"
      multiple
      :on-change="choose"
    >
      <span class="el-button" :class="{ 'is-disabled': disabled || items.length >= limit }"
        ><ArtSvgIcon icon="ri:add-line" />{{ video ? '添加照片或视频' : '添加照片' }} ·
        {{ items.length }}/{{ limit }}</span
      >
    </ElUpload>
    <p class="text-xs text-g-700"
      >照片支持 JPG、PNG，单张不超过 8 MB。{{ video ? '视频支持 MP4，单个不超过 20 MB。' : '' }}</p
    >
    <p v-if="progress" role="status" class="text-sm text-theme">{{ progress }}</p>
  </div>
</template>
<script setup lang="ts">
  import { ElMessage, type UploadFile, type UploadInstance } from 'element-plus'
  import { fishing, FishingError, isObject, str } from '@fishing/api/client'
  import type { Attachment } from '@fishing/api/author'
  const { limit, video, disabled, initial } = defineProps<{
    initial?: Attachment[]
    limit: number
    video: boolean
    disabled: boolean
  }>()
  const upload = ref<UploadInstance>()
  const accept = computed(() => 'image/jpeg,image/png' + (video ? ',video/mp4' : ''))
  const items = ref<Attachment[]>([...(initial || [])])
  const progress = ref('')
  const emit = defineEmits<{ change: [] }>()
  function choose(value: UploadFile) {
    upload.value?.clearFiles()
    const file = value.raw
    if (!file || disabled) return
    const clip = file.type === 'video/mp4'
    if (items.value.length >= limit) return ElMessage.warning('最多选择 ' + limit + ' 个附件。')
    if (
      !accept.value.split(',').includes(file.type) ||
      !file.size ||
      file.size > (clip ? 20 : 8) * 1024 * 1024
    )
      return ElMessage.warning('请检查文件格式和大小。')
    items.value.push({ file, video: clip, url: URL.createObjectURL(file) })
    emit('change')
  }
  function remove(index: number) {
    if (disabled) return
    const [entry] = items.value.splice(index, 1)
    if (entry.file) URL.revokeObjectURL(entry.url)
    emit('change')
  }
  const abort = new AbortController()
  async function send() {
    try {
      for (const [index, entry] of items.value.entries()) {
        if (entry.id) continue
        if (!entry.file) throw new FishingError('media', '附件信息不完整，请重新选择。')
        progress.value = '正在上传 ' + (index + 1) + ' / ' + items.value.length
        const body = new FormData()
        body.append('file', entry.file)
        if (entry.video) body.append('kind', 'video')
        const { data, error } = await fishing.functions.invoke('media-upload', {
          body,
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(90000)])
        })
        if (
          error ||
          !isObject(data) ||
          !str(data.id) ||
          data.kind !== (entry.video ? 'video' : 'image')
        )
          throw new FishingError(
            'upload',
            '第 ' + (index + 1) + ' 个附件上传失败，请检查文件格式或移除后重试。'
          )
        entry.id = str(data.id)
      }
      return items.value.map((item) => ({ id: item.id }))
    } finally {
      progress.value = ''
    }
  }
  onBeforeUnmount(() => {
    abort.abort()
    items.value.forEach((item) => {
      if (item.file) URL.revokeObjectURL(item.url)
    })
  })
  defineExpose({ send, count: computed(() => items.value.length) })
</script>
