import { expect, test, type Page } from '@playwright/test'
import { sections, sectionPath } from '../../src/domain/catalog'
const who = '00000000-0000-4000-8000-000000000001'
const actor = { id: who, handle: 'DY0123456789AB', nickname: '测试管理员' }
const testUser = {
  id: who,
  email: '',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: new Date().toISOString()
}
const email = 'angler@example.test'
const payload = {
  sub: who,
  exp: Math.floor(Date.now() / 1000) + 3600,
  role: 'authenticated',
  aud: 'authenticated'
}
const segment = (data: unknown) => Buffer.from(JSON.stringify(data)).toString('base64url')
const access = [
  segment({ alg: 'HS256', typ: 'JWT' }),
  segment(payload),
  segment('local-test')
].join('.')
const session = {
  user: testUser,
  access_token: access,
  refresh_token: 'local-test',
  expires_in: 3600,
  token_type: 'bearer'
}
const row = {
  id: '00000000-0000-4000-8000-000000000002',
  title: '浮桥西侧水位有变',
  author: '测试钓友',
  handle: 'DY0123456789AF',
  state: 'published',
  kind: 'catch',
  summary: '上游来水，原钓点已被淹没。',
  created_at: '2026-11-12T08:20:00+08:00'
}
const item = {
  ...row,
  type: 'post',
  body: row.summary,
  author: { nickname: row.author, handle: row.handle, id: row.id },
  status: 'published',
  revision: 2,
  media: [],
  details: { 鱼种: '鲫鱼', 钓法: '台钓' }
}
async function intercept(page: Page, role: 'owner' | 'moderator' | 'member' = 'owner') {
  const events: string[] = [],
    failures: string[] = [],
    calls: Record<string, unknown>[] = []
  const state = {
    conflict: false,
    denied: false,
    empty: false,
    offline: false,
    mail: 'none',
    nickname: row.author,
    comments: false,
    methods: ['台钓', '传统钓', '路亚', '海竿', '筏钓', '矶钓', '飞蝇钓', '冰钓'],
    suspended: false,
    deleted: false,
    sms: false
  }
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('Failed to load resource'))
      failures.push(msg.text().slice(0, 240))
  })
  await page.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url())
    if (u.hostname === '127.0.0.1') return route.continue()
    if (u.hostname !== 'jupuypvmgjpnpntfetqv.supabase.co') {
      failures.push(
        'Unexpected host ' + u.hostname + (u.pathname.startsWith('/ri.json') ? u.search : '')
      )
      return route.abort()
    }
    const send = (data: unknown, status = 200) =>
      route.fulfill({ status, json: data, headers: { 'Access-Control-Allow-Origin': '*' } })
    events.push(u.pathname)
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 })
    if (u.pathname.endsWith('/token') || u.pathname.endsWith('/account-login')) return send(session)
    if (u.pathname.endsWith('/otp')) {
      const body = req.postDataJSON()
      state.sms = body.create_user === false && body.phone === '+8613800000000'
      return send({})
    }
    if (u.pathname.endsWith('/verify')) {
      const body = req.postDataJSON()
      if (body.type === 'email_change' && body.email === email && state.mail === 'pending') {
        state.mail = 'verified'
        return send({
          ...session,
          user: { ...testUser, email, email_confirmed_at: new Date().toISOString() }
        })
      }
      return body.type === 'sms' && state.sms ? send(session) : send({ message: 'invalid' }, 400)
    }
    if (u.pathname.endsWith('/user')) {
      if (req.method() === 'PUT' && req.postDataJSON()?.email === email) state.mail = 'pending'
      if (state.mail === 'pending') return send({ ...testUser, new_email: email })
      return send(
        state.mail === 'verified'
          ? { ...testUser, email, email_confirmed_at: new Date().toISOString() }
          : testUser
      )
    }
    if (u.pathname.endsWith('/logout')) return send({})
    if (u.pathname.endsWith('/fishing_dictionaries')) {
      const option = (label: string, i: number) => ({
        label,
        value: label,
        status: '1',
        version: 1,
        sort: (i + 1) * 10
      })
      return send([
        {
          code: 'fishingMethod',
          name: '常用钓法',
          editable: true,
          options: state.methods.map(option)
        },
        {
          code: 'fishingCity',
          name: '省市',
          editable: false,
          options: ['杭州市', '宁波市', '北京市'].map((s, i) => ({
            ...option(s, i),
            value: String(i),
            parentId: i < 2 ? '330000' : '110000',
            parentName: i < 2 ? '浙江省' : '北京市'
          }))
        }
      ])
    }
    const data = req.postDataJSON()
    if (data.action === 'save_option') {
      calls.push(data.payload)
      state.methods.push(data.payload.value)
      return send({ ok: true })
    }
    if (data.action === 'access') return send({ allowed: role !== 'member' })
    if (data.action === 'session')
      return send({
        owner: role === 'owner',
        profile: actor,
        comments: state.comments,
        pages: Object.keys(sections).filter(
          (p) => role === 'owner' || !['users', 'settings'].includes(p)
        )
      })
    if (data.action === 'overview')
      return send({
        comments: state.comments,
        stats: {
          posts: { total: 23, today: 4, waiting: 2 },
          reports: { total: 9, today: 3, waiting: 3 }
        }
      })
    if (state.denied) return send({ message: 'FORBIDDEN', code: 'P0001' }, 403)
    const s = data.payload.section
    if (data.action === 'list') {
      if (s === 'users') {
        const target = {
          ...row,
          title: state.nickname,
          city: '杭州市',
          method: '台钓',
          role: 'member',
          state: state.suspended ? 'suspended' : 'member'
        }
        const records = [
          ...(!state.deleted ? [target] : []),
          {
            ...target,
            id: who,
            title: actor.nickname,
            handle: actor.handle,
            city: '苏州市',
            method: '路亚',
            role: 'owner',
            own: true,
            state: 'owner'
          },
          {
            ...target,
            id: 'mod',
            title: '湖畔老周',
            handle: 'DY111111110001',
            city: '无锡市',
            role: 'moderator',
            state: 'moderator'
          },
          {
            ...target,
            id: 'muted',
            title: '沿江小钓',
            handle: 'DY111111110002',
            city: '南京市',
            muted: true,
            state: 'muted'
          },
          {
            ...target,
            id: 'blocked',
            title: '小鱼游过桥',
            handle: 'DY111111110003',
            city: '',
            method: '',
            state: 'suspended'
          },
          {
            ...target,
            id: 'long',
            title: '爱在清晨出发看日出和垂钓的钓鱼爱好者'.repeat(2).slice(0, 30),
            handle: 'DY111111110004',
            city: '呼和浩特市',
            method: '飞蝇钓与传统钓',
            state: 'member'
          }
        ].filter((record) => !data.payload.keyword || record.handle === data.payload.keyword)
        return send({ current: 1, size: 20, total: records.length, records })
      }
      if (state.offline) return send({ code: 'P0001', message: 'unavailable' }, 400)
      const status: Record<string, string> = {
        users: 'member',
        settings: state.comments ? 'enabled' : 'disabled',
        reports: 'pending',
        updates: 'pending'
      }
      return send({
        current: 1,
        size: 20,
        total: state.empty ? 0 : 1,
        records: state.empty
          ? []
          : [
              {
                ...row,
                state: status[s] || 'published',
                title: s === 'users' ? '测试钓友' : row.title
              }
            ]
      })
    }
    if (data.action === 'item') {
      if (s === 'users')
        return send({
          ...item,
          type: 'profile',
          author: {
            ...item.author,
            nickname: state.nickname,
            city: '杭州市',
            method: '台钓',
            bio: '周末钓鱼'
          },
          title: state.nickname,
          status: state.suspended ? 'suspended' : 'member',
          token: 'fresh',
          can_delete: true
        })
      if (s === 'reports')
        return send({
          report: { ...item, reason: '位置失效', status: 'pending' },
          content: item,
          content_revision: 2,
          can_hide: true,
          changed: true
        })
      const status: Record<string, string> = {
        users: 'member',
        settings: state.comments ? 'enabled' : 'disabled',
        updates: 'pending'
      }
      return send({
        ...item,
        id: data.payload.id,
        status: status[s] || 'published',
        token: 'fresh',
        current: s === 'updates' ? item : undefined
      })
    }
    if (['decide', 'proposal_decide', 'change'].includes(data.action)) {
      calls.push(data.payload)
      if (s === 'settings' && !state.conflict) state.comments = data.payload.decision === 'enable'
      if (s === 'users' && !state.conflict) {
        if (data.payload.decision === 'edit_profile') state.nickname = data.payload.profile.nickname
        if (data.payload.decision === 'disable_account') state.suspended = true
        if (data.payload.decision === 'enable_account') state.suspended = false
        if (data.payload.decision === 'delete_account') state.deleted = true
      }
      return state.conflict
        ? send({ message: 'REVIEW_CONFLICT', code: 'P0001' }, 400)
        : send({ ok: true })
    }
    failures.push('Unexpected request ' + u.pathname)
    return send({}, 400)
  })
  return { events, failures, calls, state }
}
async function login(page: Page, identifier = email, screenshot = false) {
  await page.goto('/')
  if (screenshot) {
    await expect(page.getByPlaceholder('请输入密码')).toBeVisible()
    await page.screenshot({ path: '.artifacts/login.png', animations: 'disabled' })
  }
  await page.getByPlaceholder('请输入手机号、钓友号或已验证邮箱').fill(identifier)
  await page.getByPlaceholder('请输入密码').fill('fixture-only')
  await page.getByRole('button', { name: '登录', exact: true }).click()
}
test('overview and all authorised sections, including moderation and privacy', async ({ page }) => {
  const { failures, calls } = await intercept(page)
  await login(page, email, true)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.screenshot({ path: '.artifacts/overview.png' })
  for (const [key, s] of Object.entries(sections)) {
    await page.goto('/#' + sectionPath(key))
    await expect(page.getByText(s.description, { exact: true })).toBeVisible()
    const button = page.getByRole('button', { name: /^(查看|审核)$/ }).first()
    await expect(button).toBeVisible()
    await expect(page.locator('.art-button-table.is-label-visible')).toHaveCount(0)
    await page.screenshot({ path: '.artifacts/section-' + key + '.png', animations: 'disabled' })
    await button.click()
    const drawer = page.locator('.el-drawer:visible').last()
    await expect(drawer.getByRole('button', { name: '重新读取' })).toBeVisible()
    if (key === 'reports') {
      await expect(drawer.getByText('位置失效')).toBeVisible()
      await page.screenshot({ path: '.artifacts/report.png' })
      await drawer.locator('.el-select').click()
      await page.getByRole('option', { name: '隐藏内容并结案' }).click()
      await drawer.locator('textarea').fill('已核实位置失效')
      await drawer.getByRole('button', { name: '隐藏内容并结案' }).click()
      await expect.poll(() => calls.length).toBe(1)
      expect(calls[0]).toMatchObject({ decision: 'hide', revision: 2, content_revision: 2 })
    } else await page.keyboard.press('Escape')
    await expect(drawer).not.toBeVisible()
  }
  expect(failures).toEqual([])
})
test('ordinary phone account stays in account security and can start binding', async ({ page }) => {
  const { events, failures } = await intercept(page, 'member')
  await login(page, '13800000000')
  await expect(page.getByText(/未开通管理权限/)).toBeVisible()
  await page.getByPlaceholder('请输入自己的邮箱地址').fill(email)
  await page.getByRole('button', { name: '发送验证邮件' }).click()
  await expect(page.getByText(/请查收验证邮件/)).toBeVisible()
  await page.getByRole('button', { name: '已完成验证，刷新状态' }).click()
  await expect(page.getByText(/尚未确认绑定/)).toBeVisible()
  await page.getByPlaceholder('收到验证链接时请直接点击链接').fill('123456')
  await page.getByRole('button', { name: '验证邮箱', exact: true }).click()
  await expect(page.getByText(/邮箱已验证/)).toBeVisible()
  await expect(page.getByText('当前邮箱 · ' + email)).toBeVisible()
  await page.goto('/#/system/users')
  await expect(page).toHaveURL(/#\/auth\/account$/)
  expect(events.some((s) => s.endsWith('/fishing_admin'))).toBe(false)
  expect(failures).toEqual([])
})
test('mobile handle, moderator scope, failed save and revoked session', async ({ page }) => {
  const { state, events, failures } = await intercept(page, 'moderator')
  await login(page, actor.handle)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  expect(events.some((e) => e.endsWith('/account-login'))).toBe(true)
  await expect(page.getByText('钓友管理')).toHaveCount(0)
  await expect(page.getByText('业务字典')).toHaveCount(0)
  await page.goto('/#/community/comments')
  await expect(page.getByText(/全站评论已关闭/)).toBeVisible()
  await expect(page.getByRole('button', { name: '开启全站评论' })).toHaveCount(0)
  await page.goto('/#/community/posts')
  await page.getByRole('button', { name: '查看', exact: true }).first().click()
  const drawer = page.locator('.el-drawer:visible').last()
  await drawer.locator('.el-select').click()
  await page.getByRole('option', { name: '隐藏内容', exact: true }).click()
  await drawer.locator('textarea').fill('冲突校验')
  state.conflict = true
  await drawer.getByRole('button', { name: '隐藏内容' }).click()
  await expect(drawer.getByText(/内容或权限已经变化/)).toBeVisible()
  state.denied = true
  await drawer.getByRole('button', { name: '重新读取' }).click()
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  await expect(drawer).not.toBeVisible()
  expect(failures).toEqual([])
})

test('SMS sign-in uses the existing mobile account without registration', async ({ page }) => {
  const { state, failures } = await intercept(page, 'member')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: '短信验证码登录' }).click()
  await page.getByPlaceholder('请输入注册手机号').fill('13800000000')
  await page.getByRole('button', { name: '获取验证码' }).click()
  await expect.poll(() => state.sms).toBe(true)
  await expect(page.getByRole('button', { name: /秒后重发/ })).toBeDisabled()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390)
  await page.screenshot({ path: '.artifacts/sms.png', animations: 'disabled' })
  await page.getByPlaceholder('请输入短信验证码').fill('123456')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByText('暂未绑定邮箱')).toBeVisible()
  expect(failures).toEqual([])
})

