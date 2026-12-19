import { expect, test, type Page } from '@playwright/test'
import { sections, sectionPath } from '../../src/domain/catalog'
import type { ConsoleMenu } from '../../src/domain/navigation'
import { initialMenus } from '../fixtures/navigation'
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
    configurationReadOnly: false,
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
    authored: false,
    blocked: false,
    uploadFailure: false,
    sms: false
  }
  const menus = initialMenus()
  const navigation = { outage: false, conflict: false, ordering: true, lifecycle: false, role }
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
    if (u.pathname.endsWith('/fishing_console_menus')) {
      const { action, payload } = req.postDataJSON()
      if (navigation.outage) return send({ message: 'Fixture unavailable', code: '57P03' }, 503)
      if (navigation.role === 'member' || (action !== 'navigation' && navigation.role !== 'owner'))
        return send({ message: 'MENU_FORBIDDEN', code: 'P0001' }, 403)
      if (action === 'manage')
        return send(
          menus.map((entry) =>
            navigation.lifecycle && ['posts', 'spots'].includes(entry.id)
              ? { ...entry, movable: true, originalParentId: null }
              : entry
          )
        )
      if (action === 'navigation')
        return send(
          menus.filter(
            (entry) => entry.enabled && (entry.scope === 'staff' || entry.scope === navigation.role)
          )
        )
      if (['create_directory', 'move', 'delete'].includes(action)) {
        if (state.configurationReadOnly || !navigation.lifecycle)
          return send({ message: 'CONFIGURATION_FORBIDDEN', code: 'P0001' }, 403)
        if (action === 'create_directory') {
          const slug = String(payload.slug)
          if (menus.some((entry) => entry.id === 'custom' + slug))
            return send({ message: 'MENU_EXISTS', code: 'P0001' }, 409)
          const id = 'custom' + slug
          menus.push({
            id,
            parentId: null,
            name: 'FishingFolder_' + slug,
            path: '/fishingmenu/' + slug,
            component: '/index/index',
            section: null,
            scope: 'staff',
            title: payload.title,
            icon: payload.icon,
            sort: payload.sort,
            enabled: true,
            hidden: false,
            protected: true,
            version: 1,
            custom: true
          })
          calls.push({ action: 'create_menu_directory', ...payload })
          return send({ ok: true, id })
        }
        const row = menus.find((entry) => entry.id === payload.id)
        if (!row || row.version !== payload.version || navigation.conflict)
          return send({ message: 'MENU_CONFLICT', code: 'P0001' }, 409)
        if (action === 'delete') {
          if (!row.custom || menus.some((entry) => entry.parentId === row.id))
            return send({ message: 'MENU_NOT_EMPTY', code: 'P0001' }, 409)
          menus.splice(menus.indexOf(row), 1)
          calls.push({ action: 'delete_menu', ...payload })
          return send({ ok: true })
        }
        if (
          !['posts', 'spots'].includes(row.id) ||
          (payload.parent_id !== null &&
            !menus.some((entry) => entry.id === payload.parent_id && entry.custom))
        )
          return send({ message: 'INVALID_INPUT', code: 'P0001' }, 400)
        const matches = (parentId: string | null, versions: Record<string, number>) => {
          const items = menus.filter((entry) => entry.parentId === parentId)
          return (
            Object.keys(versions).length === items.length &&
            items.every((entry) => versions[entry.id] === entry.version)
          )
        }
        if (
          !matches(row.parentId, payload.source_versions) ||
          !matches(payload.parent_id, payload.target_versions)
        )
          return send({ message: 'MENU_CONFLICT', code: 'P0001' }, 409)
        row.parentId = payload.parent_id
        row.version++
        calls.push({ action: 'move_menu', ...payload })
        return send({ ok: true })
      }
      if (action === 'reorder') {
        if (state.configurationReadOnly)
          return send({ message: 'CONFIGURATION_FORBIDDEN', code: 'P0001' }, 403)
        const ids: string[] = payload.ids
        const rows = ids.map((id) => menus.find((entry) => entry.id === id))
        const parent = rows[0]?.parentId
        if (
          navigation.conflict ||
          !rows.length ||
          new Set(ids).size !== ids.length ||
          rows.some(
            (row) => !row || row.parentId !== parent || row.version !== payload.versions[row.id]
          ) ||
          menus.filter((entry) => entry.parentId === parent).length !== rows.length
        )
          return send({ message: 'MENU_CONFLICT', code: 'P0001' }, 409)
        calls.push({ action: 'reorder_menu', ...payload })
        rows.forEach((row, index) => {
          if (row) {
            row.sort = (index + 1) * 10
            row.version++
            row.updatedAt = '2026-12-19T03:10:00Z'
          }
        })
        return send({ ok: true })
      }
      if (action === 'save') {
        if (state.configurationReadOnly)
          return send({ message: 'CONFIGURATION_FORBIDDEN', code: 'P0001' }, 403)
        const row = menus.find((entry) => entry.id === payload.id)
        if (!row || row.version !== payload.version || navigation.conflict)
          return send({ message: 'MENU_CONFLICT', code: 'P0001' }, 409)
        calls.push({ action: 'save_menu', ...payload })
        const next = payload as Pick<ConsoleMenu, 'title' | 'icon' | 'sort' | 'enabled' | 'hidden'>
        Object.assign(row, {
          title: next.title,
          icon: next.icon,
          sort: next.sort,
          enabled: next.enabled,
          hidden: next.hidden,
          version: row.version + 1,
          updatedAt: '2026-12-19T03:10:00Z'
        })
        return send({ ok: true })
      }
      return send({ message: 'Invalid action' }, 400)
    }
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
        },
        ...Object.entries({
          audience: [
            ['public', '公开'],
            ['private', '仅自己']
          ],
          fishingBait: [['红虫', '红虫']],
          fishingAdditive: [['果酸', '果酸']],
          experienceTopic: [['装备', '装备']],
          waterType: [
            ['自然水域', '自然水域'],
            ['人工水域', '人工水域']
          ],
          postKind: [
            ['catch', '晒渔获'],
            ['experience', '分享心得']
          ],
          spotFee: [
            ['未核实', '未核实'],
            ['免费', '免费']
          ],
          fishSpecies: [['鲫鱼', '鲫鱼']],
          fishingStatus: [
            ['allowed', '可以垂钓'],
            ['prohibited', '禁止垂钓']
          ],
          weightUnit: [
            ['kg', '公斤'],
            ['jin', '斤']
          ],
          zoneFeedback: [
            ['can_fish', '可以垂钓'],
            ['cannot_fish', '仍需禁钓']
          ],
          mapSearchScope: [
            ['water', '水域'],
            ['all', '全部地点']
          ]
        }).map(([code, opts]) => ({
          code,
          name: code,
          directory: '测试选项',
          editable: false,
          options: opts.map(([value, label], i) => ({ ...option(label, i), value }))
        }))
      ])
    }
    if (u.pathname.endsWith('/media-upload')) {
      const body = req.postDataBuffer()
      if (!body?.includes('name="file"')) return send({}, 400)
      const clip = body.includes('name="kind"')
      if (state.uploadFailure && clip) return send({}, 503)
      return send({ id: clip ? who : row.id, kind: clip ? 'video' : 'image' })
    }
    const data = req.postDataJSON()
    if (u.pathname.endsWith('/amap')) {
      if (data.action === 'search')
        return send({
          items: [{ name: '测试水库', address: '测试市', longitude: 120.14, latitude: 30.24 }]
        })
      if (data.action === 'region') return send({ city: '杭州市', district: '西湖区' })
      if (data.action === 'shoreline')
        return send({ water: { name: '测试水库', distance: 0, point: [120.14, 30.24] } })
    }
    if (u.pathname.endsWith('/fishing_spot_creation_check'))
      return send({ blocked: state.blocked, sources: [] })
    if (u.pathname.endsWith('/fishing_comment_access'))
      return send({ ...all, enabled: state.comments })
    if (
      [
        'save_post',
        'save_spot',
        'update_content',
        'create_spot',
        'comment',
        'reaction',
        'react',
        'submit',
        'vote',
        'withdraw'
      ].includes(data.action)
    ) {
      calls.push({ action: data.action, ...data.payload })
      return send({ ok: true })
    }
    if (data.action === 'edit_content' && u.pathname.endsWith('/fishing_read')) {
      const post = data.payload.type === 'post'
      return send({
        revision: 4,
        publication: { status: 'published', audience: 'public' },
        item: {
          id: row.id,
          audience: 'public',
          name: '原名',
          title: '渔获',
          city: '杭州市',
          body: '我的渔获',
          kind: 'catch',
          method: '台钓',
          location_label: '测试水库',
          location_longitude: 120.14,
          location_latitude: 30.24,
          longitude: 120.14,
          latitude: 30.24,
          precision: 'exact',
          water_type: '自然水域',
          fee_note: '免费',
          observed_on: '2026-01-01',
          occurred_on: '2026-01-01',
          occurred_at: '2026-01-01T01:00:00Z',
          media: post ? [{ path: 'portraits/post.png', kind: 'image', id: who }] : []
        }
      })
    }
    if (data.action === 'state')
      return send({ version: 'v1', total: 3, can_fish: 1, mine: null, note: '' })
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
      if (navigation.role !== 'owner' || state.configurationReadOnly)
        return send({ message: 'CONFIGURATION_FORBIDDEN', code: 'P0001' }, 403)
      calls.push(data.payload)
      state.methods.push(data.payload.value)
      return send({ ok: true })
    }
    if (data.action === 'access') return send({ allowed: navigation.role !== 'member' })
    if (data.action === 'session')
      return send({
        owner: navigation.role === 'owner',
        canManageConfiguration: navigation.role === 'owner' && !state.configurationReadOnly,
        menuOrdering: navigation.ordering || undefined,
        menuLifecycle: navigation.lifecycle,
        profile: actor,
        comments: state.comments,
        postComments: state.comments && site.posts.enabled,
        spotComments: state.comments && site.spots.enabled,
        pages: [...Object.keys(sections), 'settings'].filter(
          (p) => navigation.role === 'owner' || !['users', 'settings'].includes(p)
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
                own: state.authored,
                revision: 3,
                topic: ['comments', 'posts'].includes(s) ? 'post:' + row.id : 'spot:' + row.id,
                photos: s === 'posts' ? 2 : 0,
                videos: s === 'posts' ? 1 : 0,
                likes: 12,
                comments: 5,
                water: ['spots', 'leads'].includes(s)
                  ? {
                      city: '杭州市',
                      water_type: '自然水域',
                      fee_note: '免费',
                      species: '鲫鱼、鲤鱼',
                      fishing_status: 'allowed',
                      target: 'spot:' + row.id,
                      rank: 2,
                      rank_likes: 11,
                      likes: 12,
                      comments: 4,
                      observed_on: '2026-12-17',
                      tags: { quiet: true },
                      distance_m: data.payload.origin ? 1200 : null
                    }
                  : undefined,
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
  return { events, failures, calls, state, menus, navigation }
}
async function login(page: Page, identifier = email, screenshot = false, startPath = '/') {
  await page.goto(startPath)
  if (screenshot) {
    await expect(page.getByPlaceholder('请输入密码')).toBeVisible()
    await page.screenshot({ path: '.artifacts/login.png', animations: 'disabled' })
  }
  await page.getByPlaceholder('请输入手机号、钓友号或已验证邮箱').fill(identifier)
  await page.getByPlaceholder('请输入密码').fill('fixture-only')
  await page.getByRole('button', { name: '登录', exact: true }).click()
}
async function chooseAction(page: Page, name: string) {
  await page.locator('.el-table__row').first().getByRole('button', { name: '更多操作' }).hover()
  await page.getByRole('menuitem', { name, exact: true }).click()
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
    const button = page.getByRole('button', { name: '查看', exact: true }).first()
    await expect(button).toBeVisible()
    await expect(page.locator('.art-button-table.is-label-visible')).toHaveCount(0)
    const tour = page.getByText('知道了', { exact: true }).first()
    if (await tour.isVisible()) await tour.click()
    await page.screenshot({ path: '.artifacts/section-' + key + '.png', animations: 'disabled' })
    await button.click()
    const drawer = page.locator('.el-drawer:visible').last()
    await expect(drawer.locator('.el-descriptions').first()).toBeVisible()
    await expect(drawer.getByRole('button', { name: '重新读取' })).toHaveCount(0)
    await expect(
      drawer.locator('.el-descriptions').last().locator('tbody > tr').first().locator('td')
    ).toHaveCount(2)
    await expect(drawer.locator('.el-select, textarea')).toHaveCount(0)
    await expect(drawer.getByText('处理决定')).toHaveCount(0)
    if (key === 'posts')
      await page.screenshot({ path: '.artifacts/read-only.png', animations: 'disabled' })
    if (key === 'reports') {
      await expect(drawer.getByText('位置失效')).toBeVisible()
      await page.screenshot({ path: '.artifacts/report.png' })
      await page.keyboard.press('Escape')
      await expect(drawer).not.toBeVisible()
      await chooseAction(page, '处理举报')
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
  await chooseAction(page, '审核与处理')
  const drawer = page.locator('.el-drawer:visible').last()
  await drawer.locator('.el-select').click()
  await page.getByRole('option', { name: '隐藏内容', exact: true }).click()
  await drawer.locator('textarea').fill('冲突校验')
  state.conflict = true
  await drawer.getByRole('button', { name: '隐藏内容' }).click()
  await expect(drawer.getByText(/^内容或权限已经变化/)).toBeVisible()
  state.denied = true
  await drawer.getByRole('button', { name: /重试|重新加载/ }).click()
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
  const fishingMethod = page.locator('.el-table__row').filter({ hasText: '台钓' }).first()
  await expect(fishingMethod).toBeVisible()
  await fishingMethod.getByRole('button', { name: '编辑', exact: true }).click()
  const editOption = page.getByRole('dialog').filter({ hasText: '编辑选项' })
  await expect(editOption.locator('.el-switch')).toBeVisible()
  await expect(editOption.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('此业务数据需要接入应用的服务端 API')).toHaveCount(0)
  await editOption.getByRole('button', { name: '取消' }).click()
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

test('dictionary uses only Fishing and a non-writer administrator stays read-only', async ({
  page
}) => {
  const { state, calls, failures } = await intercept(page)
  state.configurationReadOnly = true
  await login(page, email, false, '/#/system/dictionaries')
  await expect(page).toHaveURL(/#\/system\/dictionaries$/)
  const first = page.locator('.el-table__row').filter({ hasText: '台钓' }).first()
  await expect(first).toBeVisible()
  await expect(first.getByText('启用', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '新增选项' })).toHaveCount(0)
  await expect(first.getByRole('button', { name: '编辑' })).toHaveCount(0)
  await page.goto('/#/system/menus')
  const menuRow = page.getByRole('row').filter({ hasText: '/overview' }).first()
  await expect(menuRow.getByRole('button', { name: '查看工作台' })).toBeVisible()
  await expect(menuRow.getByRole('button', { name: '编辑工作台' })).toHaveCount(0)
  await expect(menuRow.getByRole('button', { name: '更多操作' })).toHaveCount(0)
  expect(calls).toEqual([])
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
  await expect(menu.getByText('平台管理员', { exact: true })).toBeVisible()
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
  const confirm = page.locator('.el-message-box:visible')
  const remove = confirm.getByRole('button', { name: '确认永久删除' })
  await expect(confirm).toContainText(row.handle)
  await expect(confirm.locator('input:visible,textarea:visible')).toHaveCount(0)
  await page.screenshot({ path: '.artifacts/users-delete.png', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(remove).toBeInViewport()
  await page.screenshot({ path: '.artifacts/users-delete-phone.png', animations: 'disabled' })
  await page.setViewportSize({ width: 1440, height: 900 })
  state.conflict = true
  await remove.click()
  await expect(page.getByText(/内容或权限已经变化/).last()).toBeVisible()
  await expect(confirm).not.toBeVisible()
  state.conflict = false
  await more('永久删除账号')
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
    const box = page.locator('.el-message-box:visible')
    await expect(box.locator('input:visible,textarea:visible')).toHaveCount(0)
    await box.getByRole('button', { name: '取消' }).click()
    await expect(box).not.toBeVisible()
    expect(calls.at(-1)?.action).toBe('edit_content')
    await record.getByRole('button', { name: '删除', exact: true }).click()
    const remove = box.getByRole('button', { name: '确认删除' })
    await expect(remove).toBeEnabled()
    await page.screenshot({ path: '.artifacts/delete-' + section + '.png', animations: 'disabled' })
    await remove.click()
    await expect.poll(() => calls.at(-1)?.action).toBe('delete_content')
    await expect(box).not.toBeVisible()
    expect(calls.at(-1)).toMatchObject({
      section,
      action: 'delete_content',
      confirmation: '删除',
      reason: expect.stringContaining('确认删除')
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
    await chooseAction(page, '权限与发言限制')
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
  await expect(page).toHaveURL(/tab=reports/)
  await expect(page).toHaveURL(/state=pending/)
  await chooseAction(page, '处理举报')
  const drawer = page.locator('.art-drawer:visible').last()
  await expect(drawer.locator('.art-descriptions').first()).toBeVisible()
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

// Supply map primitives in the browser. Network calls still exercise the Fishing adapters.
async function mapFixture(page: Page) {
  await page.addInitScript(() => {
    class Overlay {
      setPosition() {}
    }
    class Canvas {
      constructor(el: HTMLElement) {
        if (el instanceof HTMLElement) el.setAttribute('data-testid', 'water-map')
      }
      addControl() {}
      on() {}
      add() {}
      resize() {}
      destroy() {}
      setCenter() {}
      setZoomAndCenter() {}
    }
    Object.assign(window, {
      AMap: {
        Map: Canvas,
        Marker: Overlay,
        ToolBar: Overlay,
        Scale: Overlay,
        AutoComplete: Overlay,
        PlaceSearch: Overlay,
        Geocoder: Overlay,
        DistrictSearch: Overlay,
        Geolocation: class {
          getCurrentPosition(cb: (status: string, data: unknown) => void) {
            cb('complete', { position: { lng: 120, lat: 30 }, accuracy: 25 })
          }
        }
      }
    })
  })
}
const picture = {
  name: 'picture.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  )
}
const video = { name: 'sample.mp4', mimeType: 'video/mp4', buffer: Buffer.from('mock-video') }
async function pickPlace(page: Page) {
  const dialog = page.locator('.art-dialog:visible').last()
  const search = dialog.getByPlaceholder(/搜索湖泊|搜索城市/)
  await search.fill('水库')
  await search.press('Enter')
  await dialog.getByRole('button', { name: /测试水库/ }).click()
}
test('publish posts and comments with uploads, retry and media removal', async ({ page }) => {
  const { state, events, calls, failures } = await intercept(page)
  state.comments = true
  await mapFixture(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/posts')
  const dialog = page.locator('.art-dialog:visible').last()
  const upload = dialog.locator('input[type=file]')
  await page.getByRole('button', { name: '发布动态' }).first().click()
  await expect(dialog.getByText('晒渔获', { exact: true })).toBeVisible()
  await pickPlace(page)
  await expect(dialog.getByText(/杭州市 · 西湖区/)).toBeVisible()
  await dialog.getByPlaceholder('填写正文或添加照片、视频').fill('测试鱼情')
  await expect(upload).toHaveAttribute('accept', /video\/mp4/)
  await upload.setInputFiles([picture, video])
  await expect(dialog.getByText(/2\/9/)).toBeVisible()
  await page.screenshot({ path: '.artifacts/post-create.png', animations: 'disabled' })
  state.uploadFailure = true
  const publish = dialog.getByRole('button', { name: '发布动态', exact: true })
  await publish.click()
  await expect(dialog.getByText(/第 2 个附件上传失败/).last()).toBeVisible()
  expect(calls).toHaveLength(0)
  state.uploadFailure = false
  await publish.click()
  await expect(dialog).not.toBeVisible()
  expect(events.filter((t) => t.endsWith('/media-upload'))).toHaveLength(3)
  expect(calls[0]).toMatchObject({
    action: 'save_post',
    kind: 'catch',
    body: '测试鱼情',
    location_label: '测试水库',
    media: [{ id: row.id }, { id: who }]
  })
  await chooseAction(page, '发表评论')
  await upload.setInputFiles([picture, video])
  await dialog.getByRole('button', { name: '移除附件 1' }).click()
  await dialog.getByRole('button', { name: '发表评论', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls[1]).toMatchObject({ action: 'comment', post_id: row.id, media: [{ id: who }] })
  await chooseAction(page, '查看评论')
  await expect(page).toHaveURL(/tab=comments/)
  await expect(page.getByText('仅显示所选内容下的互动')).toBeVisible()
  await chooseAction(page, '回复')
  await dialog.locator('textarea').first().fill('测试回复')
  await dialog.getByRole('button', { name: '回复评论' }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls.at(-1)).toMatchObject({ action: 'comment', reply_to_id: row.id })
  expect(failures).toEqual([])
})
test('water places, blocked point, dictionary fields, spot photos and discussion', async ({
  page
}) => {
  const { state, calls, failures } = await intercept(page)
  state.comments = true
  await mapFixture(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/waters/spots')
  await expect(page.getByText('可以垂钓').first()).toBeVisible()
  // The map proxy needs the origin for JSONP, never the page path or query string.
  await expect(page.locator('meta[name=referrer]')).toHaveAttribute('content', 'strict-origin')
  await page.getByRole('button', { name: '显示距我' }).click()
  await expect(page.getByText('约 1.2 公里', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: '关闭距离' }).click()
  await expect(page.getByText('约 1.2 公里', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '新增钓位' }).click()
  const dialog = page.locator('.art-dialog:visible').last()
  const upload = dialog.locator('input[type=file]')
  const publish = dialog.getByRole('button', { name: '发布钓位', exact: true })
  state.blocked = true
  await pickPlace(page)
  await expect(dialog.getByText(/此处位于禁钓范围/)).toBeVisible()
  await expect(publish).toBeDisabled()
  state.blocked = false
  await pickPlace(page)
  await expect(dialog.getByText(/已核对禁钓范围/)).toBeVisible()
  await expect(upload).not.toHaveAttribute('accept', /video\/mp4/)
  await upload.setInputFiles(picture)
  await dialog.locator('.el-select').nth(2).click()
  await page.getByRole('option', { name: '免费' }).click()
  await page.screenshot({ path: '.artifacts/spot-create.png', animations: 'disabled' })
  await publish.click()
  await expect(dialog).not.toBeVisible()
  expect(calls[0]).toMatchObject({
    action: 'create_spot',
    name: '测试水库',
    water_type: '自然水域',
    fee_note: '免费',
    city: '杭州市',
    media: [{ id: row.id }]
  })
  await chooseAction(page, '发起讨论')
  await expect(upload).not.toHaveAttribute('accept', /video\/mp4/)
  await upload.setInputFiles(picture)
  await dialog.getByRole('button', { name: '发起讨论' }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls.at(-1)).toMatchObject({
    action: 'comment',
    target: 'spot:' + row.id,
    media: [{ id: row.id }]
  })
  await chooseAction(page, '点赞')
  await expect.poll(() => calls.at(-1)?.action).toBe('react')
  expect(failures).toEqual([])
})

test('own publication loads the mobile revision, preserves attachments and keeps private posts out of management', async ({
  page
}) => {
  const { state, calls, failures } = await intercept(page)
  state.authored = true
  await mapFixture(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/posts')
  await chooseAction(page, '修改我的动态')
  const dialog = page.locator('.art-dialog:visible').last()
  const body = dialog.getByPlaceholder('填写正文或添加照片、视频')
  await expect(body).toHaveValue('我的渔获')
  await expect(dialog.getByText(/1\/9/)).toBeVisible()
  await body.fill('增加鱼情')
  await dialog.locator('input[type=file]').setInputFiles(picture)
  await dialog.getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls[0]).toMatchObject({
    action: 'update_content',
    revision: 4,
    id: row.id,
    type: 'post',
    audience: 'public',
    body: '增加鱼情',
    media: [{ id: who }, { id: row.id }]
  })
  await page.getByRole('button', { name: '发布动态', exact: true }).click()
  await expect(dialog.getByText(/0\/9/)).toBeVisible()
  await dialog.getByText('分享心得', { exact: true }).click()
  await pickPlace(page)
  await body.fill('仅存自己账号')
  await dialog.locator('.el-select').first().click()
  await page.getByRole('option', { name: '仅自己' }).click()
  await expect(dialog.getByText(/不进入管理列表/)).toBeVisible()
  await dialog.getByRole('button', { name: '发布动态', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls[1]).toMatchObject({
    action: 'save_post',
    audience: 'private',
    kind: 'experience',
    media: []
  })
  await page.goto('/#/waters/spots')
  await chooseAction(page, '修改我的钓位')
  await expect(dialog.getByText('垂钓状态').first()).toBeVisible()
  await dialog.getByPlaceholder('水情、环境和安全提醒').fill('水深，请注意')
  await dialog.getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls[2]).toMatchObject({
    action: 'update_content',
    revision: 4,
    id: row.id,
    type: 'spot',
    precision: 'exact',
    description: '水深，请注意'
  })
  await page.goto('/#/waters/zones')
  await chooseAction(page, '撤回提醒')
  const confirm = page.locator('.el-message-box:visible')
  await confirm.getByRole('button', { name: '取消' }).click()
  await expect(confirm).not.toBeVisible()
  expect(calls).toHaveLength(3)
  await chooseAction(page, '撤回提醒')
  await confirm.getByRole('button', { name: '确认撤回' }).click()
  await expect.poll(() => calls.at(-1)?.action).toBe('withdraw')
  expect(calls.at(-1)).toMatchObject({ revision: 3, id: row.id })
  expect(failures).toEqual([])
})

test('report from source row, zone feedback, disabled comments and compact layout', async ({
  page
}) => {
  const { calls, failures } = await intercept(page)
  await mapFixture(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/posts')
  const dialog = page.locator('.art-dialog:visible').last()
  await chooseAction(page, '举报与纠错')
  await dialog.locator('textarea').fill('测试纠错')
  await dialog.getByRole('button', { name: '提交举报' }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls[0]).toMatchObject({ action: 'submit', type: 'post', reason: '测试纠错', id: row.id })
  await page.goto('/#/community/comments')
  await expect(page.getByRole('button', { name: '选择动态评论' })).toHaveCount(0)
  await page.getByRole('button', { name: '评论设置', exact: true }).click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await page.goto('/#/waters/official')
  await chooseAction(page, '反馈垂钓情况')
  await expect(dialog.getByText(/反馈不会改变官方禁钓规定/)).toBeVisible()
  await dialog.locator('.el-select').click()
  await page.getByRole('option', { name: '仍需禁钓' }).click()
  await dialog.getByRole('button', { name: '提交反馈' }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls[1]).toMatchObject({
    action: 'vote',
    vote: 'cannot_fish',
    source: 'official',
    version: 'v1'
  })
  await page.goto('/#/waters/zones')
  await page.getByRole('button', { name: '新增禁钓提醒' }).click()
  await expect(dialog.getByRole('button', { name: '发布提醒' })).toBeDisabled()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(dialog.getByRole('button', { name: '发布提醒' })).toBeInViewport()
  await expect(dialog.getByRole('button', { name: '取消' })).toBeInViewport()
  await page.screenshot({ path: '.artifacts/zone-phone.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await page.screenshot({ path: '.artifacts/navigation-phone.png', animations: 'disabled' })
  const selector = page.locator('.business-workspace-header .el-select').first()
  await expect(selector).toBeInViewport()
  await selector.click()
  await page.getByRole('option', { name: '钓位讨论' }).click()
  await expect(page).toHaveURL(/tab=discussions/)
  expect(failures).toEqual([])
})

async function openMenuFixture(page: Page, path: string) {
  await page.addInitScript(
    (mockSession) => {
      if (location.hostname === '127.0.0.1' && !sessionStorage.getItem('fishing-console-auth')) {
        sessionStorage.setItem('fishing-console-auth', JSON.stringify(mockSession))
      }
    },
    { ...session, expires_at: payload.exp }
  )
  await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 45000 })
}

test('database menu changes update Pro navigation, survive refresh and preserve hidden links', async ({
  page
}) => {
  page.setDefaultTimeout(12000)
  const { calls, failures } = await intercept(page)
  await openMenuFixture(page, '/#/overview')
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/comments')
  await expect(page).toHaveURL(/#\/community\/posts\?tab=comments/)
  await page.reload()
  await expect(page.getByText('结合所在动态核对评论与回复，隐藏或恢复可见内容。')).toBeVisible()
  await page.goto('/#/system/menus')
  await expect(page.getByRole('heading', { name: '菜单管理', exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: '所属应用' })).toHaveCount(0)

  const row = page.getByRole('row').filter({ hasText: '/community/posts' })
  const protectedRow = page.getByRole('row').filter({ hasText: '/overview' })
  await protectedRow.getByRole('button', { name: '更多操作' }).click()
  await expect(page.getByText('编辑菜单', { exact: true })).toBeVisible()
  await expect(page.getByText('停用菜单', { exact: true })).toHaveCount(0)
  await protectedRow.getByRole('button', { name: '更多操作' }).click()
  await expect(page.getByRole('menuitem', { name: '编辑菜单' })).not.toBeVisible()
  await row.getByRole('button', { name: '查看钓友圈' }).click()
  const drawer = page.getByRole('dialog', { name: /菜单详情/ })
  await expect(drawer.getByText('Fishing_posts', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).not.toBeVisible()
  const folder = page.getByRole('row').filter({ has: page.getByText('/system', { exact: true }) })
  await folder.getByRole('button', { name: '展开当前行' }).click()
  await expect(page.getByRole('row').filter({ hasText: '/system/users' })).toBeVisible()
  await folder.getByRole('button', { name: '收起当前行' }).click()
  await expect(page.getByRole('row').filter({ hasText: '/system/users' })).not.toBeVisible()
  const toolbar = page
    .locator('.el-switch')
    .filter({ has: page.getByRole('switch', { name: '显示表格右侧工具栏' }) })
  await toolbar.click()
  await page.getByRole('button', { name: '展开搜索条件' }).click()
  await page.getByPlaceholder('输入菜单名称').fill('钓友管理')
  await page.getByRole('button', { name: '查询', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: '/system/users' })).toBeVisible()
  await expect(row).toHaveCount(0)
  await page.getByRole('button', { name: '重置', exact: true }).click()
  await expect(row).toBeVisible()
  await page.getByRole('button', { name: '收起搜索条件' }).click()
  await toolbar.click()
  await page
    .locator('.el-switch')
    .filter({ has: page.getByRole('switch', { name: '进入专注模式' }) })
    .click()
  await expect(page.getByRole('heading', { name: '菜单管理', exact: true })).not.toBeVisible()
  await expect(row).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: '菜单管理', exact: true })).toBeVisible()
  await row.getByRole('button', { name: '更多操作' }).click()
  await page.getByText('编辑菜单', { exact: true }).click()
  let dialog = page.getByRole('dialog').last()
  await dialog.getByPlaceholder('填写侧栏显示名称').fill('社区审核')
  await dialog.getByPlaceholder('填写变更原因，便于追溯').fill('调整内部导航名称')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect.poll(() => calls.filter((call) => call.action === 'save_menu').length).toBe(1)
  await expect(row.getByText('社区审核')).toBeVisible()
  const tour = page.getByText('知道了', { exact: true }).first()
  if (await tour.isVisible()) await tour.click()
  await page.screenshot({ path: '.artifacts/menu-management.png', animations: 'disabled' })
  await page.setViewportSize({ width: 960, height: 800 })
  await row.getByRole('button', { name: '更多操作' }).click()
  await page.getByText('编辑菜单', { exact: true }).click()
  await expect(page.getByRole('dialog').last()).toBeVisible()
  await page.screenshot({ path: '.artifacts/menu-edit-compact.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog').last()).not.toBeVisible()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/community/posts')
  await expect(page.getByRole('heading', { name: '社区审核', exact: true })).toBeVisible()

  await page.goto('/#/system/menus')
  await row.getByRole('button', { name: '更多操作' }).click()
  await page.getByText('从侧栏隐藏', { exact: true }).click()
  dialog = page.getByRole('dialog').last()
  await expect(dialog.getByText('仅隐藏侧栏入口', { exact: false })).toBeVisible()
  await dialog.getByPlaceholder('请填写原因').fill('暂时收起导航')
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  await expect(row.getByText('隐藏', { exact: true })).toBeVisible()
  await expect(page.locator('.layout-sidebar').getByText('社区审核', { exact: true })).toHaveCount(
    0
  )
  await page.goto('/#/community/posts')
  await expect(page.getByRole('heading', { name: '社区审核', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: '菜单管理', exact: true })).toBeVisible()
  await page.goForward()
  await expect(page.getByRole('heading', { name: '社区审核', exact: true })).toBeVisible()

  await page.goto('/#/system/menus')
  await row.getByRole('button', { name: '更多操作' }).click()
  await page.getByText('编辑菜单', { exact: true }).click()
  dialog = page.getByRole('dialog').last()
  await switchControl(page, '允许打开').click({ timeout: 10000 })
  await dialog.getByPlaceholder('填写变更原因，便于追溯').fill('暂时停用入口')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(row.getByText('停用', { exact: true })).toBeVisible()
  await expect(page.getByText('菜单已保存', { exact: true })).toBeVisible()
  await page.goto('/#/community/posts')
  await expect(page.getByRole('heading', { name: '社区审核', exact: true })).toHaveCount(0)
  await expect(page.locator('.exception-page__code')).toHaveText('404')
  await page.reload()
  await expect(page.locator('.exception-page__code')).toHaveText('404')
  expect(failures).toEqual([])
})

test('platform administrator reorders one complete menu sibling group', async ({ page }) => {
  page.setDefaultTimeout(12000)
  const { calls, failures, navigation } = await intercept(page)
  navigation.ordering = false
  await openMenuFixture(page, '/#/system/menus')
  await expect(page.getByRole('row').filter({ hasText: '/overview' })).toBeVisible()
  await expect(page.getByRole('button', { name: '树形排序' })).toHaveCount(0)
  navigation.ordering = true
  await page.reload()
  await page.getByRole('button', { name: '树形排序' }).click()
  const dialog = page.getByRole('dialog', { name: '树形排序' })
  await expect(dialog.getByRole('button', { name: '保存顺序' })).toBeDisabled()
  await dialog.getByRole('button', { name: '上移钓位管理' }).click()
  await dialog.getByPlaceholder('填写排序变更原因').fill('合并日常菜单入口排序')
  await page.screenshot({ path: '.artifacts/fishing-menu-sort-dialog.png', animations: 'disabled' })
  await dialog.getByRole('button', { name: '保存顺序' }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls.find((call) => call.action === 'reorder_menu')).toMatchObject({
    ids: ['overview', 'spots', 'posts', 'system'],
    versions: { overview: 1, spots: 1, posts: 1, system: 1 },
    reason: '合并日常菜单入口排序'
  })
  await expect(page.getByRole('row').nth(2)).toContainText('/waters/spots')
  await page.reload()
  await expect(page.getByRole('row').nth(2)).toContainText('/waters/spots')
  expect(failures).toEqual([])
})

test('menu lifecycle adds a directory and safely moves and removes only custom navigation', async ({
  page
}) => {
  page.setDefaultTimeout(12000)
  const desktop = { width: 1920, height: 878 }
  await page.setViewportSize(desktop)
  const { calls, failures, navigation } = await intercept(page)
  await openMenuFixture(page, '/#/system/menus')
  const addMenu = page.getByRole('button', { name: '添加菜单', exact: true })
  await expect(page.getByRole('row').filter({ hasText: '/overview' })).toBeVisible()
  await expect(addMenu).toHaveCount(0)
  navigation.lifecycle = true
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(addMenu).toBeVisible()
  await expect(page.getByRole('columnheader', { name: '所属应用' })).toHaveCount(0)
  await page.screenshot({
    path: '.artifacts/fishing-menu-lifecycle-desktop.png',
    animations: 'disabled'
  })
  await page.setViewportSize({ width: 960, height: 800 })
  await expect(addMenu).toBeInViewport()
  await page.screenshot({
    path: '.artifacts/fishing-menu-lifecycle-compact.png',
    animations: 'disabled'
  })
  await page.setViewportSize(desktop)
  await addMenu.click()
  let dialog = page.getByRole('dialog', { name: '添加菜单' })
  await expect(dialog.getByPlaceholder('输入目录名称')).toBeVisible()
  await page.screenshot({
    path: '.artifacts/fishing-menu-add-directory.png',
    animations: 'disabled'
  })
  await page.setViewportSize({ width: 960, height: 800 })
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeInViewport()
  await page.screenshot({ path: '.artifacts/fishing-menu-add-compact.png', animations: 'disabled' })
  await page.setViewportSize(desktop)
  await dialog.getByPlaceholder('输入目录名称').fill('新运营目录')
  await dialog.getByPlaceholder('输入 2–30 位小写英文字母').fill('operations')
  await dialog.getByPlaceholder('填写菜单变更原因').fill('验证运营菜单归类')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).not.toBeVisible()

  const directory = page.getByRole('row').filter({
    has: page.getByText('/fishingmenu/operations', { exact: true })
  })
  const posts = page.getByRole('row').filter({
    has: page.getByText('/community/posts', { exact: true })
  })
  await expect(directory).toBeVisible()
  await posts.getByRole('button', { name: '更多操作' }).click()
  await page.getByRole('menuitem', { name: '移动菜单' }).click()
  dialog = page.getByRole('dialog', { name: '移动菜单 · 钓友圈' })
  await expect(dialog.getByText(/页面地址 \/community\/posts 保持不变/)).toBeVisible()
  await dialog.locator('.el-select:visible').click()
  await page.getByRole('option', { name: '新运营目录', exact: true }).click()
  await dialog.getByPlaceholder('填写菜单变更原因').fill('归到新运营目录')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await directory.getByRole('button', { name: '展开当前行' }).click()
  await expect(posts).toBeVisible()

  await directory.getByRole('button', { name: '更多操作' }).click()
  await expect(page.getByRole('menuitem', { name: '停用菜单' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: '删除目录' }).click()
  await expect(page.getByText(/请先移出：钓友圈/)).toBeVisible()
  await expect(page.getByRole('dialog', { name: '删除目录' })).toHaveCount(0)

  await page.goto('/#/community/comments', { waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page).toHaveURL(/#\/community\/posts\?tab=comments/)
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page.getByText('结合所在动态核对评论与回复，隐藏或恢复可见内容。')).toBeVisible()
  await page.goto('/#/system/menus', { waitUntil: 'domcontentloaded', timeout: 45000 })
  await directory.getByRole('button', { name: '展开当前行' }).click()
  await posts.getByRole('button', { name: '更多操作' }).click()
  await page.getByRole('menuitem', { name: '移动菜单' }).click()
  dialog = page.getByRole('dialog', { name: '移动菜单 · 钓友圈' })
  await dialog.locator('.el-select:visible').click()
  await page.getByRole('option', { name: '顶级菜单', exact: true }).click()
  await dialog.getByPlaceholder('填写菜单变更原因').fill('恢复原目录位置')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(directory.getByRole('button', { name: /当前行/ })).toHaveCount(0)

  await directory.getByRole('button', { name: '更多操作' }).click()
  await page.getByRole('menuitem', { name: '删除目录' }).click()
  dialog = page.getByRole('dialog', { name: '删除目录' })
  await dialog.getByPlaceholder('请填写原因').fill('清理已验证的空目录')
  await dialog.getByRole('button', { name: '删除', exact: true }).click()
  await expect(directory).toHaveCount(0)
  await expect(posts).toBeVisible()
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(posts).toBeVisible()
  await expect(directory).toHaveCount(0)
  expect(calls.filter((call) => call.action === 'move_menu')).toHaveLength(2)
  expect(calls.filter((call) => call.action === 'delete_menu')).toHaveLength(1)
  expect(failures).toEqual([])
})

test('menu load failure has no hard-coded navigation and recovers to the saved deep link', async ({
  page
}) => {
  const { navigation, events } = await intercept(page)
  await login(page, email, false, '/#/waters/spots')
  await expect(page.getByText(sections.spots.description, { exact: true })).toBeVisible()
  navigation.outage = true
  await page.reload()
  await expect(page.getByText('暂时无法打开管理页面', { exact: true })).toBeVisible()
  await expect(page.locator('.layout-sidebar')).toHaveCount(0)
  navigation.outage = false
  await page.getByRole('button', { name: '重新打开页面' }).click()
  await expect(page).toHaveURL(/#\/waters\/spots$/)
  await expect(page.getByText(sections.spots.description, { exact: true })).toBeVisible()
  expect(events.filter((event) => event.endsWith('/token'))).toHaveLength(1)
})

test('downgrade removes already registered admin menu and later logout clears navigation', async ({
  page
}) => {
  const { navigation, calls, failures } = await intercept(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/system/menus')
  await expect(page.getByRole('heading', { name: '菜单管理', exact: true })).toBeVisible()
  navigation.role = 'moderator'
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/system/menus')
  await expect(page.getByRole('button', { name: /编辑钓友圈/ })).toHaveCount(0)
  await expect(page.locator('.exception-page__code')).toHaveText('404')
  expect(calls.some((call) => call.action === 'save_menu')).toBe(false)
  await page.goto('/#/system/security')
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible()
  await page.getByRole('button', { name: '退出登录' }).click()
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  await page.goto('/#/system/menus')
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  expect(failures).toEqual([])
})
