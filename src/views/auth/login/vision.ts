import type { LoginVision } from '@/components/core/views/login/login-vision'
export const vision: LoginVision = {
  label: '钓友集社区管理介绍',
  kicker: 'FISHING COMMUNITY',
  eyebrow: '钓友集 · 社区管理',
  title: '守护每一条真实分享，让钓友每次出钓都更安心',
  description: '在同一个工作台审核钓友分享，核对钓位信息，及时回应社区举报与纠错。',
  features: [
    { icon: 'ri:file-text-line', label: '内容审核' },
    { icon: 'ri:map-pin-line', label: '钓位管理' },
    { icon: 'ri:alarm-warning-line', label: '举报处理' }
  ],
  workflow: '钓友集社区管理',
  steps: [
    { icon: 'ri:file-list-3-line', title: '钓鱼圈', description: '审核渔获和心得' },
    { icon: 'ri:chat-1-line', title: '评论管理', description: '查看评论与回复' },
    { icon: 'ri:map-pin-line', title: '钓位管理', description: '核实共享钓位' },
    { icon: 'ri:shield-check-line', title: '举报处理', description: '核对反馈并结案' }
  ],
  footer: '钓友集 · 钓鱼爱好者的交流社区'
}
