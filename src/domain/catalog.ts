export const names: Record<string, string> = {
  pending: '待处理',
  published: '已发布',
  hidden: '已隐藏',
  rejected: '已退回',
  actioned: '已处理',
  dismissed: '未采取措施',
  unavailable: '内容不可用',
  member: '普通钓友',
  moderator: '审核员',
  owner: '站点管理员',
  muted: '限制发言',
  suspended: '已停用',
  active: '正常',
  edit_content: '编辑内容',
  delete_content: '删除内容',
  posts: '钓鱼圈',
  comments: '评论管理',
  updates: '修改稿',
  reports: '举报与纠错',
  zones: '禁钓提醒',
  spots: '钓位管理',
  edit_profile: '编辑资料',
  disable_account: '停用账号',
  enable_account: '恢复账号',
  delete_account: '永久删除账号',
  enabled: '已开启',
  disabled: '已关闭',
  review: '待核验',
  withdrawn: '已撤下',
  post: '动态',
  spot: '钓位',
  comment: '评论',
  profile: '钓友资料',
  catch: '渔获',
  experience: '心得',
  reply: '回复',
  discussion: '讨论',
  zone: '禁钓提醒',
  official: '官方禁钓区',
  lead: '钓位线索',
  report: '举报',
  settings: '评论设置',
  comment_policy: '修改评论设置',
  comment_access: '调整个人评论权限',
  dictionaries: '业务字典',
  save_option: '更新字典',
  new: '新增',
  users: '用户管理',
  hide: '隐藏并结案',
  dismiss: '不处理内容',
  grant: '授予审核权限',
  revoke: '撤销审核权限',
  mute1: '限制发言 1 天',
  mute7: '限制发言 7 天',
  mute30: '限制发言 30 天',
  unmute: '解除发言限制',
  enable: '开启评论',
  disable: '关闭评论',
  withdraw: '撤下线索',
  recheck: '送回核验',
  discussions: '钓位讨论',
  leads: '钓位线索',
  public: '公开',
  followers: '关注者可见',
  friends: '好友可见'
}
export const label = (code: string) => names[code] || code || '—'
export const tone = (code: string) => {
  if (
    [
      'hidden',
      'rejected',
      'muted',
      'disabled',
      'withdrawn',
      'revoke',
      'hide',
      'suspended',
      'disable_account',
      'delete_content',
      'delete_account'
    ].includes(code)
  )
    return 'danger'
  if (['published', 'enabled', 'actioned', 'unmute', 'active', 'enable_account'].includes(code))
    return 'success'
  if (['pending', 'review'].includes(code)) return 'warning'
  if (['owner', 'moderator'].includes(code)) return 'primary'
  return 'info'
}
const contentStates = ['published', 'hidden', 'pending', 'rejected']
export interface Section {
  title: string
  icon: string
  description: string
  states: string[]
  kinds?: string[]
  group: string
  heading: string
}
export const sections: Record<string, Section> = {
  reports: {
    title: '举报与纠错',
    icon: 'ri:alarm-warning-line',
    group: 'community',
    heading: '问题说明',
    description: '核对举报说明与当前版本，记录处理结果。',
    states: ['pending', 'actioned', 'dismissed', 'unavailable'],
    kinds: ['post', 'comment', 'spot', 'profile']
  },
  posts: {
    title: '圈内动态',
    icon: 'ri:file-text-line',
    group: 'community',
    heading: '动态',
    description: '查看共享渔获和心得，处理违规内容与待审动态。',
    states: contentStates,
    kinds: ['catch', 'experience']
  },
  comments: {
    title: '动态评论',
    icon: 'ri:chat-1-line',
    group: 'community',
    heading: '评论内容',
    description: '结合所在动态核对评论与回复，隐藏或恢复可见内容。',
    states: ['published', 'hidden'],
    kinds: ['comment', 'reply']
  },
  updates: {
    title: '修改稿审核',
    icon: 'ri:edit-box-line',
    group: 'community',
    heading: '修改稿',
    description: '对照当前发布版本与修改内容，审核通过后替换原文。',
    states: [],
    kinds: ['post', 'spot']
  },
  spots: {
    title: '钓位管理',
    icon: 'ri:map-pin-line',
    group: 'waters',
    heading: '钓位名称',
    description: '管理共享钓位及其发布状态，保护钓友的精确位置。',
    states: contentStates
  },
  discussions: {
    title: '钓位讨论',
    icon: 'ri:chat-quote-line',
    group: 'waters',
    heading: '讨论内容',
    description: '核对钓位讨论与回复，隐藏的讨论不参与钓况统计。',
    states: ['published', 'hidden'],
    kinds: ['discussion', 'reply']
  },
  leads: {
    title: '钓位线索',
    icon: 'ri:compass-3-line',
    group: 'waters',
    heading: '线索名称',
    description: '检查来源和核验有效期。撤下的线索须重新核验。',
    states: ['review', 'published', 'withdrawn']
  },
  zones: {
    title: '禁钓提醒',
    icon: 'ri:map-2-line',
    group: 'waters',
    heading: '提醒',
    description: '核对钓友标注的位置、有效期和反馈，管理社区禁钓提醒。',
    states: contentStates
  },
  official: {
    title: '官方禁钓区',
    icon: 'ri:government-line',
    group: 'waters',
    heading: '公告范围',
    description: '核对发布单位、公告和有效期，管理地图上的官方提醒。',
    states: ['published', 'hidden']
  },
  users: {
    title: '钓友管理',
    icon: 'ri:group-line',
    group: 'system',
    heading: '钓友',
    description: '管理钓友资料、账号状态、审核权限与评论设置。',
    states: ['active', 'suspended', 'muted', 'member', 'moderator', 'owner']
  },
  history: {
    title: '操作记录',
    icon: 'ri:history-line',
    group: 'system',
    heading: '操作',
    description: '追溯社区审核、举报结案和管理变更。',
    states: [],
    kinds: [
      'post',
      'comment',
      'spot',
      'report',
      'zone',
      'discussions',
      'leads',
      'official',
      'users',
      'settings',
      'posts',
      'spots',
      'comments',
      'updates',
      'reports',
      'zones',
      'dictionaries'
    ]
  }
}
export const workspaces = [
  {
    id: 'posts',
    title: '钓友圈',
    icon: 'ri:chat-1-line',
    tabs: ['posts', 'comments', 'reports', 'updates']
  },
  {
    id: 'spots',
    title: '钓位管理',
    icon: 'ri:map-pin-line',
    tabs: ['spots', 'discussions', 'leads', 'zones', 'official']
  }
]
export function workspaceFor(id: string) {
  return workspaces.find((group) => group.tabs.includes(id))
}
export function sectionTarget(id: string, filters: Record<string, string> = {}) {
  const main = workspaceFor(id)?.id ?? id
  return { path: sectionPath(main), query: main === id ? filters : { ...filters, tab: id } }
}
export function sectionPath(id: string) {
  return '/' + sections[id].group + '/' + id
}
export function displayTime(value: string) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', { hour12: false })
}
export interface Decision {
  code: string
  title: string
}
export function decisions(
  section: string,
  status: string,
  owner: boolean,
  self: boolean,
  report?: { available: boolean; canHide: boolean }
): Decision[] {
  const pick = (code: string, title = label(code)) => ({ code, title })
  if (self || section === 'history') return []
  if (section === 'reports') {
    if (status !== 'pending' || !report) return []
    if (!report.available) return [pick('unavailable', '按内容不可用结案')]
    return [
      ...(report.canHide ? [pick('hide', '隐藏内容并结案')] : []),
      pick('dismiss', '保留内容并结案')
    ]
  }
  if (section === 'users') {
    if (!owner || status === 'owner') return []
    if (status === 'moderator') return [pick('revoke')]
    if (status === 'muted') return [pick('unmute')]
    return status === 'member' ? ['grant', 'mute1', 'mute7', 'mute30'].map((c) => pick(c)) : []
  }
  if (section === 'settings') return []
  if (section === 'leads')
    return owner ? [pick(status === 'withdrawn' ? 'recheck' : 'withdraw')] : []
  if (section === 'official' && !owner) return []
  if (status === 'pending') return [pick('published', '通过审核'), pick('rejected', '退回内容')]
  if (status === 'published')
    return [pick('hidden', section === 'official' ? '撤下公告' : '隐藏内容')]
  if (['hidden', 'rejected'].includes(status) && section !== 'zones')
    return [pick('published', '恢复发布')]
  return []
}
