<template>
  <ArtDialog ref="dialog" :confirm-disabled="!ready">
    <div v-if="opened" class="min-w-0 space-y-3" :class="{ publication: mapped }">
      <div v-if="target && !draft" class="rounded-lg bg-g-100 p-3 text-sm">
        <strong class="line-clamp-2 break-all">{{ target.title }}</strong>
        <UserIdentityCell
          v-if="target.author || target.handle"
          class="mt-2"
          :name="target.author || '已注销'"
          :account="target.handle"
          :avatar="target.avatarUrl"
        />
        <p v-else-if="target.summary" class="mt-1 truncate text-xs text-g-700">{{
          target.summary
        }}</p>
      </div>
      <p v-if="mode === 'feedback' && feedbackInfo" class="text-sm text-g-700">{{
        feedbackInfo
      }}</p>
      <ArtForm v-model="model" root-class="p-0!" :items="items" :span="24" label-position="top">
        <template #waterPicker>
          <PlacePicker
            v-model="place"
            :disabled="busy"
            :verify-fishing-ban="mode === 'spots'"
            :prefill="!draft"
            :origin="origin"
            :hint="
              mode === 'zones' ? '提醒会在地图上公开展示，请核对适用范围和有效期。' : visibilityNote
            "
          />
        </template>
      </ArtForm>
      <MediaPicker
        v-if="conversation || mode === 'spots' || mode === 'posts'"
        ref="media"
        :initial="draft?.files"
        :limit="conversation ? 6 : 9"
        :video="mode === 'posts' || mode === 'comments'"
        :disabled="busy"
        @change="resetAttempt"
      />
      <ElCheckbox v-if="mode === 'zones'" v-model="consent" :disabled="busy"
        >确认公开位置和依据，并已核对适用范围</ElCheckbox
      >
    </div>
    <template #footer-left>
      <span
        v-if="error || hint"
        :role="error ? 'alert' : 'status'"
        class="block max-w-full break-words text-xs leading-5"
        :class="error ? 'text-danger' : 'text-g-700'"
        >{{ error || hint }}</span
      >
    </template>
  </ArtDialog>
