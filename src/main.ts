import { bootstrapSessionApp } from '@/bootstrap-session'
import { initRouter } from './router'
import { finishLink } from './api/account'
import { useFishingUserStore } from './store/modules/fishing-user'
import logo from '@fishing/assets/images/logo.png'
import favicon from '@fishing/assets/images/favicon.png'
import { dictionaryMap } from './api/dictionaries'
async function start() {
  await finishLink()
  bootstrapSessionApp({
    website: {
      siteName: '钓友集',
      siteShortName: '钓友集',
      seoTitle: '钓友集管理后台',
      siteDescription: '钓友集社区管理',
      loginTitle: '登录钓友集',
      loginSubtitle: '使用钓友集账号登录',
      loginDescription: '钓友集社区管理',
      copyrightText: '钓友集',
      seoKeywords: '钓友集',
      seoDescription: '社区管理后台',
      logoUrl: logo,
      faviconUrl: favicon
    },
    installRouter: initRouter,
    authContext: {
      dictionaries: () => dictionaryMap.value,
      hasAuth: (code) => {
        const { staff } = useFishingUserStore()
        const [key, action] = code.split(':')
        if (code === 'menus:Sort')
          return staff?.canManageConfiguration === true && staff.menuOrdering
        if (key === 'roles')
          return action === 'View'
            ? staff?.owner === true
            : action === 'Assign' && staff?.canManageConfiguration === true
        if (key === 'menus' && ['Add', 'Move', 'Delete'].includes(action))
          return staff?.canManageConfiguration === true && staff.menuLifecycle
        if (key === 'menus')
          return (
            staff?.canManageConfiguration === true &&
            ['Manage', 'Edit', 'Visibility', 'Status'].includes(action)
          )
        if (key === 'dictionaries')
          return (
            staff?.canManageConfiguration === true &&
            (['Manage', 'Create', 'Edit', 'Status'].includes(action) ||
              (staff.dictionaryManagement &&
                ['Delete', 'TypeCreate', 'TypeEdit', 'TypeDelete'].includes(action)))
          )
        return (
          !!staff?.pages.includes(key) &&
          (action === 'View' ||
            (action === 'Manage' &&
              (staff.owner ||
                !['official', 'leads', 'settings', 'users', 'history'].includes(key))))
        )
      },
      hasRole: (role) => {
        const { staff } = useFishingUserStore()
        return role === 'owner' ? staff?.owner === true : role === 'moderator' && !!staff
      },
      account: {
        userCenter: { name: 'FishingUserCenter' },
        user: () => {
          const { staff, avatarUrl, staffRole } = useFishingUserStore()
          return staff
            ? {
                id: staff.id,
                name: staff.name,
                subtitle: [staffRole, staff.email].filter(Boolean).join(' · '),
                avatar: avatarUrl
              }
            : undefined
        },
        logout: () => useFishingUserStore().logout()
      }
    }
  })
}
void start()