test('owner controls comments from the list and manages cross-platform options', async ({
  page
}) => {
  const { calls, failures } = await intercept(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/comments')
  for (const [name, decision] of [
    ['开启', 'enable'],
    ['关闭', 'disable']
  ]) {
    await page.getByRole('button', { name: name + '全站评论' }).click()
    const drawer = page.locator('.art-drawer:visible').last()
    const confirm = drawer.getByRole('button', { name: name + '评论', exact: true })
    await expect(confirm).toBeDisabled()
    await drawer.locator('textarea').fill('测试审核要求')
    await confirm.click()
    await expect(drawer).not.toBeVisible()
    expect(calls.at(-1)).toMatchObject({
      section: 'settings',
      id: 'comments',
      decision,
      token: 'fresh'
    })
    if (decision === 'enable') {
      await expect(page.getByText(/全站评论已关闭/)).toHaveCount(0)
      await page.screenshot({ path: '.artifacts/comments-on.png', animations: 'disabled' })
    }
  }
  await page.goto('/#/system/dictionaries')
  const add = page.getByRole('button', { name: '新增选项' })
  await expect(add).toBeVisible()
  await page.screenshot({ path: '.artifacts/dictionaries.png', animations: 'disabled' })
  await add.click()
  const dialog = page.locator('.art-dialog:visible').last()
  await dialog.getByPlaceholder('请输入选项名称').fill('新钓法')
  await dialog.getByPlaceholder('请填写字典变更原因').fill('同步选项')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls.at(-1)).toMatchObject({ code: 'fishingMethod', value: '新钓法', version: 0 })
  await expect(page.locator('.el-table__row').filter({ hasText: '新钓法' }).first()).toBeVisible()
  await page.goto('/#/system/users')
  await page
    .locator('.el-table__row')
    .filter({ hasText: row.handle })
    .first()
    .getByRole('button', { name: '编辑', exact: true })
    .click()
  await dialog.locator('.art-cascader').click()
  const region = page.locator('.art-cascader-popper:visible').first()
  await region.getByText('浙江省', { exact: true }).click()
  await expect(region.getByText('宁波市', { exact: true })).toBeVisible()
  await page.screenshot({ path: '.artifacts/city.png', animations: 'disabled' })
  await region.getByText('宁波市', { exact: true }).click()
  await dialog.locator('.el-select').click()
  await page.getByRole('option', { name: '新钓法', exact: true }).click()
  await page.screenshot({ path: '.artifacts/methods.png', animations: 'disabled' })
  await dialog.getByPlaceholder('请填写操作原因，将记入操作记录').fill('修改资料')
  await dialog.getByRole('button', { name: '保存修改' }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls.at(-1)).toMatchObject({ profile: { city: '宁波市', method: '台钓、新钓法' } })
  expect(failures).toEqual([])
})

