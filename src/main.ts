import App from '@/App.vue'
import { bootstrapRuntime } from '@/bootstrap-runtime'
import { createWebsiteConfigDefaults } from '@/config/website-config-defaults'
import { useWebsiteConfig } from '@/hooks/core/useWebsiteConfig'
import { initRouter, logout } from './router'
import { avatarUrl, finishLink, staff, staffRole } from './api/account'
import logo from './logo.png'
import favicon from './favicon.png'
const { setWebsiteConfig } = useWebsiteConfig()
setWebsiteConfig({
  ...createWebsiteConfigDefaults(),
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
  faviconUrl: favicon,
  registerEnabled: false,
  captchaEnabled: false,
  turnstileSiteKey: '',
  watermarkEnabled: false,
  authChannels: []
})
async function start() {
  await finishLink()
  bootstrapRuntime({
    rootComponent: App,
    installRouter: initRouter,
    manageSupabaseSession: false,
    authContext: {
      hasAuth: (code) => {
        const [key, action] = code.split(':')
        return (
          !!staff.value?.pages.includes(key) &&
          (action === 'View' ||
            (action === 'Manage' &&
              (staff.value.owner ||
                !['official', 'leads', 'settings', 'users', 'history'].includes(key))))
        )
      },
      hasRole: (role) =>
        role === 'owner' ? staff.value?.owner === true : role === 'moderator' && !!staff.value,
      account: {
        user: () =>
          staff.value
            ? {
                id: staff.value.id,
                name: staff.value.name,
                // Pro uses this field as the external menu's secondary line only.
                email: [staffRole(), staff.value.email].filter(Boolean).join(' · '),
                avatar: avatarUrl.value
              }
            : undefined,
        logout
      }
    }
  })
}
void start()
