<template>
  <section class="min-w-0 space-y-2" :aria-label="avatar ? '个人头像' : '发布附件'">
    <div class="flex items-center justify-between gap-3 text-sm">
      <span>{{ avatar ? '头像' : video ? '照片与视频' : '照片' }}</span>
      <span v-if="!avatar" class="text-xs tabular-nums text-g-700" aria-live="polite"
        >{{ items.length }}/{{ limit }}</span
      >
    </div>
    <!-- 保持选择器挂载，避免提交时卸载 ElUpload 导致重试所需的本地预览失效。 -->
    <div
      class="flex flex-wrap items-start gap-2"
      :class="{ 'mixed-upload': clips.length > 0 }"
      :inert="disabled"
    >
      <ArtUploadImage
        :model-value="photos"
        :title="
          avatar ? '上传头像' : items.length ? '继续添加' : video ? '添加照片或视频' : '添加照片'
        "
        :width="avatar || items.length ? 88 : '100%'"
        :height="items.length ? 88 : 84"
        :show-resource-picker="false"
        :resource-can-upload="!disabled && items.length < limit"
        :file-type="accept"
        :file-size="(video ? 20 : 8) * 1024 * 1024"
        :limit="limit - clips.length"
        :before-upload="validate"
        :upload-request="stage"
        :multiple="limit > 1"
        @update:model-value="syncPhotos"
      />
      <MediaThumbnails :files="clips" class="contents!">
        <template #actions="{ index }">
          <div
            class="pointer-events-none absolute inset-0 rounded-lg transition-colors group-focus-within/thumbnail:bg-slate-900/52 group-hover/thumbnail:bg-slate-900/52"
          >
            <ArtIconButton
              class="clip-remove pointer-events-auto absolute top-1 right-1 opacity-0 group-focus-within/thumbnail:opacity-100 group-hover/thumbnail:opacity-100 [@media(hover:none)]:opacity-100"
              tone="danger"
              icon="ri:delete-bin-2-line"
              :disabled="disabled"
              :label="'删除视频 ' + (index + 1)"
              @click.stop="removeClip(clips[index])"
            />
          </div>
        </template>
      </MediaThumbnails>
    </div>
    <p class="text-xs leading-5 text-g-700">
      JPG、PNG 每张不超过 8 MB。{{ video ? 'MP4 每个不超过 20 MB。' : '' }}
    </p>
    <p v-if="progress" role="status" class="text-sm text-theme">{{ progress }}</p>
  </section>
</template>
<script setup lang="ts">
  import { ElMessage } from 'element-plus'
  import ArtUploadImage from '@/components/core/forms/art-upload-image/index.vue'
  import ArtIconButton from '@/components/core/widget/art-icon-button/index.vue'
  import { fishing, FishingError, isObject, str } from '@fishing/api/client'
  import type { Attachment } from '@fishing/api/author'
  import MediaThumbnails from './media-thumbnails.vue'
  const { limit, video, disabled, initial, avatar } = defineProps<{
    avatar?: boolean
    initial?: Attachment[]
    limit: number
    video: boolean
    disabled: boolean
  }>()
  const accept = computed(() => 'image/jpeg,image/png' + (video ? ',video/mp4' : ''))
  const items = ref<Attachment[]>([...(initial || [])])
  const photos = computed(() => items.value.filter((item) => !item.video).map((item) => item.url))
  const clips = computed(() => items.value.filter((item) => item.video))
  const progress = ref('')
  const emit = defineEmits<{ change: [] }>()
  function validate(file: File) {
    if (disabled) return false
    if (items.value.length >= limit) {
      ElMessage.warning('最多选择 ' + limit + ' 个附件。')
      return false
    }
    const clip = file.type === 'video/mp4'
    if (
      !accept.value.split(',').includes(file.type) ||
      !file.size ||
      file.size > (clip ? 20 : 8) * 1024 * 1024
    ) {
      ElMessage.warning('请检查文件格式和大小。')
      return false
    }
    return true
  }
  // Pro 只负责选取和预览。保留原始混排顺序，提交并通过权限检查后才上传至 Fishing。
  const staged = new Map<string, Attachment>()
  async function stage(file: File) {
    const url = URL.createObjectURL(file)
    staged.set(url, { file, url, video: file.type === 'video/mp4' })
    return [{ url, originName: file.name }]
  }
  function release(entry: Attachment) {
    if (entry.file) URL.revokeObjectURL(entry.url)
  }
  function syncPhotos(value: string | string[]) {
    if (disabled) return
    const urls = Array.isArray(value) ? value : [value]
    const next = items.value.filter((item) => {
      if (item.video || urls.includes(item.url)) return true
      release(item)
      return false
    })
    for (const url of urls) {
      const item = staged.get(url)
      if (!item) continue
      next.push(item)
      staged.delete(url)
    }
    items.value = next
    emit('change')
  }
  function removeClip(clip: Attachment) {
    if (disabled) return
    items.value = items.value.filter((item) => item.url !== clip.url)
    release(clip)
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
    staged.forEach(release)
    items.value.forEach(release)
  })
  defineExpose({
    send,
    count: computed(() => items.value.length),
    changed: computed(
      () =>
        items.value.length !== (initial?.length ?? 0) ||
        items.value.some((file, i) => !file.id || file.id !== initial?.[i]?.id)
    )
  })
</script>

<style scoped>
  /* 让照片和视频在同一行流式换行，沿用 Pro 添加入口的 order。 */
  .mixed-upload :deep(.art-upload:not(.is-readonly)),
  .mixed-upload :deep(.el-upload-list) {
    display: contents;
  }

  .clip-remove.art-icon-button {
    width: 32px;
    height: 32px;
    color: white;
    background-color: rgb(15 23 42 / 48%);
    border: 1px solid rgb(255 255 255 / 38%);
    border-radius: var(--art-control-radius);
  }

  .clip-remove.art-icon-button:not(:disabled):is(:hover, :focus-visible) {
    color: white;
    background-color: var(--el-color-danger);
    border-color: color-mix(in srgb, var(--el-color-danger) 65%, white);
  }
</style>