test('site owner manages accounts with Pro actions, confirmations and self protection', async ({
  page
}) => {
  const { calls, failures, state } = await intercept(page)
  await page.setViewportSize({ width: 1920, height: 878 })
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/system/users')
  const target = page.locator('.el-table__row').filter({ hasText: row.handle }).first()
  const current = page.locator('.el-table__row').filter({ hasText: actor.handle }).first()
  const dialog = page.locator('.art-dialog:visible').last()
  const reason = dialog.getByPlaceholder('请填写操作原因，将记入操作记录')
  await expect(target.getByRole('button', { name: '编辑', exact: true })).toBeVisible()
  await expect(current.locator('.business-table-row-actions button')).toHaveCount(1)
  await expect(current.getByRole('button', { name: '查看', exact: true })).toBeVisible()
  await expect(page.locator('.is-label-visible')).toHaveCount(0)
  await page.getByRole('button', { name: '打开用户菜单' }).click()
  const menu = page.locator('.user-menu-popover:visible')
  await expect(menu.getByText(actor.nickname, { exact: true })).toBeVisible()
  await expect(menu.getByText('站点管理员', { exact: true })).toBeVisible()
  await page.screenshot({ path: '.artifacts/users-menu.png', animations: 'disabled' })
  await page.getByRole('button', { name: '打开用户菜单' }).click()
  await page.screenshot({ path: '.artifacts/users.png', animations: 'disabled' })
  await target.getByRole('button', { name: '编辑', exact: true }).click()
  const nickname = dialog.getByPlaceholder('请输入钓友昵称')
  await expect(nickname).toHaveValue(row.author)
  await nickname.fill('新昵称')
  const save = dialog.getByRole('button', { name: '保存修改' })
  await expect(save).toBeDisabled()
  await reason.fill('校正昵称')
  await page.screenshot({ path: '.artifacts/users-edit.png', animations: 'disabled' })
  await save.click()
  await expect(target).toContainText('新昵称')
  expect(calls.at(-1)).toMatchObject({
    decision: 'edit_profile',
    token: 'fresh',
    profile: { nickname: '新昵称', method: '台钓', city: '杭州市', bio: '周末钓鱼' }
  })
  async function more(name: string) {
    await target.getByRole('button', { name: '更多操作' }).hover()
    const menu = page.getByRole('menuitem', { name, exact: true })
    await expect(menu).toBeVisible()
    if (name === '停用账号')
      await page.screenshot({ path: '.artifacts/users-actions.png', animations: 'disabled' })
    await menu.click()
  }
  for (const [name, decision, status] of [
    ['停用账号', 'disable_account', '已停用'],
    ['恢复账号', 'enable_account', '正常']
  ]) {
    await more(name)
    const button = dialog.getByRole('button', { name, exact: true })
    await expect(button).toBeDisabled()
    await reason.fill('测试处理说明')
    await button.click()
    await expect(dialog).not.toBeVisible()
    await expect(target).toContainText(status)
    expect(calls.at(-1)).toMatchObject({ decision, section: 'users', id: row.id, token: 'fresh' })
  }
  await more('永久删除账号')
  const remove = dialog.getByRole('button', { name: '永久删除账号' })
  await reason.fill('核对删除')
  await dialog.getByPlaceholder(/请完整输入/).fill(actor.handle)
  await expect(remove).toBeDisabled()
  await dialog.getByPlaceholder(/请完整输入/).fill(row.handle)
  await expect(remove).toBeEnabled()
  await page.screenshot({ path: '.artifacts/users-delete.png', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(remove).toBeInViewport()
  await page.screenshot({ path: '.artifacts/users-delete-phone.png', animations: 'disabled' })
  await page.setViewportSize({ width: 1440, height: 900 })
  state.conflict = true
  await remove.click()
  await expect(dialog.getByText(/内容或权限已经变化/)).toBeVisible()
  await expect(remove).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  state.conflict = false
  await more('永久删除账号')
  await reason.fill('重新核对')
  await dialog.getByPlaceholder(/请完整输入/).fill(row.handle)
  await remove.click()
  await expect(target).toHaveCount(0)
  expect(calls.at(-1)).toMatchObject({
    decision: 'delete_account',
    id: row.id,
    confirmation: row.handle
  })
  expect(calls).toHaveLength(5)
  expect(failures).toEqual([])
})

test('owner can search users, must explain a grant and can control comments', async ({ page }) => {
  const { calls, failures } = await intercept(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/system/users')
  const field = page.getByPlaceholder('昵称、钓友号、完整手机或邮箱')
  await expect(page.getByText('测试钓友', { exact: true }).first()).toBeVisible()
  await field.fill(row.handle)
  const search = page.waitForRequest(
    (req) => {
      if (!req.url().endsWith('/fishing_admin') || req.method() !== 'POST') return false
      const body = req.postDataJSON()
      return body.action === 'list' && body.payload.keyword === row.handle
    },
    { timeout: 15000 }
  )
  await page
    .getByRole('button', { name: /查\s*询/ })
    .first()
    .click()
  await search
  for (const [section, decision, option] of [
    ['users', 'grant', '授予审核权限'],
    ['settings', 'enable', '开启评论']
  ]) {
    if (section === 'settings') await page.goto('/#/system/settings')
    await page
      .getByRole('button', { name: section === 'users' ? '权限与发言限制' : '查看', exact: true })
      .first()
      .click()
    const drawer = page.locator('.el-drawer:visible').last()
    await drawer.locator('.el-select').click()
    await page.getByRole('option', { name: option, exact: true }).click()
    const button = drawer.getByRole('button', { name: option, exact: true })
    await expect(button).toBeDisabled()
    await drawer.locator('textarea').fill('测试处理依据')
    await button.click()
    await expect(drawer).not.toBeVisible()
    expect(calls.at(-1)).toMatchObject({
      section,
      decision,
      reason: '测试处理依据',
      token: 'fresh'
    })
  }
  expect(calls).toHaveLength(2)
  expect(failures).toEqual([])
})

test('Pro login geometry, validation, theme and available sign-in methods', async ({ page }) => {
  const { failures } = await intercept(page)
  await page.setViewportSize({ width: 1920, height: 878 })
  await page.goto('/')
  const form = page.locator('.auth-right-wrap .form')
  await expect(form).toBeVisible()
  await expect(page.locator('.capability-map article')).toHaveCount(4)
  await expect(page.locator('.capability-map')).toBeVisible()
  await expect(page.locator('.login-vision')).not.toContainText('运输')
  await expect(form.locator('.auth-channels__button')).toHaveCount(3)
  await expect(form.locator('.el-input__prefix')).toHaveCount(2)
  await expect(form.locator('.el-checkbox')).toBeVisible()
  await page.screenshot({ path: '.artifacts/pro-login.png', animations: 'disabled' })
  const box = await form.boundingBox()
  expect(box?.width).toBeCloseTo(480, 0)
  expect(box?.x).toBeCloseTo(1270, 0)
  await page.getByPlaceholder('请输入手机号、钓友号或已验证邮箱').fill(email)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(form.locator('.el-form-item__error')).toHaveText('请输入密码')
  await page.screenshot({ path: '.artifacts/pro-validation.png', animations: 'disabled' })
  await page.getByRole('button', { name: '切换到深色模式' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(form.locator('[name=username]')).toHaveValue(email)
  await page.getByRole('button', { name: '使用邮箱登录' }).click()
  await expect(page.getByPlaceholder('请输入已验证邮箱')).toBeFocused()
  await page.screenshot({ path: '.artifacts/pro-dark.png', animations: 'disabled' })
  await page.getByRole('button', { name: '使用钓友号登录' }).click()
  await expect(page.getByPlaceholder('请输入钓友号')).toBeFocused()
  await page.setViewportSize({ width: 390, height: 720 })
  await expect(page.locator('.capability-map')).not.toBeVisible()
  await page.getByRole('button', { name: '忘记密码' }).click()
  await expect(page.getByText('使用手机号找回账号')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '使用短信验证码登录' }).click()
  await expect(page.getByPlaceholder('请输入短信验证码')).toBeVisible()
  await page.getByRole('button', { name: '在钓友集注册' }).click()
  await expect(page.getByText('在钓友集 App 注册')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).not.toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(failures).toEqual([])
})

test('workspace metrics, narrow drawer, recovery and account security', async ({ page }) => {
  const { state, failures } = await intercept(page)
  await login(page)
  await page.locator('.business-workspace-header__metric').filter({ hasText: '待处理举报' }).click()
  await expect(page).toHaveURL(/reports.*pending/)
  await page.getByRole('button', { name: '审核', exact: true }).first().click()
  const drawer = page.locator('.art-drawer:visible').last()
  await expect(drawer.locator('.art-descriptions')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(drawer.getByRole('button', { name: '提交决定' })).toBeInViewport()
  await page.screenshot({ path: '.artifacts/report-phone.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(drawer).not.toBeVisible()
  await page.setViewportSize({ width: 1280, height: 800 })
  state.empty = true
  await page.goto('/#/community/comments')
  await expect(page.getByText('暂无匹配的记录').first()).toBeVisible()
  await page.screenshot({ path: '.artifacts/comments-empty.png', animations: 'disabled' })
  state.empty = false
  state.offline = true
  await page.goto('/#/community/posts')
  await expect(page.locator('.art-table-query__error-state')).toBeVisible()
  state.offline = false
  await page.locator('.art-table-query__error-state button').first().click()
  await expect(page.getByText(row.title).first()).toBeVisible()
  await page.goto('/#/system/security')
  await expect(page.getByText('暂未绑定邮箱')).toBeVisible()
  await page.screenshot({ path: '.artifacts/security.png', animations: 'disabled' })
  await page.getByRole('button', { name: '退出登录' }).click()
  await expect(page.getByPlaceholder('请输入手机号、钓友号或已验证邮箱')).toHaveValue(email)
  expect(failures).toEqual([])
})

test('stale login page reloads the workspace without resubmitting credentials', async ({
  page
}) => {
  const { events } = await intercept(page)
  let interrupted = false
  let reloaded = false
  await page.route('**/*', (route) => {
    const request = route.request()
    if (interrupted && request.isNavigationRequest()) reloaded = true
    // Simulate a deployment that removed the old document's entire module graph.
    if (
      !reloaded &&
      request.resourceType() === 'script' &&
      events.some((path) => path.endsWith('/fishing_admin'))
    ) {
      interrupted = true
      return route.abort('failed')
    }
    return route.fallback()
  })
  await login(page, '13800000000')
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible({ timeout: 60000 })
  expect(reloaded).toBe(true)
  expect(events.filter((path) => path.endsWith('/token'))).toHaveLength(1)
  expect(page.url()).not.toContain('__route_reload')
})
