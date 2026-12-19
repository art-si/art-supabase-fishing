import { expect, test } from '@playwright/test'
import { initialMenus } from '../fixtures/navigation'

const user = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-12-01T00:00:00Z'
}

test('Fishing roles render, lock the admin, and assign only reviewer menus through Fishing RPC', async ({
  page,
  baseURL
}) => {
  if (!baseURL) throw new Error('Set the local Fishing fixture baseURL.')
  const menus = initialMenus()
  const catalog = menus
    .filter((menu) =>
      ['overview', 'posts', 'spots', 'system', 'history', 'security'].includes(menu.id)
    )
    .map(({ id, title, path, parentId, version, enabled }) => ({
      id,
      title,
      path,
      parentId,
      version,
      enabled,
      mandatory: id === 'overview' || id === 'security'
    }))
  const ownerMenus = menus
    .filter((menu) => menu.scope !== 'moderator')
    .map((menu) => ({ ...menu, viewOptions: undefined }))
  let version = 1
  let assigned = ['history', 'posts', 'spots']
  let writer = true
  const reviewerId = '00000000-0000-4000-8000-000000000002'
  const customId = '00000000-0000-4000-8000-000000000003'
  const disposableId = '00000000-0000-4000-8000-000000000004'
  type CustomFixture = {
    id: string
    name: string
    menuIds: string[]
    version: number
    members: string[]
  }
  const customRoles: CustomFixture[] = [
    { id: disposableId, name: '待清理审核角色', menuIds: [], version: 1, members: [] }
  ]
  const customCalls: string[] = []
  let memberPayload: unknown
  const calls: unknown[] = []
  const errors: string[] = []
  const segment = (data: unknown) => Buffer.from(JSON.stringify(data)).toString('base64url')
  const expiration = Math.floor(Date.now() / 1000) + 3600
  await page.addInitScript(
    (session) => {
      if (!sessionStorage.getItem('fishing-console-auth'))
        sessionStorage.setItem('fishing-console-auth', JSON.stringify(session))
    },
    {
      user,
      access_token: [
        segment({ alg: 'HS256', typ: 'JWT' }),
        segment({ sub: user.id, exp: expiration }),
        segment('fixture-only')
      ].join('.'),
      refresh_token: 'fixture-only',
      expires_at: expiration,
      token_type: 'bearer'
    }
  )

  await page.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === new URL(baseURL).origin) return route.continue()
    if (url.hostname !== 'jupuypvmgjpnpntfetqv.supabase.co') {
      errors.push(url.origin)
      return route.abort()
    }
    const headers = { 'Access-Control-Allow-Origin': '*' }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const send = (json: unknown, status = 200) => route.fulfill({ status, json, headers })
    if (url.pathname.endsWith('/object/sign/fishing-media')) {
      expect(req.postDataJSON().paths).toEqual(['portraits/reviewer.png'])
      return send([
        {
          path: 'portraits/reviewer.png',
          signedURL: '/object/sign/fishing-media/portraits/reviewer.png',
          error: null
        }
      ])
    }
    if (url.pathname.endsWith('/portraits/reviewer.png'))
      return route.fulfill({
        headers,
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16" fill="#00796b"/></svg>'
      })
    if (url.pathname.endsWith('/auth/v1/user')) return send(user)
    if (url.pathname.endsWith('/rpc/fishing_dictionaries')) return send([])
    if (url.pathname.endsWith('/rpc/fishing_moderation')) return send({ allowed: true })
    const request = req.method() === 'POST' ? req.postDataJSON() : {}
    if (url.pathname.endsWith('/rpc/fishing_console_menus') && request.action === 'navigation') {
      if (request.payload.supportsRoleManagement !== true)
        errors.push('Missing role route compatibility flag')
      if (request.payload.supportsRouteEditing !== true)
        errors.push('Missing dynamic route compatibility flag')
      return send(ownerMenus)
    }
    if (url.pathname.endsWith('/rpc/fishing_admin') && request.action === 'session')
      return send({
        owner: true,
        canManageConfiguration: writer,
        profile: { id: user.id, nickname: '角色测试' },
        pages: ['posts', 'spots', 'history', 'users']
      })
    if (url.pathname.endsWith('/rpc/fishing_console_roles')) {
      if (request.action === 'list')
        return send({
          canAssign: writer,
          supportsCustomReviewerRoles: true,
          menuCatalog: catalog,
          reviewerMenuIds: assigned,
          reviewerVersion: version
        })
      if (request.action === 'custom_list')
        return send({
          roles: customRoles,
          eligibleModeratorIds: [reviewerId],
          moderatorProfiles:
            request.payload?.memberRoleId === customId
              ? {
                  [reviewerId]: {
                    nickname: '测试审核员',
                    handle: 'DY0123456789AF',
                    avatar: { path: 'portraits/reviewer.png' }
                  }
                }
              : undefined
        })
      if (typeof request.action === 'string' && request.action.startsWith('custom_') && writer) {
        const payload = request.payload
        customCalls.push(request.action)
        if (request.action === 'custom_create') {
          customRoles.push({
            id: customId,
            name: payload.name,
            menuIds: payload.menuIds,
            version: 1,
            members: []
          })
          return send({ ok: true, id: customId })
        }
        const existing = customRoles.find((role) => role.id === payload.id)
        if (!existing || existing.version !== payload.version)
          return send({ message: 'ROLE_CONFLICT' }, 409)
        if (request.action === 'custom_update')
          Object.assign(existing, {
            name: payload.name,
            menuIds: payload.menuIds,
            version: existing.version + 1
          })
        else if (request.action === 'custom_members') {
          memberPayload = payload
          Object.assign(existing, { members: payload.members, version: existing.version + 1 })
        } else if (request.action === 'custom_delete' && !existing.members.length)
          customRoles.splice(customRoles.indexOf(existing), 1)
        else return send({ message: 'ROLE_IN_USE' }, 409)
        return send({ ok: true, id: existing.id })
      }
      if (request.action === 'assign' && writer) {
        calls.push(request.payload)
        assigned = [...request.payload.menuIds]
        version++
        return send({ ok: true })
      }
    }
    errors.push(req.method() + ' ' + url.pathname)
    return send({ message: 'Unexpected fixture request' }, 400)
  })
  await page.goto('/#/system/roles')
  await expect(page.getByRole('heading', { name: '角色管理', exact: true })).toBeVisible()
  const admin = page.getByRole('row').filter({ hasText: 'PLATFORM_ADMIN' })
  await expect(admin.getByText('固定授权')).toBeVisible()
  const onboarding = page.getByRole('button', { name: '知道了', exact: true })
  if (await onboarding.isVisible()) await onboarding.click()
  const disposable = page.getByRole('row').filter({ hasText: '待清理审核角色' })
  await expect(disposable.getByRole('button', { name: '更多操作' })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: '.artifacts/fishing-roles-page.png', animations: 'disabled' })
  await expect(admin.getByRole('button', { name: '分配菜单' })).toHaveCount(0)
  await page.getByRole('button', { name: '新增角色' }).click()
  let editor = page.getByRole('dialog', { name: '新增角色' })
  await editor.getByRole('textbox', { name: /角色名称/ }).fill('钓友圈专项审核')
  await editor.locator('textarea').fill('验证新增和后端读回')
  await editor.getByRole('button', { name: '确定', exact: true }).click()
  let custom = page.getByRole('row').filter({ hasText: '钓友圈专项审核' })
  await expect(custom).toBeVisible()
  await custom.getByRole('button', { name: '更多操作' }).hover()
  await page.getByRole('menuitem', { name: '编辑角色' }).click()
  editor = page.getByRole('dialog', { name: '编辑角色', exact: true })
  await expect(editor.getByText('编辑模式')).toBeVisible()
  await editor.getByRole('textbox', { name: /角色名称/ }).fill('专项审核一组')
  await editor.locator('textarea').fill('验证编辑角色')
  await editor.getByRole('button', { name: '确定', exact: true }).click()
  custom = page.getByRole('row').filter({ hasText: '专项审核一组' })
  await custom.getByRole('button', { name: '更多操作' }).hover()
  await page.getByRole('menuitem', { name: '分配用户' }).click()
  editor = page.getByRole('dialog', { name: /分配用户/ })
  await expect(editor.getByText('已选 0 人')).toBeVisible()
  const picker = editor.getByRole('combobox')
  await expect(picker).toBeEnabled()
  await editor.locator('.el-select__wrapper').click()
  await expect(picker).toHaveAttribute('aria-expanded', 'true')
  await picker.fill(reviewerId)
  const reviewer = page.getByRole('option', { name: /测试审核员/ })
  await expect(reviewer).toBeVisible()
  await picker.fill('DY0123456789AF')
  await expect(reviewer.locator('img')).toHaveAttribute('src', /portraits\/reviewer\.png/)
  await reviewer.click()
  await picker.press('Escape')
  await expect(editor.getByText('已选 1 人')).toBeVisible()
  await expect(editor.getByRole('button', { name: '保存分配' })).toBeDisabled()
  await editor.locator('textarea').fill('验证仅可分配已存在审核员')
  await page.screenshot({ path: '.artifacts/fishing-role-members.png', animations: 'disabled' })
  await editor.getByRole('button', { name: '保存分配', exact: true }).click()
  await expect(editor).toHaveCount(0)
  expect(memberPayload).toMatchObject({
    id: customId,
    version: 2,
    members: [reviewerId],
    reason: '验证仅可分配已存在审核员'
  })
  await custom.getByRole('button', { name: '更多操作' }).hover()
  await expect(page.getByRole('menuitem', { name: '删除角色' })).toBeDisabled()
  await page.getByRole('heading', { name: '角色管理', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '删除角色' })).not.toBeVisible()
  await disposable.getByRole('button', { name: '更多操作' }).hover()
  await page.getByRole('menuitem', { name: '删除角色' }).click()
  editor = page.locator('.el-message-box:visible').filter({ hasText: '删除角色' })
  await editor.locator('textarea').fill('验证只删除无成员的角色')
  await editor.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(disposable).toHaveCount(0)
  expect(customCalls).toEqual(['custom_create', 'custom_update', 'custom_members', 'custom_delete'])

  await page.getByRole('button', { name: '分配菜单' }).click()
  const dialog = page.getByRole('dialog', { name: '分配菜单' })
  await expect(dialog.getByRole('checkbox', { name: '工作台权限' })).toBeDisabled()
  const search = dialog.getByRole('textbox', { name: '搜索菜单' })
  await search.fill('nothing-found')
  await expect(dialog.getByText('未找到匹配的菜单或按钮')).toBeVisible()
  await search.clear()
  await dialog.getByRole('button', { name: '取消全选' }).click()
  await expect(dialog.getByText('已选 0 / 3 项')).toBeVisible()
  await dialog.locator('textarea').fill('验证仅改变审核员菜单')
  await dialog.getByRole('button', { name: '保存权限' }).click()
  await expect(dialog).toHaveCount(0)
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({
    role: 'reviewer',
    menuIds: [],
    version: 1,
    menuCatalog: catalog
  })
  await page.reload()
  await page.getByRole('button', { name: '分配菜单' }).click()
  await expect(dialog.getByText('已选 0 / 3 项')).toBeVisible()
  await page.screenshot({
    path: '.artifacts/fishing-roles-permissions.png',
    animations: 'disabled'
  })
  await page.setViewportSize({ width: 960, height: 760 })
  await expect(dialog.getByRole('button', { name: '保存权限' })).toBeInViewport()
  await page.screenshot({
    path: '.artifacts/fishing-roles-permissions-compact.png',
    animations: 'disabled'
  })
  writer = false
  await page.reload()
  await expect(page.getByRole('heading', { name: '角色管理', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '分配菜单' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '新增角色' })).toHaveCount(0)
  expect(errors).toEqual([])
})
