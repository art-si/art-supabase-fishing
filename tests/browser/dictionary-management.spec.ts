import { expect, test, type Page } from '@playwright/test'
import { initialMenus } from '../fixtures/navigation'

const user = {
  id: '00000000-0000-4000-8000-000000000011',
  role: 'authenticated',
  aud: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-12-01T00:00:00Z'
}
type Option = { value: string; label: string; sort: number; status: string; version: number }
type Catalog = {
  code: string
  name: string
  directory: string
  custom?: boolean
  editable: boolean
  sort: number
  version: number
  options: Option[]
}

async function fixture(page: Page, baseURL: string) {
  const requests: string[] = []
  const unexpected: string[] = []
  const custom: Catalog[] = []
  const group: Catalog = {
    code: 'fishingMethod',
    name: '常用钓法',
    directory: '垂钓资料',
    editable: true,
    sort: 10,
    version: 1,
    options: [{ value: '台钓', label: '台钓', sort: 10, status: '1', version: 1 }]
  }
  const segment = (data: unknown) => Buffer.from(JSON.stringify(data)).toString('base64url')
  const expires = Math.floor(Date.now() / 1000) + 3600
  await page.addInitScript(
    (session) => sessionStorage.setItem('fishing-console-auth', JSON.stringify(session)),
    {
      user,
      expires_at: expires,
      refresh_token: 'fixture-only',
      token_type: 'bearer',
      access_token: [
        segment({ alg: 'HS256', typ: 'JWT' }),
        segment({ sub: user.id, exp: expires }),
        segment('fixture-only')
      ].join('.')
    }
  )
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === new URL(baseURL).origin) return route.continue()
    if (url.hostname !== 'jupuypvmgjpnpntfetqv.supabase.co') {
      unexpected.push(url.hostname + url.pathname)
      return route.abort()
    }
    const headers = { 'access-control-allow-origin': '*' }
    const send = (json: unknown, status = 200) => route.fulfill({ json, status, headers })
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (url.pathname.endsWith('/auth/v1/user')) return send(user)
    if (url.pathname.endsWith('/fishing_moderation')) return send({ allowed: true })
    if (url.pathname.endsWith('/fishing_console_menus'))
      return send(initialMenus().filter((row) => row.scope !== 'moderator'))
    if (url.pathname.endsWith('/fishing_dictionaries'))
      return send([group, { ...group, code: 'fishSpecies', name: '鱼种', options: [] }])
    const { action, payload } = request.postDataJSON() ?? {}
    if (url.pathname.endsWith('/fishing_admin')) {
      if (action === 'session')
        return send({
          owner: true,
          canManageConfiguration: true,
          dictionaryManagement: true,
          profile: { id: user.id, nickname: '字典测试' },
          pages: ['posts', 'spots', 'history', 'users', 'dictionaries']
        })
      if (action === 'custom_dictionary_list') return send(custom)
      if (action === 'custom_dictionary_save_type') {
        requests.push(action)
        const existing = custom.find((item) => item.code === payload.code)
        if (existing) {
          expect(payload.version).toBe(existing.version)
          existing.name = payload.label
          existing.version++
          return send({ ok: true })
        }
        custom.push({
          code: payload.code,
          name: payload.label,
          directory: '自定义字典',
          custom: true,
          editable: true,
          sort: payload.sort,
          version: 1,
          options: []
        })
        return send({ ok: true })
      }
      if (action === 'custom_dictionary_save_option') {
        requests.push(action)
        const type = custom.find((item) => item.code === payload.code)
        if (!type) return send({ message: 'NOT_FOUND' }, 400)
        type.options.push({
          value: payload.value,
          label: payload.label,
          sort: payload.sort,
          status: payload.status,
          version: 1
        })
        return send({ ok: true })
      }
    }
    unexpected.push(request.method() + ' ' + url.pathname + ' ' + action)
    return send({ message: 'Unexpected fixture request' }, 400)
  })
  return { requests, unexpected }
}

test.describe('Touch controls on shared management pages', () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } })

  test('a touch user can open the correct type without hovering or writing', async ({
    page,
    baseURL
  }) => {
    if (!baseURL) throw new Error('Missing local test base URL')
    const { requests, unexpected } = await fixture(page, baseURL)
    await page.goto('/#/system/dictionaries')
    const add = page.getByRole('button', { name: '为鱼种新增选项' })
    await expect(add).toBeVisible()
    await add.tap()
    const dialog = page.getByRole('dialog').filter({ hasText: '新增选项 · 鱼种' })
    await expect(dialog.locator('.dict-entry-type__code')).toContainText('fishSpecies')
    await dialog.getByRole('button', { name: '取消' }).tap()
    await expect(dialog).not.toBeVisible()
    expect(requests).toEqual([])
    expect(unexpected).toEqual([])
  })
})

