import { storeToRefs } from 'pinia'
import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
import { ElMessage } from 'element-plus'
import { useArtFeedback } from '@/hooks/core/useArtFeedback'
import { useAuth } from '@/hooks/core/useAuth'
import type { ButtonMoreItem } from '@/components/core/forms/art-button-more/index.vue'
import type { Row } from '@fishing/api/catalog'
import { authorDraft } from '@fishing/api/author'
import { feedback, rpc } from '@fishing/api/client'
import { locateDistanceOrigin, type Point } from '@fishing/api/places'
import { decisions, rowSection } from '@fishing/domain/catalog'
import type PublishDialog from '@fishing/views/community/posts/modules/publish-dialog.vue'

export function useContentActions(
  page: string,
  process: (row: Row) => void,
  refresh: () => void,
  openThread?: (row: Row) => void
) {
  const { staff } = storeToRefs(useFishingUserStore())
  const { hasAuth } = useAuth()
  const { confirmAction } = useArtFeedback()
  const publisher = ref<InstanceType<typeof PublishDialog>>()
  const pending = ref('')
  const threads = page === 'posts' || page === 'comments' ? 'comments' : 'discussions'
  const parent = ['posts', 'spots', 'leads'].includes(page)
  const isParent = (section: string) => ['posts', 'spots', 'leads'].includes(section)
  const channelOpen = computed(() =>
    threads === 'comments' ? staff.value?.postComments : staff.value?.spotComments
  )
  const closeText = computed(
    () =>
      (staff.value?.comments ? (threads === 'comments' ? '钓友圈评论' : '钓位评论') : '全站评论') +
      '已关闭。历史记录仍可审核，移动端不展示评论和附件。'
  )
  function canOpenThread(row: Row) {
    return isParent(rowSection(page, row.kind)) && !!row.facts.topic && hasAuth(threads + ':View')
  }
  function canReply(row: Row) {
    return (
      !!staff.value?.owner && row.state === 'published' && !!row.facts.topic && !!channelOpen.value
    )
  }
  function actions(row: Row) {
    const section = rowSection(page, row.kind)
    const isComment = ['comments', 'discussions'].includes(section)
    const list: ButtonMoreItem[] = []
    const own = row.own || row.id === staff.value?.id
    function add(key: string, label: string, icon: string, auth = section + ':View') {
      list.push({ key, label, icon, auth })
    }
    const published = row.state === 'published'
    if (staff.value?.owner && published && own && (section === 'spots' || section === 'posts'))
      add('author', section === 'spots' ? '修改我的钓位' : '修改我的动态', 'ri:edit-line')
    if (staff.value?.owner && published && (section === 'zones' || section === 'official'))
      add('feedback', '反馈垂钓情况', 'ri:chat-quote-line')
    if (staff.value?.owner && section === 'zones' && row.own && row.revision > 0)
      add('withdraw', '撤回提醒', 'ri:map-pin-line')
    if (canOpenThread(row))
      add(
        'thread',
        threads === 'comments' ? '查看评论' : '查看讨论',
        'ri:chat-1-line',
        threads + ':View'
      )
    if (staff.value?.owner && published && row.facts.topic && (isParent(section) || isComment)) {
      if (canReply(row))
        add(
          'reply',
          isComment ? '回复' : section === 'posts' ? '发表评论' : '发起讨论',
          'ri:chat-quote-line'
        )
      if (isParent(section)) {
        add('like', row.facts.liked ? '取消点赞' : '点赞', 'ri:thumb-up-line')
        add('bookmark', row.facts.saved ? '取消收藏' : '收藏', 'ri:star-line')
      }
    }
    if (
      staff.value?.owner &&
      !own &&
      ((published && ['spots', 'posts', 'comments'].includes(section)) || section === 'users')
    )
      add('report', '举报与纠错', 'ri:alarm-warning-line')
    const reviewable =
      section === 'reports'
        ? row.state === 'pending'
        : decisions(section, row.state, !!staff.value?.owner, own).length > 0
    if (
      section !== 'users' &&
      reviewable &&
      row.reviewPhase !== 'automatic' &&
      hasAuth(section + ':Manage') &&
      !(section === 'comments' && row.state === 'hidden' && !staff.value?.postComments)
    ) {
      add(
        'process',
        section === 'reports' ? '处理举报' : '审核与处理',
        'ri:checkbox-circle-line',
        section + ':Manage'
      )
    }
    return list
  }
  async function run(row: Row, key: string | number) {
    const section = rowSection(page, row.kind)
    if (!actions(row).some((a) => a.key === key) || pending.value) return
    if (key === 'process') return process(row)
    if (key === 'thread') return openThread?.(row)
    if (key === 'reply') return publisher.value?.handleOpen(threads, section, row)
    if (key === 'report') return publisher.value?.handleOpen('reports', section, row)
    if (key === 'feedback') return publisher.value?.handleOpen('feedback', section, row)
    if (key !== 'like' && key !== 'bookmark' && key !== 'author' && key !== 'withdraw') return
    const actor = staff.value?.id
    pending.value = row.id
    try {
      if (key === 'withdraw') {
        await confirmAction('撤回「' + row.title + '」后，地图将不再显示这条禁钓提醒。', {
          title: '撤回禁钓提醒',
          confirmButtonText: '确认撤回',
          closeOnClickModal: false
        })
        if (actor !== staff.value?.id || !staff.value?.owner) return
        await rpc('fishing_zones_write', 'withdraw', {
          id: row.id,
          revision: row.revision,
          request_id: crypto.randomUUID()
        })
        ElMessage.success('提醒已撤回')
        refresh()
        return
      }
      if (key === 'author') {
        const draft = await authorDraft(section, row.id)
        if (actor === staff.value?.id)
          await publisher.value?.handleOpen(section, section, row, draft)
        return
      }
      const enabled = key === 'like' ? !row.facts.liked : !row.facts.saved
      if (section === 'posts')
        await rpc('fishing_write', 'reaction', { id: row.id, kind: key, enabled })
      else
        await rpc('fishing_spot_community', 'react', {
          target: row.facts.topic,
          kind: key,
          enabled
        })
      ElMessage.success((enabled ? '已' : '已取消') + (key === 'like' ? '点赞' : '收藏'))
      refresh()
    } catch (e) {
      if (e === 'cancel' || e === 'close') return
      ElMessage.error(feedback(e))
    } finally {
      pending.value = ''
    }
  }
  return {
    publisher,
    actions,
    run,
    pending,
    threads,
    parent,
    canOpenThread,
    canReply,
    channelOpen,
    closeText
  } as const
}

export function useWorkspaceLocation(enabled: boolean, refresh: () => void) {
  const origin = shallowRef<Point & { crs: string; city?: string }>()
  const locating = ref(false)
  const locationError = ref('')
  const stop = new AbortController()
  onBeforeUnmount(() => stop.abort())
  async function locate() {
    if (!enabled || locating.value) return
    locating.value = true
    try {
      const fix = await locateDistanceOrigin(stop.signal)
      if (stop.signal.aborted) return
      origin.value = fix
      locationError.value = ''
      refresh()
    } catch (error) {
      if (!stop.signal.aborted)
        locationError.value = feedback(error, '暂时无法获取设备位置，请稍后重试。')
    } finally {
      locating.value = false
    }
  }
  function useReference({ longitude, latitude }: Point) {
    if (locating.value || stop.signal.aborted) return
    origin.value = { longitude, latitude, crs: 'GCJ-02', source: 'search' }
    locationError.value = ''
    refresh()
  }
  onMounted(locate)
  return { origin, locating, locationError, locate, useReference }
}
