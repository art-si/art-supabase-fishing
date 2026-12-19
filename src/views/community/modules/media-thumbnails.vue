<template>
  <div v-if="files.length" class="flex max-w-full flex-wrap items-start gap-2">
    <div
      v-for="(file, index) in cover ? files.slice(0, 1) : files"
      :key="file.url || index"
      class="group/thumbnail relative aspect-square max-w-full shrink-0"
      :style="{ width: size + 'px' }"
    >
      <button
        type="button"
        class="relative block size-full cursor-pointer overflow-hidden rounded-lg bg-g-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme disabled:cursor-not-allowed"
        :class="{ 'hover:ring-2 hover:ring-theme': !$slots.actions }"
        :aria-label="
          cover
            ? '预览' + label + '的图片，共' + files.length + '张'
            : (file.video ? '播放视频 ' : '预览图片 ') + (index + 1)
        "
        :disabled="!file.url"
        @click.stop="open(file, $event)"
        @dblclick.stop
        @keydown.enter.stop
        @keydown.space.stop
      >
        <span
          v-if="!file.url || failed.has(file.url)"
          class="flex size-full flex-col items-center justify-center gap-1 text-xs text-g-700"
        >
          <ArtSvgIcon class="text-xl" :icon="file.video ? 'ri:video-line' : 'ri:image-line'" />
          <template v-if="!cover">{{ file.url ? '点击重试' : '暂不可见' }}</template>
        </span>
        <template v-else-if="file.video">
          <video
            class="pointer-events-none size-full bg-black object-cover"
            :src="file.url"
            muted
            playsinline
            preload="metadata"
            aria-hidden="true"
            tabindex="-1"
            @error="unavailable(file.url)"
          />
          <span class="absolute inset-0 flex items-center justify-center bg-black/15">
            <span
              class="flex size-7 items-center justify-center rounded-lg bg-black/65 text-xl text-white"
            >
              <ArtSvgIcon icon="ri:play-fill" aria-hidden="true" />
            </span>
          </span>
        </template>
        <ElImage
          v-else
          :alt="cover ? label + '的图片' : ''"
          class="absolute! inset-0 size-full"
          fit="cover"
          :src="file.url"
          @error="unavailable(file.url)"
        />
        <span
          v-if="cover && files.length > 1"
          class="absolute right-0 bottom-0 rounded-tl bg-black/65 px-1 text-xs text-white"
          >{{ files.length }}</span
        >
      </button>
      <slot name="actions" :file="file" :index="index" />
    </div>
    <ElImageViewer
      v-if="active && !active.video"
      :url-list="images"
      :initial-index="images.indexOf(active.url)"
      teleported
      hide-on-click-modal
      @close="reset"
      @error="imageError"
    >
      <template #viewer-error>
        <p role="alert" class="rounded-lg bg-box px-4 py-3">图片加载失败，请重新打开内容。</p>
      </template>
    </ElImageViewer>
    <ArtDialog
      v-if="active?.video"
      ref="dialog"
      title="视频预览"
      width="min(760px, calc(100vw - 32px))"
      :show-footer="false"
      :show-form-focus-button="false"
      :show-fullscreen-button="false"
      :use-scrollbar="false"
      close-on-click-modal
      @close="stop"
      @closed="reset"
    >
      <ElAlert
        v-if="playbackError"
        type="warning"
        title="视频无法播放，请检查文件或重新打开内容。"
        show-icon
        :closable="false"
      />
      <video
        v-else
        ref="player"
        :src="active?.url"
        class="block max-h-[min(70dvh,calc(100dvh-9rem))] w-full rounded-lg bg-black object-contain"
        aria-label="视频播放器"
        playsinline
        controls
        autoplay
        @play="start"
        @error="videoError"
      />
    </ArtDialog>
  </div>
</template>
<script setup lang="ts">
  import { useEventBus } from '@vueuse/core'
  import { ElImageViewer } from 'element-plus'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'

  type Media = { url: string; video: boolean }
  const {
    files,
    size = 88,
    cover = false,
    label = ''
  } = defineProps<{
    files: readonly Media[]
    size?: number
    cover?: boolean
    label?: string
  }>()
  const emit = defineEmits<{ unavailable: [] }>()
  const images = computed(() =>
    files.filter((file) => !file.video && file.url).map((file) => file.url)
  )
  const failed = ref(new Set<string>())
  const active = shallowRef<Media>()
  const dialog = ref<ArtDialogExpose>()
  const player = ref<HTMLVideoElement>()
  const playbackError = ref(false)
  let trigger: HTMLElement | undefined

  // 同一抽屉内可能有原稿、改稿或多条回复，播放器只在用户选中视频后挂载。
  const playback = useEventBus<HTMLVideoElement>('fishing:media-play')
  playback.on((current) => {
    if (player.value !== current) player.value?.pause()
  })
  function start() {
    if (player.value) playback.emit(player.value)
  }
  function stop() {
    const video = player.value
    if (!video?.hasAttribute('src')) return
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
  function reset() {
    stop()
    active.value = undefined
    const button = trigger
    trigger = undefined
    nextTick(() => {
      if (button?.isConnected) button.focus({ preventScroll: true })
    })
  }
  async function open(file: Media, event: MouseEvent) {
    if (!file.url || active.value) return
    trigger = event.currentTarget as HTMLElement
    failed.value.delete(file.url)
    playbackError.value = false
    active.value = { ...file }
    if (file.video) {
      await nextTick()
      await dialog.value?.handleOpen()
    }
  }
  function unavailable(url: string) {
    if (failed.value.has(url) || !files.some((file) => file.url === url)) return
    failed.value.add(url)
    emit('unavailable')
  }
  function imageError(event: Event) {
    if (event.target instanceof HTMLImageElement)
      unavailable(event.target.getAttribute('src') || '')
  }
  function videoError() {
    if (!active.value || !player.value?.hasAttribute('src')) return
    stop()
    unavailable(active.value.url)
    playbackError.value = true
  }
  watch(
    () => files.map((file) => file.url),
    (urls) => {
      if (active.value && !urls.includes(active.value.url)) reset()
      for (const url of failed.value) if (!urls.includes(url)) failed.value.delete(url)
      if (urls.includes('')) unavailable('')
    },
    { immediate: true }
  )
  onDeactivated(reset)
  onBeforeUnmount(stop)
</script>