test('Fishing dictionary has details and creates only isolated custom type and option', async ({
  page,
  baseURL
}) => {
  if (!baseURL) throw new Error('Missing local test base URL')
  const { requests, unexpected } = await fixture(page, baseURL)
  await page.goto('/#/system/dictionaries')
  const shared = page.getByRole('row').filter({ hasText: '台钓' }).first()
  await expect(shared).toBeVisible()
  await shared.getByRole('button', { name: '查看选项' }).click()
  const detail = page.getByRole('dialog').filter({ hasText: '字典选项' })
  await expect(detail.getByText('钓友集业务字典')).toBeVisible()
  await page.screenshot({
    path: '.artifacts/fishing-dictionary-detail.png',
    animations: 'disabled'
  })
  await page.keyboard.press('Escape')
  await expect(detail).toHaveCount(0)
  const onboarding = page.getByRole('button', { name: '知道了', exact: true })
  if (await onboarding.isVisible()) await onboarding.click()
  const species = page.locator('.dict-type-tree__node').filter({ hasText: '鱼种' })
  await species.hover()
  const add = species.getByRole('button', { name: '为鱼种新增选项' })
  await expect(add).toBeVisible()
  await expect(species.getByRole('button', { name: '编辑鱼种' })).toBeDisabled()
  await expect(species.getByRole('button', { name: '删除鱼种' })).toHaveAttribute(
    'title',
    /移动端共用/
  )
  await page.screenshot({ path: '.artifacts/fishing-dictionary-hover.png', animations: 'disabled' })
  await add.click()
  const option = page.getByRole('dialog').filter({ hasText: '新增选项 · 鱼种' })
  await expect(option.locator('.dict-entry-type__code')).toContainText('fishSpecies')
  await page.keyboard.press('Escape')
  await expect(option).not.toBeVisible()
  expect(requests).toEqual([])
  await page
    .locator('.dict-type-tree__titlebar')
    .getByRole('button', { name: '新增字典类型' })
    .click()
  let dialog = page.getByRole('dialog').filter({ hasText: '新增自定义字典类型' })
  await dialog.getByPlaceholder('custom_ 后接小写字母、数字或下划线').fill('custom_test')
  await dialog.getByPlaceholder('请输入显示名称').fill('浏览器测试类型')
  await dialog.getByPlaceholder('请填写字典变更原因').fill('仅隔离环境新增')
  await page.screenshot({ path: '.artifacts/fishing-dictionary-type.png', animations: 'disabled' })
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('heading', { name: '浏览器测试类型' })).toBeVisible()
  const custom = page.locator('.dict-type-tree__node').filter({ hasText: 'custom_test' })
  await custom.locator('.dict-type-tree__label').focus()
  await expect(custom.getByRole('button', { name: '删除浏览器测试类型' })).toBeEnabled()
  const edit = custom.getByRole('button', { name: '编辑浏览器测试类型' })
  await expect(edit).toBeVisible()
  await custom.hover()
  await page.screenshot({
    path: '.artifacts/fishing-dictionary-custom-hover.png',
    animations: 'disabled'
  })
  await edit.click()
  dialog = page.getByRole('dialog').filter({ hasText: '编辑自定义字典类型' })
  await dialog.getByPlaceholder('请输入显示名称').fill('已编辑类型')
  await dialog.getByPlaceholder('请填写字典变更原因').fill('验证悬停编辑当前字典')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('heading', { name: '已编辑类型' })).toBeVisible()
  await page.getByRole('button', { name: '新增选项', exact: true }).click()
  dialog = page.getByRole('dialog').filter({ hasText: '新增选项' })
  await dialog.getByPlaceholder('请输入选项名称').fill('fixture_option')
  await dialog.getByPlaceholder('请输入显示名称').fill('可维护选项')
  await dialog.getByPlaceholder('请填写字典变更原因').fill('仅隔离环境新增')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('row').filter({ hasText: '可维护选项' })).toBeVisible()
  await custom.hover()
  await expect(custom.getByRole('button', { name: '删除已编辑类型' })).toBeDisabled()
  expect(requests).toEqual([
    'custom_dictionary_save_type',
    'custom_dictionary_save_type',
    'custom_dictionary_save_option'
  ])
  expect(unexpected).toEqual([])
  await page.screenshot({
    path: '.artifacts/fishing-dictionary-custom.png',
    animations: 'disabled'
  })
  const guide = page.getByText('\u77e5\u9053\u4e86', { exact: true })
  if (await guide.isVisible()) await guide.click({ timeout: 5000 })
  await page
    .getByRole('row')
    .filter({ hasText: '可维护选项' })
    .getByRole('button', { name: '编辑' })
    .click({ timeout: 10000 })
  await expect(page.getByRole('dialog').filter({ hasText: '编辑选项' })).toBeVisible()
  await page.setViewportSize({ width: 960, height: 820 })
  await page.screenshot({
    path: '.artifacts/fishing-dictionary-edit-compact.png',
    animations: 'disabled'
  })
})
