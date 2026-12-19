import { expect, test, type Page } from '@playwright/test'
import { initialMenus } from '../fixtures/navigation'

const fixtureUser = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-12-01T00:00:00Z'
}

async function openWorkstation(page: Page, baseURL: string) {
  const mockErrors: string[] = []
  const segment = (data: unknown) => Buffer.from(JSON.stringify(data)).toString('base64url')
  await page.addInitScript(
    (session) => {
      if (!sessionStorage.getItem('fishing-console-auth'))
        sessionStorage.setItem('fishing-console-auth', JSON.stringify(session))
    },
    {
      user: fixtureUser,
      access_token: [
        segment({ alg: 'HS256', typ: 'JWT' }),
        segment({ sub: fixtureUser.id, exp: Math.floor(Date.now() / 1000) + 3600 }),
        segment('fixture-only')
      ].join('.'),
      refresh_token: 'fixture-only',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer'
    }
  )
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === new URL(baseURL).origin) return route.continue()
    if (url.hostname !== 'jupuypvmgjpnpntfetqv.supabase.co') {
      mockErrors.push(request.method() + ' ' + url.hostname + url.pathname)
      return route.abort()
    }
    if (request.method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } })
    const send = (json: unknown, status = 200) =>
      route.fulfill({ json, status, headers: { 'access-control-allow-origin': '*' } })
    if (url.pathname.endsWith('/auth/v1/user')) return send(fixtureUser)
    if (url.pathname.endsWith('/rpc/fishing_dictionaries')) return send([])
    if (url.pathname.endsWith('/rpc/fishing_moderation')) return send({ allowed: true })
    if (
      url.pathname.endsWith('/rpc/fishing_console_menus') &&
      request.postDataJSON()?.action === 'navigation'
    )
      return send(initialMenus().filter((entry) => entry.scope !== 'moderator'))
    if (url.pathname.endsWith('/rpc/fishing_admin')) {
      const { action } = request.postDataJSON()
      if (action === 'session')
        return send({
          owner: true,
          canManageConfiguration: true,
          profile: { id: fixtureUser.id, nickname: '外观测试' },
          pages: ['posts', 'spots', 'users', 'history']
        })
      if (action === 'overview') return send({ stats: {}, comments: false })
    }
    mockErrors.push(request.method() + ' ' + url.pathname)
    return send({ message: 'Unexpected fixture request' }, 400)
  })
  await page.goto('/#/overview')
  await expect(page).toHaveURL(/#\/overview$/)
  return mockErrors
}

test('Pro appearance settings remain easy to find, work and persist without enterprise writes', async ({
  page,
  baseURL
}) => {
  if (!baseURL) throw new Error('The Fishing browser fixture requires a local baseURL.')
  page.setDefaultTimeout(12000)
  await page.setViewportSize({ width: 1100, height: 640 })
  const mockErrors = await openWorkstation(page, baseURL)
  const open = page.getByRole('button', { name: '打开界面设置' })
  await open.click()
  const collapse = page.getByRole('button', { name: /精细配置/ })
  const settings = page.locator('#manual-settings-content')
  await expect(collapse).toHaveAttribute('aria-expanded', 'false')
  await expect(collapse).toBeInViewport({ ratio: 0.9 })
  await expect(settings).toBeHidden()
  await page.screenshot({ path: '.artifacts/appearance-compact.png', animations: 'disabled' })
  await collapse.click()
  await expect(collapse).toHaveAttribute('aria-expanded', 'true')
  const dark = settings.getByRole('button', { name: '深色主题' })
  const tabs = settings.getByRole('switch', { name: '开启多标签栏' })
  await expect(dark).toBeInViewport({ ratio: 0.9 })
  await page.screenshot({ path: '.artifacts/appearance-expanded.png', animations: 'disabled' })
  for (const section of ['菜单布局', '菜单风格', '系统主题色', '盒子样式', '容器宽度', '基础配置'])
    await expect(settings.getByText(section, { exact: true })).toBeVisible()
  await expect(settings.getByRole('button', { name: '保存到参数配置' })).toHaveCount(0)
  await dark.click()
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
  const tabsBefore = await tabs.getAttribute('aria-checked')
  await tabs.locator('..').click()
  await expect(tabs).toHaveAttribute('aria-checked', tabsBefore === 'true' ? 'false' : 'true')
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
  await open.click()
  await collapse.click()
  await expect(dark).toHaveAttribute('aria-pressed', 'true')
  await expect(tabs).toHaveAttribute('aria-checked', tabsBefore === 'true' ? 'false' : 'true')
  expect(mockErrors).toEqual([])
})