</template>
<script setup lang="ts">
  import { useMediaQuery } from '@vueuse/core'
  import { UserIdentityCell } from '@/management'
  import { storeToRefs } from 'pinia'
  import { useFishingUserStore } from '@fishing/store/modules/fishing-user'
  import { ElMessage } from 'element-plus'
  import type { ArtDialogExpose } from '@/components/core/dialogs/art-dialog/types'
  import type { FormItem } from '@/components/core/forms/art-form/index.vue'
  import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
  import { feedback, FishingError, isObject, rpc, fishing, str } from '@fishing/api/client'
  import { chinaTime, type AuthorDraft } from '@fishing/api/author'
  import { checkBan, type Place, type Point } from '@fishing/api/places'
  import type { Row } from '@fishing/api/catalog'
  import PlacePicker from '@fishing/views/waters/spots/modules/place-picker.vue'
  import MediaPicker from '@fishing/views/community/modules/media-picker.vue'
  const { staff } = storeToRefs(useFishingUserStore())

  const { origin } = defineProps<{ origin?: Point }>()
  const emit = defineEmits<{ saved: [section: string] }>()
  const dialog = ref<ArtDialogExpose>(),
    media = ref<InstanceType<typeof MediaPicker>>()
  const opened = ref(false),
    busy = ref(false),
    error = ref(''),
    consent = ref(false)
  const mode = ref(''),
    source = ref(''),
    target = shallowRef<Row>(),
    place = shallowRef<Place>()
  const conversation = computed(() => ['comments', 'discussions'].includes(mode.value))
  const mapped = computed(() => ['posts', 'spots', 'zones'].includes(mode.value))
  const wide = useMediaQuery('(min-width: 1200px)')
  const desktop = useMediaQuery('(min-width: 992px)')
  const reply = computed(() => ['comments', 'discussions'].includes(source.value))
  const draft = shallowRef<AuthorDraft>()
  const audiences = useDictionaryOptions('audience'),
    fishingStates = useDictionaryOptions('fishingStatus'),
    votes = useDictionaryOptions('zoneFeedback')
  const voteVersion = ref(''),
    feedbackInfo = ref('')
  const methods = useDictionaryOptions('fishingMethod'),
    species = useDictionaryOptions('fishSpecies'),
    waters = useDictionaryOptions('waterType'),
    fees = useDictionaryOptions('spotFee')
  const postKinds = useDictionaryOptions('postKind'),
    topics = useDictionaryOptions('experienceTopic'),
    baits = useDictionaryOptions('fishingBait'),
    additives = useDictionaryOptions('fishingAdditive'),
    units = useDictionaryOptions('weightUnit')
  function fresh() {
    const now = chinaTime()
    return {
      name: '',
      audience: audiences.find((o) => o.value === 'public')?.value || '',
      fishing_status: 'allowed',
      vote: '',
      water_type: waters[0]?.value || '',
      species: [] as string[],
      fee_note: fees.find((o) => o.value === '未核实')?.value || '',
      kind: postKinds[0]?.value || '',
      title: '',
      body: '',
      description: '',
      access_note: '',
      topic: '',
      method: [] as string[],
      bait: [] as string[],
      additives: [] as string[],
      count: '',
      length: '',
      weight: '',
      unit: units.find((o) => o.value === 'kg')?.value || '',
      observed_on: now.slice(0, 10),
      occurred_at: now,
      expires_on: '',
      radius_m: '200',
      source_url: ''
    }
  }
  const model = ref(fresh())
  const visibilityNote = computed(() => {
    if (model.value.audience === 'private')
      return draft.value
        ? '保存后立即转为仅自己可见，并从管理列表移除。'
        : '仅保存到当前钓友的移动端，不进入管理列表。'
    if (mode.value === 'posts') return '公开动态仅展示出钓的大致位置。'
    if (draft.value && draft.value.precision !== 'exact') return '保留原位置精度，不公开精确图钉。'
    return '共享钓位将公开图钉位置和到达说明。'
  })
  const catchPost = computed(() => mode.value === 'posts' && model.value.kind === 'catch')
  const items = computed<FormItem[]>(() => {
    const disabled = busy.value
    const field = (
      key: string,
      label: string,
      max: number,
      rows = 0,
      placeholder = '选填'
    ): FormItem => ({
      key,
      label,
      type: rows ? 'textarea' : 'input',
      props: { maxlength: max, disabled, placeholder, rows, showWordLimit: max >= 40 }
    })
    const select = (
      key: string,
      label: string,
      options: typeof species,
      multiple = false,
      required = false
    ): FormItem => ({
      key,
      label,
      type: 'select',
      props: {
        filterable: true,
        multiple,
        collapseTags: multiple,
        collapseTagsTooltip: multiple,
        options,
        disabled: disabled || !options.length,
        clearable: !required,
        placeholder: options.length ? '请选择' + label : '暂无可选项'
      }
    })
    const date = (key: string, label: string, time = false): FormItem => ({
      key,
      label,
      type: 'date',
      props: {
        type: time ? 'datetime' : 'date',
        class: 'w-full!',
        valueFormat: time ? 'YYYY-MM-DD HH:mm:ss' : 'YYYY-MM-DD',
        disabled,
        clearable: false
      }
    })
    const audience = select('audience', '谁可以看', audiences, false, true)
    const waterPicker: FormItem = {
      key: 'waterPicker',
      label: '',
      labelWidth: 0,
      span: desktop.value ? 16 : 24
    }
    const quarter = wide.value ? 6 : 12
    const third = desktop.value ? 8 : 12
    if (mode.value === 'feedback')
      return [select('vote', '垂钓情况', votes, false, true), field('body', '补充说明', 500, 3)]
    if (mode.value === 'spots')
      return [
        { ...field('name', '钓位名称', 60, 0, place.value?.name || '留空使用水域名称'), span: 12 },
        { ...audience, span: 12 },
        waterPicker,
        { ...select('water_type', '水域类型', waters, false, true), span: third },
        { ...select('fee_note', '费用说明', fees), span: draft.value ? quarter : third },
        { ...select('species', '常见鱼种', species, true), span: draft.value ? quarter : third },
        { ...date('observed_on', '信息核实日期'), span: draft.value ? quarter : third },
        ...(draft.value
          ? [{ ...select('fishing_status', '垂钓状态', fishingStates, false, true), span: quarter }]
          : []),
        { ...field('description', '水域与鱼情', 1000, 3, '水情、环境和安全提醒'), span: 12 },
        { ...field('access_note', '到达说明', 500, 3, '停车入口、步行路线和岸边位置'), span: 12 }
      ]
    if (mode.value === 'posts') {
      const fields: FormItem[] = [
        {
          key: 'kind',
          label: '动态类型',
          type: 'segment',
          span: wide.value ? 6 : third,
          props: { options: postKinds, disabled, block: true, ariaLabel: '动态类型' }
        },
        { ...field('title', '动态标题', 60), span: wide.value ? 12 : third },
        { ...audience, span: wide.value ? 6 : third },
        ...(desktop.value ? [waterPicker] : []),
        {
          ...(catchPost.value
            ? date('occurred_at', '出钓时间', true)
            : select('topic', '心得主题', topics)),
          span: third
        },
        ...(!desktop.value ? [waterPicker] : []),
        field('body', '正文', 2000, 3, '填写正文或添加照片、视频')
      ]
      if (catchPost.value)
        fields.push(
          ...[
            select('species', '鱼种', species, true),
            select('method', '钓法', methods, true),
            select('bait', '饵料', baits, true),
            select('additives', '小药', additives, true),
            field('count', '尾数', 5),
            field('length', '鱼长（厘米）', 9),
            field('weight', '总重量', 10),
            select('unit', '重量单位', units, false, true)
          ].map((item) => ({ ...item, span: quarter }))
        )
      return fields
    }
    if (mode.value === 'zones')
      return [
        field('title', '提醒标题', 80, 0, '请填写 2 至 80 个字'),
        { ...waterPicker, span: 24 },
        {
          ...field('radius_m', '提醒半径（米）', 4, 0, '50 至 5000 米'),
          span: desktop.value ? 8 : 24
        },
        { ...date('observed_on', '核实日期'), span: third },
        { ...date('expires_on', '有效期至'), span: third },
        field('description', '禁钓依据', 1000, 4, '描述规定、现场告示及范围，至少 10 个字'),
        field('source_url', '依据链接', 1000, 0, '选填，请使用 HTTPS 链接')
      ]
    return [
      field(
        'body',
        mode.value === 'reports'
          ? '举报说明'
          : reply.value
            ? '回复内容'
            : mode.value === 'comments'
              ? '评论内容'
              : '讨论内容',
        500,
        5,
        mode.value === 'reports' ? '请填写举报或纠错的具体原因' : '写下你的想法或添加附件'
      )
    ]
  })
  let actor = '',
    attempt = ''
  const hasText = computed(() => !!model.value.body?.trim() || !!media.value?.count)
  const validNumber = (v: string, integer = false, max = 10000) =>
    !v || ((integer ? /^\d+$/ : /^(?:\d+(?:\.\d*)?|\.\d+)$/).test(v.trim()) && Number(v) <= max)
  watch(
    () => model.value.unit,
    (unit, last) => {
      if (
        !last ||
        !unit ||
        last === unit ||
        !model.value.weight ||
        !validNumber(model.value.weight, false, last === 'jin' ? 20000 : 10000)
      )
        return
      model.value.weight = String(Number(model.value.weight) * (unit === 'jin' ? 2 : 0.5))
    }
  )
  const hint = computed(() => {
    if (!opened.value || busy.value) return ''
    const m = model.value
    if (mapped.value && !place.value) return '请先在地图选取水域'
    if (['posts', 'spots'].includes(mode.value) && !['public', 'private'].includes(m.audience))
      return '请选择谁可以看'
    if (mode.value === 'spots' || mode.value === 'zones') {
      const today = chinaTime().slice(0, 10)
      if (!m.observed_on || m.observed_on > today) return '核实日期不可晚于今天'
      if (mode.value === 'zones') {
        if (m.title?.trim().length < 2 || !m.title?.trim()) return '请填写至少 2 个字的标题'
        if (!m.description?.trim() || m.description.trim().length < 10)
          return '禁钓依据至少填写 10 个字'
        if (!/^\d+$/.test(m.radius_m) || Number(m.radius_m) < 50 || Number(m.radius_m) > 5000)
          return '半径应为 50 至 5000 米的整数'
        if (Date.parse(today) - Date.parse(m.observed_on) > 90 * 86400000)
          return '请选择最近 90 天内的核实日期'
        if (
          !m.expires_on ||
          m.expires_on < today ||
          Date.parse(m.expires_on) - Date.parse(m.observed_on) > 180 * 86400000
        )
          return '有效期从今天起，最晚到核实后 180 天'
        if (
          m.source_url?.trim() &&
          !/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?(?:\/\S*)?$/.test(m.source_url.trim())
        )
          return '请填写有效的 HTTPS 依据链接'
        if (!consent.value) return '请确认公开位置和依据'
      } else {
        if (!m.water_type || !m.fishing_status) return '请选择水域类型和垂钓状态'
        if (m.species.join('、').length > 60) return '常见鱼种总长度不能超过 60 个字'
      }
    } else if (mode.value === 'posts') {
      if (!m.kind) return '请选择动态类型'
      if (!hasText.value) return '填写正文或添加照片、视频'
      if (catchPost.value) {
        if (!m.occurred_at) return '请选择出钓时间'
        if (!validNumber(m.count, true)) return '尾数应为 0 至 10000 的整数'
        if (!validNumber(m.length)) return '鱼长应在 0 至 10000 厘米之间'
        if (!m.unit || !validNumber(m.weight, false, m.unit === 'jin' ? 20000 : 10000))
          return '请核对重量和单位，最多 10000 公斤'
        if ([m.species, m.method, m.bait, m.additives].some((a) => a.join('、').length > 60))
          return '鱼种、钓法、饵料和小药每项最多 60 个字'
      }
    } else if (mode.value === 'feedback') {
      if (!voteVersion.value || !m.vote) return '请选择垂钓情况'
    } else if (mode.value === 'reports') {
      if (!target.value || !m.body?.trim()) return '请填写举报或纠错的原因'
    } else if (!target.value?.facts.topic || !hasText.value) return '填写内容或添加附件'
    return ''
  })
  const ready = computed(
    () =>
      opened.value && !busy.value && !!staff.value?.owner && staff.value.id === actor && !hint.value
  )
  function resetAttempt() {
    attempt = ''
    error.value = ''
  }
  watch([model, place], resetAttempt, { deep: true })
  async function handleOpen(kind: string, from = '', row?: Row, edit?: AuthorDraft) {
    if (!staff.value?.owner || busy.value || opened.value) return
    actor = staff.value.id
    mode.value = kind
    source.value = from
    target.value = row
    draft.value = edit
    place.value = edit?.place
    consent.value = false
    voteVersion.value = feedbackInfo.value = ''
    model.value = { ...fresh(), ...edit?.fields }
    resetAttempt()
    const titles: Record<string, string> = {
      spots: '新增钓位',
      posts: '发布动态',
      feedback: '反馈垂钓情况',
      reports: '举报与纠错',
      zones: '新增禁钓提醒',
      comments: '发表评论',
      discussions: '发起讨论'
    }
    const title = edit
      ? kind === 'posts'
        ? '修改我的动态'
        : '修改我的钓位'
      : reply.value && conversation.value
        ? '回复' + (kind === 'comments' ? '评论' : '讨论')
        : titles[kind]
    opened.value = true
    await dialog.value?.handleOpen(undefined, {
      title,
      subtitle:
        kind === 'posts' && !edit
          ? '站点管理员新建的公开动态将直接发布。选择「仅自己」时，动态只保存在个人账号下。'
          : conversation.value
            ? '纯文字评论经 AI 判定合规后自动发布。疑似违规、无法判断或带附件时，由其他审核员复核。'
            : kind === 'posts'
              ? '公开内容审核通过后可见。图片和视频需由其他审核员审核发布。'
              : '以当前登录账号提交，与钓友集移动端同步。',
      size: mapped.value ? 'xl' : 'sm',
      confirmText: edit
        ? '保存修改'
        : kind === 'feedback'
          ? '提交反馈'
          : kind === 'reports'
            ? '提交举报'
            : kind === 'spots'
              ? '发布钓位'
              : kind === 'zones'
                ? '发布提醒'
                : title,
      onOpen: async () => {
        if (kind !== 'feedback' || !row) return
        try {
          const data = await rpc('fishing_zone_feedback', 'state', {
            source: from === 'official' ? 'official' : 'community',
            id: row.id
          })
          if (target.value !== row || !opened.value) return
          if (!isObject(data) || !str(data.version))
            throw new FishingError('vote', '暂时无法核实反馈状态。')
          voteVersion.value = str(data.version)
          model.value.vote = str(data.mine)
          model.value.body = str(data.note)
          feedbackInfo.value =
            String(data.can_fish) +
            ' / ' +
            String(data.total) +
            ' 位钓友认为可钓。' +
            (from === 'official' ? '反馈不会改变官方禁钓规定。' : '实际范围以现场公告为准。')
        } catch {
          if (target.value === row) error.value = '此区域暂不支持反馈，请核对有效期与范围。'
        }
      },
      onConfirm: submit,
      onClose: () => !busy.value,
      onReset: () => {
        opened.value = false
        place.value = undefined
        target.value = undefined
        draft.value = undefined
        model.value = fresh()
      }
    })
  }
  async function publish(id: string, attachments: { id?: string }[]) {
    const m = model.value,
      p = place.value,
      t = target.value
    if (mode.value === 'feedback' && t)
      return rpc('fishing_zone_feedback', 'vote', {
        source: source.value === 'official' ? 'official' : 'community',
        id: t.id,
        version: voteVersion.value,
        vote: m.vote,
        note: m.body?.trim() || ''
      })
    if (mode.value === 'reports' && t) {
      const type = (
        { posts: 'post', spots: 'spot', comments: 'comment', users: 'profile' } as Record<
          string,
          string
        >
      )[source.value]
      return rpc('fishing_reports', 'submit', { type, id: t.id, reason: m.body.trim() })
    }
    if (conversation.value && t) {
      const common = {
        id,
        body: m.body.trim(),
        reply_to_id: reply.value ? t.id : null,
        media: attachments
      }
      return mode.value === 'comments'
        ? rpc('fishing_write', 'comment', { ...common, post_id: t.facts.topic.slice(5) })
        : rpc('fishing_spot_community', 'comment', { ...common, target: t.facts.topic })
    }
    if (!p) throw new FishingError('map', '请重新选择位置。')
    const location = {
      latitude: p.latitude,
      longitude: p.longitude,
      location_label: p.name.slice(0, 160)
    }
    const writeContent = async (fields: Record<string, unknown>) => {
      const edit = draft.value
      if (edit)
        return rpc('fishing_write', 'update_content', {
          ...fields,
          type: edit.type,
          id: edit.id,
          revision: edit.revision,
          request_id: id
        })
      if (mode.value === 'posts') {
        if (m.audience === 'private') return rpc('fishing_write', 'save_post', { ...fields, id })
        const result = await rpc('fishing_admin', 'create_post', {
          ...fields,
          id,
          section: 'posts'
        })
        if (!isObject(result) || result.id !== id || result.status !== 'published')
          throw new FishingError('response', '未确认动态已发布，请检查列表后再试。')
        return result
      }
      if (m.audience === 'private') return rpc('fishing_write', 'save_spot', { ...fields, id })
      return rpc('fishing_admin', 'create_spot', { ...fields, id, section: 'spots' })
    }
    if (mode.value === 'spots') {
      if (m.fishing_status !== 'prohibited') await checkBan(p)
      if (!opened.value || staff.value?.id !== actor || !staff.value.owner) return
      return writeContent({
        ...location,
        precision: draft.value?.precision || 'exact',
        audience: m.audience,
        city: p.city,
        fishing_status: m.fishing_status,
        name: m.name?.trim() || p.name.slice(0, 60),
        species: m.species.join('、'),
        description: m.description || '',
        fee_note: m.fee_note || '',
        water_type: m.water_type,
        observed_on: m.observed_on,
        access_note: m.access_note || '',
        media: attachments
      })
    }
    if (mode.value === 'zones')
      return rpc('fishing_zones_write', 'submit', {
        ...location,
        id,
        request_id: id,
        crs: 'GCJ-02',
        consent: consent.value,
        title: m.title.trim(),
        description: m.description.trim(),
        radius_m: Number(m.radius_m),
        source_url: m.source_url?.trim() || '',
        observed_on: m.observed_on,
        expires_on: m.expires_on
      })
    const caught = catchPost.value
    return writeContent({
      title: m.title?.trim() || '',
      body: m.body?.trim() || '',
      kind: m.kind,
      audience: m.audience,
      topic: caught ? '' : m.topic || '',
      species: caught ? m.species.join('、') : '',
      method: caught ? m.method.join('、') : '',
      bait: caught ? m.bait.join('、') : '',
      additives: caught ? m.additives.join('、') : '',
      count: caught ? m.count : '',
      weight: caught && m.weight ? String(Number(m.weight) / (m.unit === 'jin' ? 2 : 1)) : '',
      length: caught ? m.length : '',
      occurred_at: caught ? m.occurred_at.replace(' ', 'T') + '+08:00' : null,
      occurred_on: caught ? m.occurred_at.slice(0, 10) : m.observed_on,
      location_label: p.name.slice(0, 80),
      location_longitude: Math.round(p.longitude / 0.02) * 0.02,
      location_latitude: Math.round(p.latitude / 0.02) * 0.02,
      media: attachments
    })
  }
  async function submit() {
    if (!ready.value) return false
    busy.value = true
    error.value = ''
    attempt ||= crypto.randomUUID()
    try {
      let review = false
      if (conversation.value) {
        const { data, error: failed } = await fishing.rpc('fishing_comment_access', {
          scope: mode.value === 'comments' ? 'posts' : 'spots'
        })
        if (failed || !data?.enabled || !data.write || (reply.value && !data.reply))
          throw new FishingError('access', '当前无法发布评论或回复，请检查评论设置。')
        review = data.review === true
      }
      const attachments = (await media.value?.send()) ?? []
      if (!opened.value || staff.value?.id !== actor || !staff.value.owner) return false
      const result = await publish(attempt, attachments)
      if (result !== true && !isObject(result))
        throw new FishingError('response', '未收到保存结果，请核实后再试。')
      const pending = conversation.value ? review : isObject(result) && result.status === 'pending'
      ElMessage.success(
        isObject(result) && result.duplicate
          ? '已提交过此举报'
          : ['posts', 'spots'].includes(mode.value) && model.value.audience === 'private'
            ? '已保存，仅自己可见'
            : pending
              ? attachments.length
                ? '已提交，等待其他审核员审核发布'
                : conversation.value
                  ? '已提交，AI 判定合规后自动发布'
                  : '已提交审核，通过后其他钓友可见'
              : draft.value
                ? '已保存修改'
                : mode.value === 'posts'
                  ? '动态已发布'
                  : mode.value === 'zones'
                    ? '已发布禁钓提醒'
                    : '提交成功'
      )
      emit('saved', draft.value ? 'update' : mode.value)
      return true
    } catch (e) {
      error.value = feedback(e)
      return false
    } finally {
      busy.value = false
    }
  }
  onBeforeUnmount(() => {
    opened.value = false
  })
  defineExpose({ handleOpen })
</script>

<style scoped>
  .publication :deep(.el-form-item) {
    margin-bottom: 10px;
  }

  .publication :deep(.art-address-picker .el-form-item) {
    margin-bottom: 0;
  }

  .publication :deep(.el-form-item--label-top > .el-form-item__label) {
    --el-component-custom-height: 22px;

    margin-bottom: 5px;
  }
</style>
