import { expect, test, type Page } from '@playwright/test'
import { sections, sectionPath } from '../../src/domain/catalog'
const who = '00000000-0000-4000-8000-000000000001'
const actor = {
  id: who,
  handle: 'DY0123456789AB',
  nickname: '测试管理员',
  avatar: { path: 'portraits/owner.png' }
}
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
    pictureMissing: false,
    brokenPortrait: false,
    sms: false
  }
  const all = { enabled: true, read: true, write: true, reply: true }
  let site = { posts: { ...all }, spots: { ...all } }
  let individual = { posts: { ...all }, spots: { ...all } }
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('console', (msg) => {
    // The fallback case deliberately returns 404 for this one fixture.
    if (
      state.brokenPortrait &&
      msg.text().startsWith('[ResourceError]') &&
      msg.text().includes('/fishing-media/portraits/missing.png')
    )
      return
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
    if (u.pathname.endsWith('/object/sign/fishing-media')) {
      const paths: string[] = req.postDataJSON().paths
      return send(
        paths.map((path) => ({
          path,
          signedURL: '/object/sign/fishing-media/' + path,
          error: null
        }))
      )
    }
    if (u.pathname.includes('/portraits/')) {
      if (u.pathname.endsWith('missing.png')) {
        state.pictureMissing = true
        return send({}, 404)
      }
      const fill = u.pathname.endsWith('owner.png') ? '#5348d9' : '#13766b'
      return route.fulfill({
        contentType: 'image/svg+xml',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="${fill}"/><circle cx="26" cy="12" r="6" fill="#fedba3"/><path d="M0 35L15 13L34 35Z" fill="#aedce5"/><path d="M0 30Q12 25 20 29T40 29V40H0Z" fill="#4187b2"/></svg>`
      })
    }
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
          directory: '垂钓资料',
          name: '常用钓法',
          editable: true,
          options: state.methods.map(option)
        },
        {
          code: 'feedFilter',
          directory: '钓鱼圈',
          name: '鱼情筛选',
          editable: false,
          options: [{ ...option('同城', 0), value: 'city' }]
        },
        {
          code: 'status',
          directory: '系统选项',
          name: '字典状态',
          editable: false,
          options: [
            { ...option('启用', 0), value: '1' },
            { ...option('停用', 1), value: '0' }
          ]
        },
        {
          code: 'i18nScope',
          directory: '系统选项',
          name: '国际化范围',
          editable: false,
          options: [{ ...option('简体中文', 0), value: '1' }]
        }
      ])
    }
    const data = req.postDataJSON()
    if (data.action === 'comment_settings' || data.action === 'save_comments') {
      const p = data.payload
      if (role !== 'owner') return send({ message: 'FORBIDDEN' }, 403)
      if (data.action === 'save_comments') {
        calls.push({ action: data.action, ...p })
        if (state.conflict) return send({ message: 'REVIEW_CONFLICT', code: 'P0001' }, 400)
        if (p.id === 'site') {
          site = p.rules
          state.comments = p.master
        } else individual = p.rules
      }
      return send({
        id: p.id,
        master: state.comments,
        rules: p.id === 'site' ? site : individual,
        site,
        version: calls.length
      })
    }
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
        postComments: state.comments && site.posts.enabled,
        spotComments: state.comments && site.spots.enabled,
        pages: [...Object.keys(sections), 'settings'].filter(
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
    if (data.action === 'content_form')
      return send({
        id: row.id,
        section: s,
        kind: row.kind,
        status: s === 'reports' ? 'pending' : 'published',
        token: 'fresh-content',
        fields: s === 'reports' ? { report_reason: '测试举报问题' } : { body: '测试评论内容' }
      })
    if (data.action === 'edit_content' || data.action === 'delete_content') {
      calls.push({ action: data.action, ...data.payload })
      return state.conflict
        ? send({ message: 'REVIEW_CONFLICT', code: 'P0001' }, 400)
        : send({ ok: true })
    }
    if (data.action === 'list') {
      if (s === 'users') {
        const target = {
          ...row,
          title: state.nickname,
          comment_limited: !individual.posts.write || !individual.spots.read,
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
            avatar_path: 'portraits/mod.png',
            title: '湖畔老周',
            handle: 'DY111111110001',
            city: '无锡市',
            role: 'moderator',
            state: 'moderator'
          },
          {
            ...target,
            id: 'muted',
            avatar_path: state.brokenPortrait ? 'portraits/missing.png' : null,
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
function switchControl(page: Page, name: string) {
  return page.locator('.el-switch').filter({ has: page.getByRole('switch', { name, exact: true }) })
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
  await page.getByPlaceholder('请输入邮件中的验证码').fill('123456')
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
  await expect(page.getByText(sections.posts.description, { exact: true })).toBeVisible()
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

test('owner configures channels in settings and manages cross-platform options', async ({
  page
}) => {
  const { calls, failures } = await intercept(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/comments')
  await expect(page.getByRole('button', { name: '开启全站评论' })).toHaveCount(0)
  await page.goto('/#/waters/discussions')
  await expect(page.getByText(/全站评论已关闭/)).toBeVisible()
  await expect(page.getByRole('button', { name: '开启全站评论' })).toHaveCount(0)
  await page.goto('/#/system/users')
  const siteButton = page.getByRole('button', { name: '评论设置', exact: true })
  const panel = page.locator('.art-dialog:visible').last()
  await expect(siteButton).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /评论设置|账号与安全|账号安全/ })).toHaveCount(0)
  const toggle = (name: string) => switchControl(page, name)
  const save = page.getByRole('button', { name: '保存评论设置' })
  for (const master of [true, false]) {
    await siteButton.click()
    await expect(toggle('社区评论总开关')).toBeVisible()
    await expect(panel.getByPlaceholder('请填写变更原因，将记入操作记录')).toHaveValue('')
    if (master)
      await page.screenshot({ path: '.artifacts/section-settings.png', animations: 'disabled' })
    await toggle('社区评论总开关').click()
    if (master) {
      await toggle('钓鱼圈评论 · 回复评论').click()
      await toggle('钓位评论开关').click()
      await expect(page.getByRole('switch', { name: '钓位评论 · 发表评论' })).toBeDisabled()
    }
    await expect(save).toBeDisabled()
    await page.getByPlaceholder('请填写变更原因，将记入操作记录').fill('测试审核要求')
    if (master)
      await page.screenshot({ path: '.artifacts/comments-on.png', animations: 'disabled' })
    await save.click()
    await expect(panel).not.toBeVisible()
    await expect(page).toHaveURL(/#\/system\/users$/)
    expect(calls.at(-1)).toMatchObject({
      id: 'site',
      master,
      rules: { posts: { reply: false }, spots: { enabled: false } }
    })
  }
  await page.goto('/#/system/dictionaries')
  const add = page.getByRole('button', { name: '新增选项' })
  await expect(add).toBeVisible()
  const tree = page.locator('.dict-type-tree__virtual-tree')
  await expect(tree).toBeVisible()
  await expect(page.locator('.el-table__row').filter({ hasText: '台钓' }).first()).toBeVisible()
  await page.getByRole('button', { name: '全部展开字典目录' }).click()
  await expect(tree.getByText('常用钓法', { exact: true })).toBeVisible()
  await page.screenshot({ path: '.artifacts/dictionaries.png', animations: 'disabled' })
  const findType = page.getByPlaceholder('搜索目录名称或字典编码')
  await findType.fill('feedFilter')
  await tree.getByText('鱼情筛选', { exact: true }).click()
  await expect(page.locator('.el-table__row').filter({ hasText: '同城' }).first()).toBeVisible()
  await expect(add).toHaveCount(0)
  await findType.fill('')
  await expect(tree.getByText('常用钓法', { exact: true })).toBeVisible()
  await tree.getByText('常用钓法', { exact: true }).click()
  await expect(add).toBeVisible()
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
  state.brokenPortrait = true
  await page.setViewportSize({ width: 1920, height: 878 })
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/system/users')
  const target = page.locator('.el-table__row').filter({ hasText: row.handle }).first()
  const current = page.locator('.el-table__row').filter({ hasText: actor.handle }).first()
  const dialog = page.locator('.art-dialog:visible').last()
  const reason = dialog.getByPlaceholder('请填写操作原因，将记入操作记录')
  await expect(target.getByRole('button', { name: '编辑', exact: true })).toBeVisible()
  await expect(current.locator('.business-table-row-actions button')).toHaveCount(2)
  await expect(current.locator('.el-avatar img')).toBeVisible()
  await expect(page.getByAltText('湖畔老周的头像')).toBeVisible()
  await expect.poll(() => state.pictureMissing).toBe(true)
  await expect(target.locator('.el-avatar')).toHaveText('测')
  await expect(
    page.locator('.el-table__row').filter({ hasText: '沿江小钓' }).locator('.el-avatar').first()
  ).toHaveText('沿')
  await current.getByRole('button', { name: '我的账号与安全' }).click()
  await expect(dialog.getByText('暂未绑定邮箱')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await page.getByRole('button', { name: '账号与安全', exact: true }).click()
  await expect(dialog.getByPlaceholder('请输入自己的邮箱地址')).toBeVisible()
  await page.screenshot({ path: '.artifacts/account-dialog.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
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

test('site owner can edit and delete comments and reports with fresh tokens and a reason', async ({
  page
}) => {
  const { calls, failures } = await intercept(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  for (const section of ['comments', 'reports']) {
    await page.goto('/#/community/' + section)
    const record = page.locator('.el-table__row').first()
    await record.getByRole('button', { name: '编辑', exact: true }).click()
    const dialog = page.locator('.art-dialog:visible').last()
    const reason = dialog.getByPlaceholder('请填写操作原因，将记入操作记录')
    await dialog.locator('textarea:visible').first().fill('核实后的说明')
    const save = dialog.getByRole('button', { name: '保存修改' })
    await expect(save).toBeDisabled()
    await reason.fill('更正错字')
    await page.screenshot({ path: '.artifacts/edit-' + section + '.png', animations: 'disabled' })
    await save.click()
    await expect(dialog).not.toBeVisible()
    expect(calls.at(-1)).toMatchObject({
      section,
      action: 'edit_content',
      fields: { [section === 'reports' ? 'report_reason' : 'body']: '核实后的说明' },
      token: 'fresh-content'
    })
    await record.getByRole('button', { name: '删除', exact: true }).click()
    await reason.fill('重复提交')
    const remove = dialog.getByRole('button', { name: '确认删除' })
    await expect(remove).toBeDisabled()
    await dialog.getByPlaceholder('请输入“删除”确认操作').fill('删除')
    await page.screenshot({ path: '.artifacts/delete-' + section + '.png', animations: 'disabled' })
    await remove.click()
    await expect(dialog).not.toBeVisible()
    expect(calls.at(-1)).toMatchObject({
      section,
      action: 'delete_content',
      confirmation: '删除',
      reason: '重复提交'
    })
  }
  expect(failures).toEqual([])
})

test('owner can search users, explain grants and limit one account independently', async ({
  page
}) => {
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
  {
    const section = 'users',
      decision = 'grant',
      option = '授予审核权限'
    await page.getByRole('button', { name: '权限与发言限制', exact: true }).first().click()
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
  const target = page.locator('.el-table__row').filter({ hasText: row.handle }).first()
  async function openPersonal() {
    await target.getByRole('button', { name: '更多操作' }).hover()
    await page.getByRole('menuitem', { name: '评论设置', exact: true }).click()
    await expect(page.getByText('个人评论设置', { exact: true })).toBeVisible()
  }
  await openPersonal()
  await expect(page.getByRole('switch', { name: '社区评论总开关' })).toHaveCount(0)
  await expect(page.getByText(row.author + ' · ' + row.handle, { exact: true })).toBeVisible()
  const change = (name: string) => switchControl(page, name).click()
  await change('钓鱼圈评论 · 发表评论')
  await change('钓位评论 · 查看他人评论')
  await expect(page.getByRole('switch', { name: '钓位评论 · 回复评论' })).toBeDisabled()
  await page.getByPlaceholder('请填写变更原因，将记入操作记录').fill('仅限制评论')
  await page.screenshot({ path: '.artifacts/comment-access.png', animations: 'disabled' })
  await page.getByRole('button', { name: '保存评论设置' }).click()
  await expect.poll(() => calls.length).toBe(2)
  expect(calls.at(-1)).toMatchObject({
    action: 'save_comments',
    id: row.id,
    rules: { posts: { write: false }, spots: { read: false } }
  })
  expect(calls.at(-1)).not.toHaveProperty('master')
  await expect(page.locator('.art-dialog:visible')).toHaveCount(0)
  await expect(target.getByText('个人限制')).toBeVisible()
  await expect(page.getByPlaceholder('昵称、钓友号、完整手机或邮箱')).toHaveValue(row.handle)
  await openPersonal()
  await page.getByRole('button', { name: '解除个人限制' }).click()
  await page.getByPlaceholder('请填写变更原因，将记入操作记录').fill('恢复评论')
  await page.getByRole('button', { name: '保存评论设置' }).click()
  await expect.poll(() => calls.length).toBe(3)
  expect(calls.at(-1)).toMatchObject({
    id: row.id,
    rules: { posts: { write: true }, spots: { read: true } }
  })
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
  await expect(page).toHaveURL(/system\/users\?panel=security/)
  await expect(page.getByText('暂未绑定邮箱')).toBeVisible()
  await page.screenshot({ path: '.artifacts/security.png', animations: 'disabled' })
  await page.locator('.art-dialog:visible').getByRole('button', { name: '退出登录' }).click()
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

test('Pro loader spans slow startup and session restore without covering the ready view', async ({
  page
}) => {
  const { failures } = await intercept(page)
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/*', async (route) => {
    if (['script', 'stylesheet'].includes(route.request().resourceType())) await wait
    await route.fallback()
  })
  const first = page.goto('/', { waitUntil: 'commit' })
  const loader = page.locator('#art-startup')
  await first
  try {
    await expect(loader.locator('.brand-loader__orbit').first()).toBeAttached()
    await expect(loader).toBeVisible()
    await expect(loader).toContainText('正在加载钓友集')
    await expect
      .poll(() =>
        page.evaluate(() => performance.getEntriesByName('first-contentful-paint').length)
      )
      .toBeGreaterThan(0)
    await page.screenshot({
      path: '.artifacts/startup.png',
      animations: 'disabled',
      timeout: 12000
    })
  } finally {
    release()
  }
  await expect(loader).toHaveCount(0)
  let allowOptions!: () => void
  const options = new Promise<void>((resolve) => {
    allowOptions = resolve
  })
  await page.route('**/rpc/fishing_dictionaries', async (route) => {
    await options
    await route.fallback()
  })
  await login(page)
  try {
    await expect(page.locator('.art-global-loading')).toBeVisible()
  } finally {
    allowOptions()
  }
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await expect(page.locator('.art-global-loading:visible')).toHaveCount(0)
  let resume!: () => void
  const hold = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/auth/v1/user', async (route) => {
    await hold
    await route.fallback()
  })
  const restoring = page.waitForRequest('**/auth/v1/user')
  await page.reload({ waitUntil: 'commit' })
  await restoring
  try {
    await expect(loader).toBeVisible()
  } finally {
    resume()
  }
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await expect(loader).toHaveCount(0)
  await expect(page.locator('.art-global-loading:visible')).toHaveCount(0)
  expect(failures).toEqual([])
})
