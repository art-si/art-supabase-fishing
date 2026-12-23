import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { PbfWriter } from 'pbf'
import { sections, sectionPath } from '../../src/domain/catalog'
import type { ConsoleMenu } from '../../src/domain/navigation'
import { initialMenus } from '../fixtures/navigation'
const who = '00000000-0000-4000-8000-000000000001'
const threadEntryId = '00000000-0000-4000-8000-000000000003'
const threadText = '浮桥旁水深，建议结伴出行。'
const frameKey = 'a'.repeat(64) + '.jpg'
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
const contact = {
  phone: '8613900000000',
  phone_confirmed_at: row.created_at,
  email: 'lake@example.test',
  email_confirmed_at: null,
  last_sign_in_at: row.created_at,
  registered_at: row.created_at,
  role: 'member',
  comment_limited: false
}
const mockResetPassword = 'TestOnly-' + 'abc123XYZ'.repeat(2).slice(0, 15)
const item = {
  ...row,
  type: 'post',
  body: row.summary,
  author: {
    nickname: row.author,
    handle: row.handle,
    id: row.id,
    avatar: { path: 'portraits/mod.png' }
  },
  status: 'published',
  revision: 2,
  media: [],
  details: { 鱼种: '鲫鱼', 钓法: '台钓' }
}
async function intercept(page: Page, role: 'owner' | 'moderator' | 'member' = 'owner') {
  const mine = {
    ...actor,
    avatar: { ...actor.avatar, id: who } as { id: string; path: string } | null,
    city: '杭州市',
    method: '台钓',
    bio: '周末钓鱼'
  }
  const events: string[] = [],
    failures: string[] = [],
    calls: Record<string, unknown>[] = []
  const state = {
    resetReceiptOnly: false,
    multi: false,
    mixedWaters: false,
    mixedReports: false,
    selfReport: false,
    reportedStatus: 'published',
    conflictId: '',
    removed: new Set<string>(),
    configurationReadOnly: false,
    conflict: false,
    denied: false,
    empty: false,
    offline: false,
    mail: 'none',
    nickname: row.author,
    comments: false,
    postStatus: 'published',
    threadStatus: 'published',
    reviewPhase: '',
    threadAccess: true,
    waterStatus: 'pending',
    waterSelf: false,
    methods: ['台钓', '传统钓', '路亚', '海竿', '筏钓', '矶钓', '飞蝇钓', '冰钓'],
    suspended: false,
    deleted: false,
    pictureMissing: false,
    brokenPortrait: false,
    authored: false,
    blocked: false,
    noWater: false,
    uploadFailure: false,
    showMedia: false,
    sms: false
  }
  const menus = initialMenus()
  const threadQueries: { section: string; topic: string }[] = []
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
    if (u.pathname.endsWith('/fixture/demo.mp4')) {
      if (req.method() === 'POST')
        return send({ signedURL: '/object/sign/fishing-media/fixture/demo.mp4' })
      return route.fulfill({
        contentType: 'video/mp4',
        body: video.buffer,
        headers: { 'Access-Control-Allow-Origin': '*' }
      })
    }
    if (u.pathname.endsWith('/admin-comment-media')) {
      const ids: string[] = req.postDataJSON().ids
      return send({ files: ids.map((id) => ({ id, url: u.origin + '/portraits/reply.png' })) })
    }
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
    if (
      u.pathname.includes('/portraits/') ||
      u.pathname.endsWith('/public/fishing-catch-frames/' + frameKey)
    ) {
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
    if (u.pathname.endsWith('/fishing_console_roles') && req.postDataJSON().action === 'list') {
      const menuCatalog = menus
        .filter(({ id }) =>
          ['overview', 'posts', 'spots', 'system', 'history', 'security'].includes(id)
        )
        .map((menu) => ({ ...menu, mandatory: menu.id === 'overview' || menu.id === 'security' }))
      return send({
        canAssign: true,
        menuCatalog,
        reviewerMenuIds: ['history'],
        reviewerVersion: 1
      })
    }
    if (u.pathname.endsWith('/fishing_console_menus')) {
      const { action, payload } = req.postDataJSON()
      if (navigation.outage) return send({ message: 'Fixture unavailable', code: '57P03' }, 503)
      if (navigation.role === 'member' || (action !== 'navigation' && navigation.role !== 'owner'))
        return send({ message: 'MENU_FORBIDDEN', code: 'P0001' }, 403)
      if (action === 'manage' || action === 'navigation') {
        if (
          payload.supportsRoleManagement !== true ||
          payload.supportsRouteEditing !== true ||
          payload.supportsReportMenu !== true
        )
          failures.push('Missing menu capabilities for ' + action)
      }
      if (action === 'manage')
        return send(
          menus.map((entry) => ({
            ...entry,
            movable: ['posts', 'spots', 'reports'].includes(entry.id),
            originalParentId: null
          }))
        )
      if (action === 'navigation')
        return send(
          menus
            .filter(
              (entry) =>
                entry.enabled && (entry.scope === 'staff' || entry.scope === navigation.role)
            )
            .map((entry) => ({ ...entry, viewOptions: undefined }))
        )
      if (['create_directory', 'move', 'delete'].includes(action)) {
        if (state.configurationReadOnly || !navigation.lifecycle)
          return send({ message: 'CONFIGURATION_FORBIDDEN', code: 'P0001' }, 403)
        if (action === 'create_directory') {
          const slug = String(payload.slug)
          const id = 'dir' + slug
          if (menus.some((entry) => entry.id === id))
            return send({ message: 'MENU_EXISTS', code: 'P0001' }, 409)
          const path = '/fishingmenu/' + slug
          menus.push({
            id,
            parentId: null,
            name: 'FishingDirectory_' + slug,
            path,
            canonicalPath: path,
            routeEditable: false,
            component: '/index/index',
            section: null,
            scope: 'staff',
            title: payload.title,
            icon: payload.icon,
            sort: payload.sort,
            enabled: true,
            hidden: false,
            protected: false,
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
          !['posts', 'spots', 'reports'].includes(row.id) ||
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
        const next = payload as Pick<
          ConsoleMenu,
          'title' | 'icon' | 'sort' | 'enabled' | 'hidden'
        > &
          Partial<Pick<ConsoleMenu, 'path' | 'component'>>
        if (
          (row.protected && (next.hidden || !next.enabled)) ||
          (row.custom && !next.enabled) ||
          (!row.routeEditable && ('path' in next || 'component' in next))
        )
          return send({ message: 'MENU_PROTECTED', code: 'P0001' }, 403)
        if (next.component !== undefined && !row.viewOptions?.includes(next.component))
          return send({ message: 'INVALID_INPUT', code: 'P0001' }, 400)
        if (
          next.path !== undefined &&
          menus.some(
            (menu) =>
              menu.id !== row.id && (menu.path === next.path || menu.canonicalPath === next.path)
          )
        )
          return send({ message: 'MENU_EXISTS', code: 'P0001' }, 409)
        calls.push({ action: 'save_menu', ...payload })
        Object.assign(row, {
          path: next.path ?? row.path,
          component: next.component ?? row.component,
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
    if (u.pathname.endsWith('/fishing_read') && data.action === 'profile') {
      if (Object.keys(data.payload).length)
        failures.push('Profile read should use session identity')
      return send({ profile: mine })
    }
    if (u.pathname.endsWith('/fishing_write') && data.action === 'update_profile') {
      calls.push({ action: data.action, ...data.payload })
      if (state.conflict)
        return send({ message: 'PHONE_CONFIRMATION_REQUIRED', code: 'P0001' }, 400)
      const { avatar_id, ...changes } = data.payload
      Object.assign(mine, changes)
      if (avatar_id !== undefined)
        mine.avatar = avatar_id ? { id: avatar_id, path: 'portraits/new.png' } : null
      return send(mine)
    }
    if (u.pathname.endsWith('/amap')) {
      if (data.action === 'search') {
        if (data.kind !== 'all') failures.push('Ordinary landmarks missing from POI search')
        if (data.query === '新新')
          return send({
            items: [
              { name: '新新人家', address: '武汉市汉阳区', longitude: 114.201, latitude: 30.54 },
              {
                name: '新新路口',
                address: '武汉市汉阳区',
                longitude: 114.217482,
                latitude: 30.533802
              }
            ],
            hasMore: false
          })
        return send({
          items: [
            {
              name: data.page === 2 ? '南岸水库' : '测试水库',
              address: '杭州市西湖区',
              longitude: 120.14,
              latitude: 30.24
            }
          ],
          hasMore: data.page === 1
        })
      }
      if (data.action === 'region')
        return send(
          data.longitude < 115
            ? { city: '武汉市', district: '汉阳区' }
            : { city: '杭州市', district: '西湖区' }
        )
      if (data.action === 'shoreline') {
        if (data.crs !== 'WGS84') failures.push('Unconverted shoreline point')
        const x = data.longitude,
          y = data.latitude
        return send({
          crs: 'WGS84',
          water: state.noWater
            ? null
            : {
                name: x < 120.1 ? '西湖' : '测试水库',
                distance: 0,
                point: [x, y],
                polygon: [
                  [
                    [x - 0.001, y - 0.001],
                    [x + 0.001, y - 0.001],
                    [x + 0.001, y + 0.001],
                    [x - 0.001, y + 0.001],
                    [x - 0.001, y - 0.001]
                  ]
                ]
              }
        })
      }
      if (data.action === 'water-places') return send({ items: [] })
      failures.push('Unexpected map request ' + data.action)
      return send({}, 400)
    }
    if (u.pathname.endsWith('/fishing_spot_creation_check'))
      return send({ blocked: state.blocked, sources: [] })
    if (u.pathname.endsWith('/fishing_comment_access'))
      return send({ ...all, enabled: state.comments, review: true })
    if (u.pathname.endsWith('/fishing_water_cases')) {
      const shared = {
        id: row.id,
        summary: '桥北水面疑似有违规网具',
        province: '浙江省',
        city: '杭州市',
        district: '西湖区',
        category: 'net',
        status: state.waterStatus,
        revision: 2,
        self: state.waterSelf,
        created_at: row.created_at,
        observed_at: row.created_at
      }
      if (data.action === 'queue') return send({ records: [shared], total: 1 })
      if (data.action === 'decide') {
        calls.push({ action: data.action, ...data.payload })
        if (state.conflict) return send({ code: 'P0001', message: 'REVIEW_CONFLICT' }, 400)
        state.waterStatus = data.payload.decision
        return send({ case: { ...shared, status: state.waterStatus, revision: 3 } })
      }
      return send({}, 400)
    }
    if (
      [
        'create_post',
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
      if (data.action === 'create_post') {
        if (
          !u.pathname.endsWith('/fishing_admin') ||
          navigation.role !== 'owner' ||
          data.payload.section !== 'posts' ||
          data.payload.audience !== 'public'
        )
          return send({ message: 'FORBIDDEN', code: 'P0001' }, 400)
        state.postStatus = 'published'
        return send({ id: data.payload.id, status: state.postStatus })
      }
      if (data.action === 'save_post') {
        if (!u.pathname.endsWith('/fishing_write') || data.payload.audience !== 'private')
          return send({ message: 'INVALID_INPUT', code: 'P0001' }, 400)
        return send({ id: data.payload.id, status: 'published' })
      }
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
        profile: mine,
        comments: state.comments,
        postComments: state.comments && site.posts.enabled,
        spotComments: state.comments && site.spots.enabled,
        pages: [...Object.keys(sections), 'settings'].filter(
          (p) =>
            (navigation.role === 'owner' || !['users', 'settings'].includes(p)) &&
            (state.threadAccess || !['comments', 'discussions'].includes(p))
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
    if (data.action === 'content_form') {
      const thread =
        data.payload.id === threadEntryId ||
        (state.multi && ['comments', 'discussions'].includes(s))
      return send({
        id: data.payload.id,
        section: s,
        kind: thread ? (s === 'comments' ? 'comment' : 'discussion') : row.kind,
        status: thread ? state.threadStatus : s === 'reports' ? 'pending' : 'published',
        token: state.multi ? 'token-' + data.payload.id : 'fresh-content',
        media: thread ? [{ id: threadEntryId, path: 'portraits/reply.png', kind: 'image' }] : [],
        mediaLimit: ['posts', 'spots'].includes(s)
          ? 9
          : ['comments', 'discussions'].includes(s)
            ? 6
            : 0,
        allowVideo: ['posts', 'comments'].includes(s),
        fields: s === 'reports' ? { report_reason: '测试举报问题' } : { body: '测试评论内容' }
      })
    }
    if (data.action === 'edit_content' || data.action === 'delete_content') {
      calls.push({ action: data.action, ...data.payload })
      if (state.multi) {
        if (
          state.conflictId === data.payload.id ||
          data.payload.token !== 'token-' + data.payload.id
        )
          return send({ message: 'REVIEW_CONFLICT', code: 'P0001' }, 400)
        state.removed.add(data.payload.id)
      }
      return state.conflict
        ? send({ message: 'REVIEW_CONFLICT', code: 'P0001' }, 400)
        : send({ ok: true })
    }
    if (data.action === 'list') {
      const thread = (s === 'comments' || s === 'discussions') && data.payload.topic
      if (thread) {
        threadQueries.push({ section: s, topic: thread })
        if (!state.threadAccess) return send({ message: 'FORBIDDEN' }, 403)
        if (thread !== (s === 'comments' ? 'post:' : 'spot:') + row.id)
          return send({ message: 'INVALID_INPUT' }, 400)
      }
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
          ...(!state.deleted ? [{ ...target, contact }] : []),
          {
            ...target,
            id: who,
            title: actor.nickname,
            handle: actor.handle,
            avatar_path: actor.avatar.path,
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
        ].filter(
          (record) =>
            !data.payload.keyword ||
            record.handle === data.payload.keyword ||
            (record.id === row.id &&
              [contact.email, contact.phone.slice(-11)].includes(data.payload.keyword))
        )
        return send({ current: 1, size: 20, total: records.length, records })
      }
      if (state.mixedWaters && s === 'spots') {
        const records = [
          {
            ...row,
            kind: 'lead',
            title: '北岸线索',
            author: '',
            handle: '',
            id: '["杭州市", "北岸线索"]',
            water: {
              city: '杭州市',
              water_type: '自然水域',
              source_name: '测试来源',
              target: 'lead:杭州市|北岸线索',
              rank: 1,
              rank_likes: 4,
              likes: 4,
              frame_key: frameKey,
              distance_m: data.payload.origin ? 1300 : null
            }
          },
          {
            ...row,
            kind: 'spot',
            title: '湖边钓位',
            media: [
              { kind: 'image', path: 'portraits/cover.png' },
              { kind: 'image', path: 'portraits/second.png' }
            ],
            water: {
              city: '杭州市',
              water_type: '自然水域',
              fishing_status: 'allowed',
              target: 'spot:' + row.id,
              rank: 2,
              rank_likes: 2,
              likes: 2,
              distance_m: data.payload.origin ? 1200 : null
            }
          },
          { ...row, id: 'z1', kind: 'zone', title: '东岸禁钓提醒' }
        ].filter(
          (record) =>
            (!data.payload.kind || data.payload.kind === record.kind) &&
            (record.kind !== 'lead' || data.payload.include_leads) &&
            (record.kind !== 'zone' || data.payload.include_related)
        )
        return send({ current: 1, size: 20, records, total: records.length })
      }
      if (state.mixedReports && s === 'reports') {
        const records = [{ ...row, state: 'pending', kind: 'comment' }]
        if (data.payload.include_water)
          return send({
            current: 1,
            size: 20,
            total: 2,
            records: [
              ...records,
              {
                ...row,
                id: 'w1',
                kind: 'water_case',
                state: 'pending',
                title: '桥北水面上报',
                water_case: {
                  id: 'w1',
                  summary: '桥北水面上报',
                  status: 'pending',
                  self: false,
                  category: 'net',
                  revision: 1,
                  city: '杭州市',
                  created_at: row.created_at
                }
              }
            ]
          })
        return send({ current: 1, size: 20, total: 1, records })
      }
      if (state.offline) return send({ code: 'P0001', message: 'unavailable' }, 400)
      const status: Record<string, string> = {
        posts: state.postStatus,
        users: 'member',
        settings: state.comments ? 'enabled' : 'disabled',
        reports: 'pending',
        updates: 'pending'
      }
      if (state.multi) {
        const records = [thread ? threadEntryId : row.id, '00000000-0000-4000-8000-000000000009']
          .filter((id) => !state.removed.has(id))
          .map((id, index) => ({
            ...row,
            id,
            revision: 2,
            title: row.title + ' ' + (index + 1),
            author_avatar_path: 'portraits/mod.png',
            state: thread ? state.threadStatus : status[s] || 'published',
            kind: thread ? (s === 'comments' ? 'comment' : 'discussion') : row.kind,
            topic: 'post:' + row.id,
            comments: 5,
            body: thread ? threadText + ' ' + (index + 1) : undefined,
            own: state.authored && index === 1
          }))
        return send({ current: 1, size: 20, records, total: records.length })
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
                id: thread ? threadEntryId : row.id,
                kind: thread ? (s === 'comments' ? 'comment' : 'discussion') : row.kind,
                state: thread ? state.threadStatus : status[s] || 'published',
                review_phase: thread ? state.reviewPhase : undefined,
                own: state.authored,
                author_avatar_path: s === 'reports' ? null : 'portraits/mod.png',
                body: thread ? threadText : undefined,
                media:
                  thread && (!state.reviewPhase || state.showMedia)
                    ? [{ id: threadEntryId, path: 'portraits/reply.png', kind: 'image' }]
                    : [],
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
                title: thread ? threadText : row.title
              }
            ]
      })
    }
    if (data.action === 'item') {
      if (state.mixedWaters && s === 'leads')
        return send({
          ...item,
          id: data.payload.id,
          type: 'lead',
          title: '北岸线索',
          water: { frame_key: frameKey, distance_m: data.payload.origin ? 1300 : null }
        })
      if (data.payload.id === threadEntryId)
        return send({
          ...item,
          id: threadEntryId,
          type: s === 'comments' ? 'comment' : 'discussion',
          title: threadText,
          body: threadText,
          status: state.threadStatus,
          review_phase: state.reviewPhase,
          media: state.showMedia
            ? [{ id: threadEntryId, path: 'portraits/reply.png', kind: 'image' }]
            : [],
          review_reason:
            state.threadStatus !== 'pending' || state.reviewPhase === 'automatic'
              ? ''
              : state.showMedia
                ? '包含图片或视频，请人工审核'
                : '内容可能违规，请人工复核',
          token: 'fresh-thread'
        })
      if (s === 'users')
        return send({
          ...item,
          contact,
          type: 'profile',
          details: { 社区动态: 12, 共享钓位: 0 },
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
          content: {
            ...item,
            status: state.reportedStatus,
            media: [{ id: row.id, path: 'portraits/post.png', kind: 'image' }]
          },
          needs_other_reviewer: state.selfReport,
          content_revision: 2,
          can_hide: state.reportedStatus === 'published',
          can_confirm_hidden: state.reportedStatus === 'hidden',
          changed: true
        })
      const status: Record<string, string> = {
        posts: state.postStatus,
        users: 'member',
        settings: state.comments ? 'enabled' : 'disabled',
        updates: 'pending'
      }
      return send({
        ...item,
        id: data.payload.id,
        author: s === 'posts' && state.authored ? actor : item.author,
        review_reason:
          s === 'posts' && state.postStatus === 'pending' ? '包含图片或视频，请人工审核' : '',
        status: status[s] || 'published',
        media: state.showMedia
          ? [
              { kind: 'image', path: 'portraits/post.png', id: row.id },
              { kind: 'video', path: 'fixture/demo.mp4', id: who }
            ]
          : [],
        token: 'fresh',
        current: s === 'updates' ? item : undefined
      })
    }
    if (['decide', 'proposal_decide', 'change'].includes(data.action)) {
      calls.push(data.payload)
      if (data.action === 'decide' && data.payload.type === 'post' && !state.conflict) {
        if (state.authored) return send({ message: 'SELF_REVIEW', code: 'P0001' }, 400)
        state.postStatus = data.payload.decision
      }
      if (data.payload.id === threadEntryId && !state.conflict)
        state.threadStatus = data.payload.decision
      if (s === 'settings' && !state.conflict) state.comments = data.payload.decision === 'enable'
      if (s === 'users' && !state.conflict) {
        if (data.payload.decision === 'reset_password') {
          if (state.resetReceiptOnly) return send({ ok: true })
          if (data.payload.password_mode === 'custom')
            return send({ ok: true, password_mode: 'custom' })
          return send({ ok: true, password: mockResetPassword })
        }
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
  return { events, failures, calls, state, menus, navigation, threadQueries }
}
async function login(page: Page, identifier = email, screenshot = false, startPath = '/') {
  await page.goto(startPath)
  if (screenshot) {
    await expect(page.getByPlaceholder('请输入密码')).toBeVisible()
    await page.screenshot({ path: '.artifacts/login.png', animations: 'disabled' })
  }
  await page.getByPlaceholder('请输入手机号、钓友号或已验证邮箱').fill(identifier)
  await page
    .getByPlaceholder('请输入密码')
    .fill(/^1\d{10}$/.test(identifier) ? '123456' : 'fixture-only')
  await page.getByRole('button', { name: '登录', exact: true }).click()
}
function querySelect(page: Page, label: string) {
  return page
    .locator('.art-search-bar:visible .el-form-item')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('.el-select')
}
async function chooseFilter(page: Page, label: string, value: string) {
  await querySelect(page, label).click()
  await page.getByRole('option', { name: value, exact: true }).click()
}
async function clearFilter(page: Page, label: string) {
  const select = querySelect(page, label)
  await select.hover()
  await select.locator('.el-select__clear').click()
  await expect(querySelect(page, label)).toContainText('请选择')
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
  await mapFixture(page)
  await login(page, email, true)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.screenshot({ path: '.artifacts/overview.png' })
  for (const [key, s] of Object.entries(sections)) {
    await page.goto('/#' + sectionPath(key))
    await expect(
      page.getByText((key === 'leads' ? sections.spots : s).description, { exact: true })
    ).toBeVisible()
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
    // The member profile groups two related values per row. Content evidence stays single-column.
    await expect(
      drawer.locator('.el-descriptions').last().locator('tbody > tr').first().locator('td')
    ).toHaveCount(key === 'users' ? 4 : 2)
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
      await drawer.getByText('举报成立，隐藏内容', { exact: true }).click()
      await drawer.getByText('图片 1', { exact: true }).click()
      await drawer.locator('textarea').fill('已核实位置失效')
      await drawer.getByRole('button', { name: '举报成立，隐藏内容' }).click()
      await expect.poll(() => calls.length).toBe(1)
      expect(calls[0]).toMatchObject({
        decision: 'hide',
        revision: 2,
        content_revision: 2,
        blocked_images: [expect.any(String)]
      })
    } else await page.keyboard.press('Escape')
    await expect(drawer).not.toBeVisible()
  }
  expect(failures).toEqual([])
})
test('sidebar navigation keeps URL, active tab, breadcrumb and page in sync after revisiting spots', async ({
  page
}) => {
  const { failures, state } = await intercept(page)
  state.mixedWaters = true
  await mapFixture(page)
  await openMenuFixture(page, '/#/waters/spots')
  const spots = page.getByText('北岸线索', { exact: true }).first()
  await expect(spots).toBeVisible()
  await dismissGuide(page)
  const tabs = page.getByRole('tablist', { name: '已打开页面' })
  const sidebar = page.locator('.sidebar-menu')
  const breadcrumb = page.locator('.art-breadcrumb [aria-current="page"]')
  await page.getByRole('button', { name: '打开用户菜单' }).click()
  await page.locator('.user-menu-popover').getByRole('link', { name: '个人中心' }).click()
  await expect(page.getByRole('button', { name: '编辑资料' })).toBeVisible()
  await expect(page.locator('.art-breadcrumb__item')).toHaveCount(1)
  await tabs.getByText('钓位管理', { exact: true }).click()
  await expect(spots).toBeVisible()
  // In dev the lazy menu can still import the router under a previous Vite timestamp.
  if (await page.locator('script[src="/@vite/client"]').count()) {
    const sameRouter = await page.evaluate(async () => {
      const moduleUrl = performance
        .getEntriesByType('resource')
        .find(({ name }) => new URL(name).pathname === '/src/router/index.ts')?.name
      if (!moduleUrl) return false
      const old = new URL(moduleUrl)
      old.searchParams.set('t', '1700000000000')
      return (await import(moduleUrl)).router === (await import(old.href)).router
    })
    expect(sameRouter).toBe(true)
  }
  await sidebar.getByText('管理与安全', { exact: true }).click()
  await sidebar.getByText('角色管理', { exact: true }).click()
  await expect(page).toHaveURL(/#\/system\/roles$/)
  await expect(tabs.getByRole('tab', { selected: true })).toContainText('角色管理')
  await expect(breadcrumb).toHaveText('角色管理')
  await expect(page.getByRole('heading', { name: '角色管理', exact: true })).toBeVisible()
  await expect(spots).not.toBeVisible()
  await page.goBack()
  await expect(spots).toBeVisible()
  await expect(breadcrumb).toHaveText('钓位管理')
  await page.goForward()
  await expect(page.getByRole('heading', { name: '角色管理', exact: true })).toBeVisible()
  expect(failures).toEqual([])
})

test('personal center opens in the avatar menu and updates only my own edited fields', async ({
  page
}) => {
  const { calls, state, events, failures } = await intercept(page)
  await openMenuFixture(page, '/#/overview')
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await dismissGuide(page)
  const trigger = page.getByRole('button', { name: '打开用户菜单' })
  const menu = page.locator('.user-menu-popover:visible')
  await trigger.click()
  const link = menu.getByRole('link', { name: '个人中心' })
  await expect(link).toBeVisible()
  await page.screenshot({ path: '.artifacts/profile-menu.png', animations: 'disabled' })
  await link.click()
  await expect(page).toHaveURL(/#\/system\/user-center$/)
  const edit = page.getByRole('button', { name: '编辑资料' })
  const save = page.getByRole('button', { name: '保存资料' })
  const nick = page.getByPlaceholder('请输入钓友昵称')
  await expect(nick).toHaveValue(actor.nickname)
  await expect(nick).toBeDisabled()
  await edit.click()
  await nick.fill('不保存')
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(nick).toHaveValue(actor.nickname)
  await edit.click()
  await expect(page.getByText('杭州市', { exact: true }).first()).toBeVisible()
  const avatar = page.getByRole('region', { name: '个人头像' })
  await expect(avatar).toBeVisible()
  await expect(avatar).not.toContainText('0/1')
  await page.screenshot({ path: '.artifacts/fishing-profile.png', animations: 'disabled' })
  await nick.fill('   ')
  await save.click()
  const required = page.getByText('请填写昵称', { exact: true })
  await expect(required).toBeVisible()
  expect(calls).toEqual([])
  await nick.fill('  西湖钓友  ')
  await expect(required).toBeHidden()
  await avatar.locator('input[type="file"]').setInputFiles(picture)
  await expect(avatar.locator('img[src^="blob:"]')).toBeVisible()
  await expect(avatar).not.toContainText('1/1')
  state.conflict = true
  await save.click()
  await expect(page.getByText('请先在移动端完成手机号验证。')).toBeVisible()
  await expect(nick).toBeEditable()
  state.conflict = false
  await save.click()
  await expect(nick).toBeDisabled()
  await expect(nick).toHaveValue('西湖钓友')
  await expect.poll(() => events.some((url) => url.endsWith('/portraits/new.png'))).toBe(true)
  expect(events.filter((url) => url.endsWith('/media-upload'))).toHaveLength(1)
  expect(calls.at(-1)).toEqual({
    action: 'update_profile',
    nickname: '西湖钓友',
    avatar_id: row.id
  })
  await trigger.click()
  await expect(menu.getByText('西湖钓友', { exact: true })).toBeVisible()
  await page.reload()
  await expect(nick).toHaveValue('西湖钓友')
  await edit.click()
  await page.getByRole('button', { name: '移除当前头像' }).click()
  await save.click()
  await expect(edit).toBeVisible()
  expect(calls.at(-1)).toEqual({ action: 'update_profile', avatar_id: null })
  await page.getByRole('tab', { name: '账号与安全' }).click()
  await expect(page.getByPlaceholder('请输入自己的邮箱地址')).toBeVisible()
  expect(failures).toEqual([])
})
test('personal center lets a member update their profile without management access', async ({
  page
}) => {
  const { calls, events, failures } = await intercept(page, 'member')
  await openMenuFixture(page, '/#/auth/account')
  await page.getByRole('button', { name: '个人中心' }).click()
  await page.getByRole('button', { name: '编辑资料' }).click()
  const center = page.locator('.user-center')
  await center.locator('.art-cascader').click()
  const region = page.locator('.art-cascader-popper:visible')
  await region.getByText('浙江省', { exact: true }).click()
  await region.getByText('宁波市', { exact: true }).click()
  await center.locator('.el-select').click()
  await page.getByRole('option', { name: '路亚', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.getByPlaceholder('请输入个人简介').fill('喜欢野钓')
  await page.getByRole('button', { name: '保存资料' }).click()
  await expect(page.getByRole('button', { name: '编辑资料' })).toBeVisible()
  expect(calls).toEqual([
    { action: 'update_profile', bio: '喜欢野钓', city: '宁波市', method: '台钓、路亚' }
  ])
  await page.getByRole('button', { name: '返回账号与安全' }).click()
  await expect(page.getByText(/未开通管理权限/)).toBeVisible()
  expect(events.some((path) => path.endsWith('/fishing_admin'))).toBe(false)
  expect(failures).toEqual([])
})
test('ordinary phone account stays in account security and can start binding', async ({ page }) => {
  const { events, failures } = await intercept(page, 'member')
  await login(page, '13800000000')
  await expect(page.getByText(/未开通管理权限/)).toBeVisible()
  const emailField = page.getByPlaceholder('请输入自己的邮箱地址')
  await emailField.fill('invalid')
  await emailField.press('Enter')
  await expect(page.getByText('请输入有效的邮箱地址。', { exact: true })).toBeVisible()
  await emailField.fill(email)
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
      await toggle('钓友圈评论 · 回复评论').click()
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
  const add = page.getByRole('button', { name: '新增选项', exact: true })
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
  const type = page.locator('.dict-type-tree__node').filter({ hasText: 'fishingMethod' })
  await type.hover()
  await expect(type.locator('.dict-type-tree__actions')).toHaveCount(0)
  await expect(first.getByRole('button', { name: '编辑' })).toHaveCount(0)
  await page.goto('/#/system/menus')
  const menuRow = page.getByRole('row').filter({ hasText: '/overview' }).first()
  await expect(menuRow.getByRole('button', { name: '查看工作台' })).toBeVisible()
  await expect(menuRow.getByRole('button', { name: '编辑工作台' })).toHaveCount(0)
  await expect(menuRow.getByRole('button', { name: '更多操作' })).toHaveCount(0)
  expect(calls).toEqual([])
  expect(failures).toEqual([])
})

test('site owner confirms one password reset, sees the secret once and cannot retrieve it', async ({
  page
}) => {
  const { calls, failures, state } = await intercept(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/system/users')
  const target = page.locator('.el-table__row').filter({ hasText: row.handle }).first()
  const dialog = page.locator('.art-dialog:visible').last()
  const reset = dialog.getByRole('button', { name: '确认重置' })
  const reason = dialog.getByPlaceholder('请填写操作原因，将记入操作记录')
  const secret = page.getByText(mockResetPassword, { exact: true })
  const open = async () => {
    await target.getByRole('button', { name: '更多操作' }).hover()
    await page.getByRole('menuitem', { name: '重置密码', exact: true }).click()
    await expect(dialog).toContainText(contact.phone.slice(-11))
    await expect(dialog).toContainText('新密码仅显示一次')
    await expect(reset).toBeDisabled()
    await expect(secret).toHaveCount(0)
  }
  await open()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  expect(calls).toHaveLength(0)
  await open()
  await reason.fill('本人已核实账号归属')
  await reset.click()
  await expect(secret).toBeVisible()
  await expect(reset).toHaveCount(0)
  await expect(reason).toHaveCount(0)
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({
    section: 'users',
    id: row.id,
    token: 'fresh',
    decision: 'reset_password',
    password_mode: 'random',
    reason: '本人已核实账号归属'
  })
  expect(calls[0]).not.toHaveProperty('password')
  expect(calls[0]).not.toHaveProperty('new_password')
  expect(
    await page.evaluate(
      (secret) =>
        [localStorage, sessionStorage].some((storage) => JSON.stringify(storage).includes(secret)),
      mockResetPassword
    )
  ).toBe(false)
  await dialog.getByRole('button', { name: '我已保存，关闭' }).click()
  await expect(secret).toHaveCount(0)
  await expect(dialog).not.toBeVisible()
  state.resetReceiptOnly = true
  await open()
  await reason.fill('请求重试')
  await reset.click()
  await expect(dialog).toContainText('无法再次查看密码')
  await expect(secret).toHaveCount(0)
  await expect(reset).toBeDisabled()
  expect(failures).toEqual([])
})

test('site owner specifies matching passwords without retaining or echoing the input', async ({
  page
}) => {
  const { calls, failures } = await intercept(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/system/users')
  const target = page.locator('.el-table__row').filter({ hasText: row.handle }).first()
  const dialog = page.locator('.art-dialog:visible').last()
  const reset = dialog.getByRole('button', { name: '确认重置' })
  const reason = dialog.getByPlaceholder('请填写操作原因，将记入操作记录')
  const custom = dialog.getByText('指定密码', { exact: true })
  const first = dialog.getByPlaceholder('至少 6 位，可用纯数字')
  const repeat = dialog.getByPlaceholder('再次输入新密码')
  const open = async () => {
    await target.getByRole('button', { name: '更多操作' }).hover()
    await page.getByRole('menuitem', { name: '重置密码', exact: true }).click()
    await expect(custom).toBeVisible()
    await expect(first).toHaveCount(0)
    await custom.click()
    await expect(first).toHaveValue('')
    await expect(repeat).toHaveValue('')
  }
  await open()
  await expect(first).toHaveAttribute('type', 'password')
  await expect(repeat).toHaveAttribute('autocomplete', 'new-password')
  await reason.fill('核对本人申请')
  await first.fill('12345')
  await expect(dialog.getByText('密码至少需要 6 位')).toBeVisible()
  await expect(reset).toBeDisabled()
  await first.fill('a1' + '钓'.repeat(24))
  await expect(dialog.getByText(/密码过长/)).toBeVisible()
  const synthetic = '123456'
  await first.fill(synthetic)
  await repeat.fill(synthetic.slice(0, -1))
  await expect(dialog.getByText('两次输入的密码不一致')).toBeVisible()
  await expect(reset).toBeDisabled()
  await repeat.fill(synthetic)
  await expect(reset).toBeEnabled()
  await dialog.getByText('随机密码', { exact: true }).click()
  await expect(first).toHaveCount(0)
  await custom.click()
  await expect(first).toHaveValue('')
  await expect(repeat).toHaveValue('')
  await expect(reset).toBeDisabled()
  await first.fill(synthetic)
  await repeat.fill(synthetic)
  await reason.fill('申请 ' + synthetic)
  await expect(dialog.getByText(/请移除其中的新密码/)).toBeVisible()
  await expect(reset).toBeDisabled()
  await reason.fill('已向本人核实')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(reset).toBeInViewport()
  await dialog.screenshot({ path: '.artifacts/users-specify-password.png', animations: 'disabled' })
  await reset.click()
  await expect(page.getByText('指定密码已生效，原登录会话已撤销')).toBeVisible()
  await expect(dialog).not.toBeVisible()
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({
    section: 'users',
    id: row.id,
    decision: 'reset_password',
    password_mode: 'custom',
    new_password: synthetic,
    reason: '已向本人核实'
  })
  expect(calls[0]).not.toHaveProperty('confirmPassword')
  expect(calls[0]).not.toHaveProperty('confirmation')
  await expect(page.getByText(synthetic, { exact: true })).toHaveCount(0)
  expect(
    await page.evaluate(
      (value) =>
        [localStorage, sessionStorage].some((storage) =>
          Object.values(storage).some(
            (entry) => entry === value || entry.includes(JSON.stringify(value))
          )
        ),
      synthetic
    )
  ).toBe(false)
  await page.setViewportSize({ width: 1440, height: 900 })
  await open()
  await expect(reason).toHaveValue('')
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
  const portrait = current.locator('.el-avatar img')
  await expect(portrait).toHaveAttribute('src', /portraits\/owner\.png/)
  await expect(portrait).toBeVisible()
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
    if (name === '恢复账号')
      await expect(page.getByRole('menuitem', { name: '重置密码' })).toHaveCount(0)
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
    await expect(page.getByText(sections[section].description, { exact: true })).toBeVisible()
    const record = page.locator('.el-table__row:visible').first()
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

test('owner sees login contacts first, looks up each and reads account details', async ({
  page
}) => {
  const { calls, failures } = await intercept(page)
  await openMenuFixture(page, '/#/system/users')
  const field = page.getByPlaceholder('完整手机号、邮箱或昵称')
  const target = page.getByRole('row').filter({ hasText: row.handle })
  const columns = page.getByRole('columnheader')
  await expect(columns.nth(1)).toHaveText('钓友')
  await expect(columns.nth(2)).toHaveText('手机号')
  await expect(columns.nth(3)).toHaveText('邮箱')
  await expect(target.getByText('13900000000', { exact: true })).toBeVisible()
  await expect(target.getByText(contact.email)).toBeVisible()
  await expect(target.getByText('已验证', { exact: true })).toBeVisible()
  await expect(target.getByText('未验证', { exact: true })).toBeVisible()
  await dismissGuide(page)
  await page.screenshot({ path: '.artifacts/users-contacts.png', animations: 'disabled' })
  for (const keyword of [contact.email, '13900000000']) {
    await field.fill(keyword)
    const wait = page.waitForRequest(
      (r) =>
        r.url().endsWith('/fishing_admin') &&
        r.method() === 'POST' &&
        r.postDataJSON().payload?.keyword === keyword
    )
    await page
      .getByRole('button', { name: /查\s*询/ })
      .first()
      .click()
    await wait
    await expect(target).toBeVisible()
  }
  await target.getByRole('button', { name: '查看', exact: true }).click()
  const drawer = page.locator('.el-drawer:visible')
  await expect(drawer.getByText('13900000000', { exact: true })).toBeVisible()
  await expect(drawer.getByText(contact.email)).toBeVisible()
  await expect(drawer.getByText('周末钓鱼')).toBeVisible()
  await expect(drawer.getByText('12', { exact: true })).toBeVisible()
  await expect(drawer.getByText('0', { exact: true })).toBeVisible()
  await expect(drawer.getByText('最近登录')).toBeVisible()
  await page.screenshot({ path: '.artifacts/users-contact-detail.png', animations: 'disabled' })
  expect(calls).toHaveLength(0)
  expect(failures).toEqual([])
})

async function checkEmptyDecision(panel: Locator, prompt: string) {
  const error = panel.locator('.el-form-item__error')
  await expect(error).toHaveCount(0)
  await panel.locator('.el-select').click()
  await panel.locator('textarea').click()
  await expect(error).toHaveText(prompt)
  await panel.locator('textarea').fill('   ')
  await panel.locator('textarea').blur()
  await expect(error).toHaveText([prompt, '请填写处理说明'])
  await expect(panel).not.toContainText(/is required/i)
  await expect(panel.getByRole('button', { name: '提交决定' })).toBeDisabled()
}

test('owner can search users, explain grants and limit one account independently', async ({
  page
}) => {
  const { calls, failures } = await intercept(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/system/users')
  const field = page.getByPlaceholder('完整手机号、邮箱或昵称')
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
    await checkEmptyDecision(drawer, '请选择处理方式')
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
  const identity = page.locator('.art-dialog:visible .user-info-cell')
  await expect(identity.getByText(row.author, { exact: true })).toBeVisible()
  await expect(identity.getByText('@' + row.handle, { exact: true })).toBeVisible()
  await expect(identity.locator('.el-avatar img')).toHaveAttribute('src', /portraits\/mod\.png/)
  const change = (name: string) => switchControl(page, name).click()
  await change('钓友圈评论 · 发表评论')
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
  await expect(page.getByPlaceholder('完整手机号、邮箱或昵称')).toHaveValue(row.handle)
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

test('water distances use the browser without the map SDK and both photo sources preview', async ({
  page,
  context
}) => {
  const { state, failures } = await intercept(page)
  state.mixedWaters = true
  await context.setGeolocation({ longitude: 120, latitude: 30, accuracy: 25 })
  await context.grantPermissions(['geolocation'])
  const located = page.waitForRequest(
    (req) =>
      req.url().endsWith('/fishing_admin') &&
      req.method() === 'POST' &&
      req.postDataJSON().action === 'list' &&
      !!req.postDataJSON().payload.origin
  )
  await openMenuFixture(page, '/#/waters/spots')
  const origin = (await located).postDataJSON().payload.origin
  expect(origin).toMatchObject({ crs: 'GCJ-02', city: '杭州市' })
  expect(origin.longitude).toBeCloseTo(120.00466, 4)
  expect(origin.latitude).toBeCloseTo(29.99753, 4)
  const rows = page.locator('tr.el-table__row:visible')
  await expect(rows.first()).toContainText('约 1.3 公里')
  await expect(rows.nth(1)).toContainText('约 1.2 公里')
  const lead = rows.first().getByRole('button', { name: '预览北岸线索的图片，共1张' })
  const spot = rows.nth(1).getByRole('button', { name: '预览湖边钓位的图片，共2张' })
  await expect(lead.locator('img')).toHaveAttribute(
    'src',
    /public\/fishing-catch-frames\/[a-f0-9]{64}\.jpg$/
  )
  await expect(spot.locator('img')).toHaveAttribute(
    'src',
    /sign\/fishing-media\/portraits\/cover.png/
  )
  await expect(rows.last().getByRole('button', { name: /预览/ })).toHaveCount(0)
  await dismissGuide(page)
  await expect(page.locator('tr.el-table__row').first().getByText('已发布')).toBeVisible()
  await expect
    .poll(() => lead.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0)
  await page.screenshot({ path: '.artifacts/spot-photos.png', animations: 'disabled' })
  await spot.press('Enter')
  await page.locator('.el-image-viewer__next').click()
  await expect(page.locator('.el-image-viewer__img:visible')).toHaveAttribute('src', /second.png/)
  await page.locator('.el-image-viewer__close').click()
  await expect(spot).toBeFocused()
  await lead.click()
  await expect(page.locator('.el-image-viewer__img:visible')).toHaveAttribute(
    'src',
    /fishing-catch-frames/
  )
  await page.locator('.el-image-viewer__close').click()
  await expect(page.locator('.el-table__row .is-checked')).toHaveCount(0)
  await switchControl(page, '进入专注模式').click()
  await expect(spot).toBeVisible()
  await page.getByRole('button', { name: '退出专注' }).click()
  await expect(page.locator('.art-search-bar:visible')).toBeVisible()
  expect(failures).toEqual([])
})

test('water distances allow a named reference on denial and recover on retry', async ({ page }) => {
  const { state, failures } = await intercept(page)
  state.mixedWaters = true
  await mapFixture(page, 'denied')
  await openMenuFixture(page, '/#/waters/spots')
  await dismissGuide(page)
  await expect(page.getByText(/定位权限未开启/)).toBeVisible()
  const reference = page.getByRole('combobox', { name: '距离参考点' })
  await expect(page.getByText('约 1.3 公里', { exact: true })).toHaveCount(0)
  const requested = page.waitForRequest(
    (req) =>
      req.url().endsWith('/fishing_admin') &&
      req.method() === 'POST' &&
      req.postDataJSON().payload?.origin?.source === 'search'
  )
  await reference.fill('新新')
  await page.getByRole('option', { name: /新新路口/ }).click()
  expect((await requested).postDataJSON().payload.origin).toEqual({
    source: 'search',
    longitude: 114.217482,
    latitude: 30.533802,
    crs: 'GCJ-02'
  })
  await expect(page.getByText('距参考点', { exact: true })).toBeVisible()
  await expect(page.getByText('约 1.3 公里', { exact: true })).toBeVisible()
  await dismissGuide(page)
  await page.screenshot({ path: '.artifacts/spot-reference.png', animations: 'disabled' })
  await page.evaluate(() => {
    navigator.geolocation.getCurrentPosition = (success) =>
      success({
        coords: { longitude: 120, latitude: 30, accuracy: 10 }
      } as GeolocationPosition)
  })
  await page.getByRole('button', { name: '使用我的位置' }).click()
  await expect(page.getByText('距我', { exact: true })).toBeVisible()
  await expect(reference).toHaveCount(0)
  await expect(page.getByText('约 1.3 公里', { exact: true })).toBeVisible()
  expect(failures).toEqual([])
})

test('water scope and type default to all, clear separately and keep secondary filters folded', async ({
  page
}) => {
  const { state, failures } = await intercept(page)
  state.mixedWaters = true
  await mapFixture(page, 'denied')
  await page.setViewportSize({ width: 1920, height: 1000 })
  await openMenuFixture(page, '/#/waters/spots')
  await dismissGuide(page)
  const rows = page.locator('tr.el-table__row:visible')
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('北岸线索')
  await expect(rows.first()).toContainText('测试来源')
  const scope = page.getByTestId('water-scope')
  await expect(scope.getByText('钓位列表')).toBeVisible()
  await expect(scope.locator('.is-selected')).toHaveCount(0)
  const queryBar = page.locator('.art-search-bar:visible')
  await expect
    .poll(
      async () =>
        (await queryBar.boundingBox())!.y -
        (await scope.boundingBox())!.y -
        (await scope.boundingBox())!.height
    )
    .toBeGreaterThanOrEqual(8)
  await page.screenshot({ path: '.artifacts/spot-segment.png', animations: 'disabled' })
  await expect(querySelect(page, '钓位类型')).toContainText('请选择')
  for (const label of ['水域', '垂钓状态']) await expect(querySelect(page, label)).not.toBeVisible()
  await page
    .locator('.art-search-bar:visible')
    .screenshot({ path: '.artifacts/spot-collapsed.png' })
  await page.locator('.art-search-bar:visible').getByText('展开').click()
  await expect(querySelect(page, '水域')).toBeVisible()
  await expect(querySelect(page, '垂钓状态')).toBeVisible()
  await page.locator('.art-search-bar:visible').getByText('收起').click()
  await scope.getByText('钓位列表').click()
  await expect(rows).toHaveCount(2)
  await chooseFilter(page, '钓位类型', '钓位线索')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('北岸线索')
  await rows.first().locator('.el-checkbox').click()
  const bar = page.locator('.art-table-query__selection-bar:visible')
  await expect(bar.getByText('批量撤下线索')).toBeVisible()
  await expect(bar.getByText('批量隐藏')).toHaveCount(0)
  const request = page.waitForRequest(
    (req) =>
      req.url().endsWith('/fishing_admin') &&
      req.method() === 'POST' &&
      req.postDataJSON().action === 'item'
  )
  await rows.first().getByRole('button', { name: '查看', exact: true }).click()
  expect((await request).postDataJSON().payload.section).toBe('leads')
  await expect(page.locator('.el-drawer:visible')).toBeVisible()
  await expect(
    page.locator('.el-drawer:visible').getByRole('button', { name: '预览图片 1' })
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await clearFilter(page, '钓位类型')
  await expect(bar).toHaveCount(0)
  await expect(rows).toHaveCount(2)
  await scope.getByRole('button', { name: '清除管理内容' }).click()
  await expect(rows).toHaveCount(3)
  await chooseFilter(page, '钓位类型', '共享钓位')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('湖边钓位')
  await page
    .getByRole('button', { name: /重\s*置/ })
    .first()
    .click()
  await expect(rows).toHaveCount(3)
  await scope.getByText('禁钓提醒').click()
  await expect(page).toHaveURL(/tab=zones/)
  await expect(scope.locator('.is-selected')).toContainText('禁钓提醒')
  await page
    .getByRole('button', { name: /重\s*置/ })
    .first()
    .click()
  await expect(rows).toHaveCount(3)
  expect(failures).toEqual([])
})
test('report classification clears to both queues and independent moderators can dismiss', async ({
  page
}) => {
  const { state, failures, calls } = await intercept(page)
  state.mixedReports = true
  await openMenuFixture(page, '/#/community/reports')
  await dismissGuide(page)
  const rows = page.locator('tr.el-table__row:visible')
  await expect(rows).toHaveCount(2)
  await expect(rows.last()).toContainText('桥北水面上报')
  await rows.last().getByRole('button', { name: '查看并处理' }).click()
  const drawer = page.locator('.el-drawer:visible').last()
  await expect(drawer.getByText('疑似违规网捕')).toBeVisible()
  await page.keyboard.press('Escape')
  await chooseFilter(page, '举报分类', '社区举报')
  await expect(rows).toHaveCount(1)
  await clearFilter(page, '举报分类')
  await expect(rows).toHaveCount(2)
  const process = rows.first().getByRole('button', { name: '处理举报' })
  state.selfReport = true
  await process.click()
  await expect(drawer.getByText(/为避免自审/)).toBeVisible()
  await expect(drawer.getByRole('radio', { name: '驳回举报并保留内容' })).toBeDisabled()
  await expect(drawer.locator('textarea')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(drawer).not.toBeVisible()
  state.selfReport = false
  state.reportedStatus = 'hidden'
  await process.click()
  await expect(drawer.getByText(/内容已隐藏。确认/)).toBeVisible()
  await expect(drawer.getByRole('radio', { name: '举报成立，维持隐藏' })).toBeEnabled()
  await expect(drawer.getByRole('radio', { name: '驳回举报' })).toBeEnabled()
  await drawer.getByRole('button', { name: '取消' }).click()
  await expect(drawer).not.toBeVisible()
  state.reportedStatus = 'published'
  await process.click()
  const alert = drawer.getByText('内容已在举报后更新，请按当前版本复核。')
  await expect(alert).toBeVisible()
  await expect
    .poll(async () => {
      const box = await drawer.locator('.el-descriptions').first().boundingBox()
      return (await alert.boundingBox())!.y - box!.y - box!.height
    })
    .toBeGreaterThanOrEqual(10)
  await expect(drawer.getByRole('radio', { name: '举报成立，隐藏内容' })).toBeEnabled()
  await drawer.getByText('举报成立，隐藏内容', { exact: true }).click()
  await drawer.getByText('图片 1', { exact: true }).click()
  await expect(drawer.getByRole('checkbox', { name: '图片 1' })).toBeChecked()
  await drawer.getByText('驳回举报并保留内容', { exact: true }).click()
  await expect(drawer.getByRole('checkbox')).toHaveCount(0)
  await drawer.locator('textarea').fill('核实后未发现违规')
  await drawer.getByRole('button', { name: '驳回举报并保留内容' }).click()
  await expect.poll(() => calls.length).toBe(1)
  expect(calls[0]).not.toHaveProperty('blocked_images')
  expect(calls[0]).toMatchObject({
    decision: 'dismiss',
    content_revision: 2,
    revision: 2,
    reason: '核实后未发现违规'
  })
  expect(failures).toEqual([])
})

test('independent report menu keeps old links and handles shared water cases without self review', async ({
  page
}) => {
  const { state, calls, failures } = await intercept(page)
  await openMenuFixture(page, '/#/community/posts?tab=reports&state=pending')
  await expect(page).toHaveURL(/#\/community\/reports\?state=pending$/)
  await expect(querySelect(page, '举报分类')).toContainText('请选择')
  await chooseFilter(page, '举报分类', '水域上报')
  const row = page.getByRole('row').filter({ hasText: '桥北水面疑似有违规网具' })
  await expect(row).toContainText('疑似违规网捕')
  await expect(row).toContainText('西湖区')
  await dismissGuide(page)
  await page.screenshot({ path: '.artifacts/fishing-water-reports.png', animations: 'disabled' })
  await row.getByRole('button', { name: '查看并处理' }).click()
  const drawer = page.locator('.el-drawer:visible').last()
  const submit = drawer.getByRole('button', { name: '提交决定' })
  await expect(submit).toBeDisabled()
  await checkEmptyDecision(drawer, '请选择处理结果')
  await drawer.locator('.el-select').click()
  await page.getByRole('option', { name: '标记已处理' }).click()
  await drawer.locator('textarea').fill('现场线索已记录')
  state.conflict = true
  await submit.click()
  await expect(drawer.getByText(/请关闭详情，在刷新后的列表中核对处理状态/)).toBeVisible()
  await expect(drawer.locator('textarea')).toBeDisabled()
  await expect(submit).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(drawer).not.toBeVisible()
  state.conflict = false
  await row.getByRole('button', { name: '查看并处理' }).click()
  await expect(drawer.locator('textarea')).toBeEnabled()
  await expect(drawer.locator('textarea')).toHaveValue('')
  await drawer.locator('.el-select').click()
  await page.getByRole('option', { name: '标记已处理' }).click()
  await drawer.locator('textarea').fill('现场线索已记录')
  await submit.click()
  await expect(drawer).not.toBeVisible()
  await expect(row).toContainText('已处理')
  expect(calls.at(-1)).toMatchObject({
    action: 'decide',
    revision: 2,
    decision: 'actioned',
    reason: '现场线索已记录'
  })
  state.waterSelf = true
  state.waterStatus = 'pending'
  await page.reload()
  await row.getByRole('button', { name: '查看' }).click()
  await expect(drawer.getByText('本人提交的上报须由其他审核员处理。')).toBeVisible()
  await expect(submit).toHaveCount(0)
  expect(failures).toEqual([])
})

test('workspace metrics, narrow drawer, recovery and account security', async ({ page }) => {
  const { state, failures } = await intercept(page)
  await login(page)
  await page.locator('.business-workspace-header__metric').filter({ hasText: '待处理举报' }).click()
  await expect(page).toHaveURL(/community\/reports\?/)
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
async function dismissGuide(page: Page) {
  await expect(page.locator('.art-global-loading:visible')).toHaveCount(0)
  const guide = page.getByText('知道了', { exact: true }).first()
  if (await guide.isVisible()) await guide.click()
  await expect(guide).not.toBeVisible()
}
async function mapFixture(page: Page, location: 'granted' | 'denied' | 'delayed' = 'granted') {
  await page.addInitScript((mode) => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(success: PositionCallback, failure: PositionErrorCallback) {
          if (mode === 'denied') return failure({ code: 1 } as GeolocationPositionError)
          const located = () =>
            success({
              coords: { longitude: 120, latitude: 30, accuracy: 20 }
            } as GeolocationPosition)
          if (mode === 'delayed')
            window.addEventListener('finish-location', located, { once: true })
          else located()
        }
      }
    })
    class Overlay {
      setPosition() {}
      setMap() {}
      setContent() {}
      setzIndex() {}
      on() {}
    }
    class WaterArea extends Overlay {}
    class Marker extends Overlay {
      constructor(readonly options: { content: HTMLElement }) {
        super()
      }
    }
    class Canvas {
      constructor(private el: HTMLElement) {
        el.setAttribute('data-testid', 'water-map')
        el.style.background = 'linear-gradient(115deg,#e9efed 0 36%,#b6d3fa 36% 56%,#eef2e8 56%)'
      }
      addControl() {}
      getZoom() {
        return Number(this.el.dataset.zoom ?? 16)
      }
      on(event: string, cb: (event: object) => void) {
        if (event === 'click')
          this.el.addEventListener('click', () => {
            const { lng, lat } = this.el.dataset
            cb({ lnglat: { lng: Number(lng ?? 120), lat: Number(lat ?? 30) } })
          })
      }
      add(item: unknown) {
        if (item instanceof WaterArea) this.el.dataset.boundary = 'true'
        if (item instanceof Marker) {
          const pin = item.options.content
          Object.assign(pin.style, {
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -100%)'
          })
          this.el.append(pin)
        }
      }
      remove(item: unknown) {
        if (item instanceof WaterArea) delete this.el.dataset.boundary
        if (item instanceof Marker) item.options.content.remove()
      }
      resize() {}
      destroy() {
        this.el.removeAttribute('data-testid')
      }
      setCenter(center: number[]) {
        this.setZoomAndCenter(this.getZoom(), center)
      }
      setZoomAndCenter(zoom: number, center: number[]) {
        this.el.dataset.view = [zoom, ...center.map((v) => v.toFixed(4))].join(',')
      }
    }
    Object.assign(window, {
      AMap: {
        Map: Canvas,
        Marker,
        Polygon: WaterArea,
        Polyline: WaterArea,
        Pixel: Overlay,
        ToolBar: Overlay,
        Scale: Overlay,
        AutoComplete: Overlay,
        PlaceSearch: Overlay,
        Geocoder: Overlay,
        DistrictSearch: Overlay,
        Geolocation: class {
          getCurrentPosition(cb: (status: string, data: unknown) => void) {
            if (mode === 'denied') return cb('error', { message: 'permission denied' })
            cb('complete', { position: { lng: 120, lat: 30 }, accuracy: 25 })
          }
        }
      }
    })
  }, location)
}
const picture = {
  name: 'picture.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  )
}
const video = {
  name: 'sample.mp4',
  mimeType: 'video/mp4',
  buffer: readFileSync('tests/fixtures/water-clip.mp4')
}
async function openWaterPicker(page: Page) {
  const picker = page
    .locator('.art-dialog:visible')
    .filter({ has: page.locator('.art-address-picker-map') })
  if (!(await picker.isVisible())) {
    await expect(page.getByTestId('water-map')).toHaveCount(0)
    await page.getByRole('button', { name: '地图选择', exact: true }).click()
  }
  await expect(picker.getByText('选择水域', { exact: true })).toBeVisible()
  await expect(picker.getByTestId('water-map')).toBeVisible()
  return picker
}
async function pickPlace(page: Page, blocked = false) {
  const dialog = await openWaterPicker(page)
  const search = dialog.getByPlaceholder('搜索水域、地名或附近地标')
  await search.clear()
  await search.fill('水库')
  await expect(dialog.getByRole('button', { name: '搜索', exact: true })).toHaveCount(0)
  await expect(dialog.getByText('全部地点', { exact: true })).toHaveCount(0)
  const suggestions = dialog.getByRole('group', { name: '水域和地点建议' })
  await expect(suggestions).toBeVisible()
  await expect(suggestions).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(dialog.getByRole('button', { name: /测试水库/ })).toBeVisible()
  if (page.url().includes('/community/posts'))
    await page.screenshot({ path: '.artifacts/fishing-poi.png', animations: 'disabled' })
  await dialog.getByRole('button', { name: /测试水库/ }).click()
  const confirm = dialog.getByRole('button', { name: '保存水域' })
  if (blocked) {
    await expect(dialog.getByText(/此处位于禁钓范围/)).toBeVisible()
    await expect(confirm).toBeDisabled()
    return
  }
  await expect(confirm).toBeEnabled()
  await expect(dialog.getByTestId('water-map')).toHaveAttribute('data-boundary', 'true')
  await confirm.click()
  await expect(dialog).not.toBeVisible()
}
test('an owner publishes an uploaded Web post directly with the console action', async ({
  page
}) => {
  const { failures, calls, state } = await intercept(page)
  await mapFixture(page)
  await openMenuFixture(page, '/#/community/posts')
  const publish = page.getByRole('button', { name: '发布动态', exact: true })
  await expect(publish).toBeVisible()
  await dismissGuide(page)
  await publish.click()
  const form = page.locator('.art-dialog:visible').last()
  await expect(form.getByText(/新建的公开动态将直接发布/)).toBeVisible()
  await expect(form.getByPlaceholder('点击地图选择湖泊、河流或水库')).toHaveValue('西湖')
  await form.locator('input[type=file]').setInputFiles(picture)
  await expect(form.getByText('1/9')).toBeVisible()
  state.authored = state.showMedia = true
  await form.getByRole('button', { name: '发布动态', exact: true }).click()
  await expect(page.getByText('动态已发布', { exact: true })).toBeVisible()
  await expect(form).not.toBeVisible()
  const post = page.getByRole('row').filter({ hasText: row.title })
  await expect(post.getByText('已发布', { exact: true })).toBeVisible()
  await expect(post.getByRole('button', { name: '审核发布' })).toHaveCount(0)
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({
    action: 'create_post',
    section: 'posts',
    audience: 'public',
    media: [{ id: row.id }]
  })
  expect(failures).toEqual([])
})

test('an owner can see why an existing pending post cannot be self-approved', async ({ page }) => {
  const { failures, calls, state } = await intercept(page)
  state.postStatus = 'pending'
  state.authored = state.showMedia = true
  await openMenuFixture(page, '/#/community/posts')
  await dismissGuide(page)
  const post = page.getByRole('row').filter({ hasText: row.title })
  await expect(post.getByText('待审核', { exact: true })).toBeVisible()
  await expect(post.getByRole('button', { name: '审核发布' })).toHaveCount(0)
  await post.getByRole('button', { name: '查看审核说明' }).click()
  const drawer = page.locator('.el-drawer:visible')
  await expect(drawer.getByText('包含图片或视频，请人工审核')).toBeVisible()
  await expect(drawer.getByText(/你不能审核自己提交的内容/)).toBeVisible()
  await expect(drawer.getByText('处理决定')).toHaveCount(0)
  await page.screenshot({ path: '.artifacts/author-pending.png', animations: 'disabled' })
  await drawer.getByRole('button', { name: '前往钓友管理' }).click()
  await expect(page).toHaveURL(/#\/system\/users$/)
  expect(calls).toHaveLength(0)
  expect(failures).toEqual([])
})

test('another Web reviewer publishes the pending post from the status column with a reason', async ({
  page
}) => {
  const { failures, calls, state } = await intercept(page, 'moderator')
  state.postStatus = 'pending'
  state.showMedia = true
  await openMenuFixture(page, '/#/community/posts')
  const post = page.getByRole('row').filter({ hasText: row.title })
  const review = post.getByRole('button', { name: '审核发布' })
  await expect(review).toBeVisible()
  await expect(page.getByRole('button', { name: '发布动态', exact: true })).toHaveCount(0)
  await dismissGuide(page)
  await page.screenshot({ path: '.artifacts/post-review-action.png', animations: 'disabled' })
  await review.click()
  const drawer = page.locator('.el-drawer:visible')
  await expect(drawer.getByText('包含图片或视频，请人工审核')).toBeVisible()
  await drawer.locator('.el-select').click()
  await page.getByRole('option', { name: '通过并发布' }).click()
  const confirm = drawer.getByRole('button', { name: '通过并发布' })
  await expect(confirm).toBeDisabled()
  await drawer.locator('textarea').fill('已核对动态与附件')
  await expect(confirm).toBeEnabled()
  await page.screenshot({ path: '.artifacts/post-review-confirm.png', animations: 'disabled' })
  await confirm.click()
  await expect(drawer).not.toBeVisible()
  await expect(post.getByText('已发布', { exact: true })).toBeVisible()
  await expect(review).toHaveCount(0)
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({
    type: 'post',
    id: row.id,
    decision: 'published',
    reason: '已核对动态与附件',
    revision: 2,
    request_id: expect.any(String)
  })
  expect(failures).toEqual([])
})

test('focus mode moves page actions above the table on the left and restores them on exit', async ({
  page
}) => {
  const { failures, calls } = await intercept(page)
  await mapFixture(page)
  await openMenuFixture(page, '/#/community/posts')
  const pages = [
    { path: '/#/community/posts', actions: ['发布动态', '评论设置'] },
    { path: '/#/waters/spots', actions: ['新增钓位', '评论设置'] },
    { path: '/#/waters/zones', actions: ['新增禁钓提醒'] },
    { path: '/#/system/users', actions: ['账号与安全', '评论设置'] }
  ]
  for (const { path, actions } of pages) {
    if (!page.url().endsWith(path)) await page.goto(path)
    const header = page.locator('.business-table-workspace-actions__actions:visible')
    const left = page.locator('.art-table-query__header-left:visible')
    for (const name of actions)
      await expect(header.getByRole('button', { name, exact: true })).toBeVisible()
    await dismissGuide(page)
    await switchControl(page, '进入专注模式').click()
    for (const name of actions) {
      await expect(left.getByRole('button', { name, exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name, exact: true })).toHaveCount(1)
    }
    if (path === '/#/community/posts') {
      await page.screenshot({ path: '.artifacts/posts-focused.png', animations: 'disabled' })
      await left.getByRole('button', { name: '发布动态' }).click()
      const dialog = page
        .getByRole('dialog')
        .filter({ has: page.getByPlaceholder('填写正文或添加照片、视频') })
      await expect(dialog).toBeVisible()
      await dialog.getByRole('button', { name: '取消', exact: true }).click()
      await expect(dialog).not.toBeVisible()
      await page.getByRole('button', { name: '退出专注' }).click()
    } else await page.keyboard.press('Escape')
    for (const name of actions)
      await expect(header.getByRole('button', { name, exact: true })).toBeVisible()
  }
  expect(calls).toHaveLength(0)
  expect(failures).toEqual([])
})

test('a bank tap snaps to the nearest lake in the mobile index even without a live shoreline', async ({
  page
}) => {
  const { failures, calls, state } = await intercept(page)
  await mapFixture(page)
  await openMenuFixture(page, '/#/community/posts')
  const publish = page.getByRole('button', { name: '发布动态' })
  await expect(publish).toBeVisible()
  await dismissGuide(page)
  await publish.click()
  const field = page.getByPlaceholder('点击地图选择湖泊、河流或水库')
  await expect(field).toHaveValue('西湖')
  const dialog = await openWaterPicker(page)
  const map = dialog.getByTestId('water-map')
  await expect(dialog.locator('.art-address-picker-map__selected')).toContainText('西湖')
  state.noWater = true
  await map.evaluate((el) => {
    Object.assign((el as HTMLElement).dataset, { zoom: '13', lng: '114.2175', lat: '30.5338' })
  })
  await map.click({ position: { x: 630, y: 350 } })
  await expect(dialog.locator('.art-address-picker-map__selected')).toContainText('墨水湖')
  await expect(map).toHaveAttribute('data-view', '16,114.2149,30.5367')
  await expect(map).toHaveAttribute('data-boundary', 'true')
  await expect(dialog.getByRole('img', { name: '当前选择位置' })).toBeVisible()
  await expect(field).toHaveValue('西湖')
  await page.screenshot({ path: '.artifacts/water-snapped.png', animations: 'disabled' })
  await dialog.getByRole('button', { name: '保存水域' }).click()
  await expect(field).toHaveValue('墨水湖')
  await expect(page.getByText('已匹配距选点 403 米的水域')).toBeVisible()
  expect(calls).toHaveLength(0)
  expect(failures).toEqual([])
})

async function expectWaterSearchProgress(dialog: Locator) {
  const input = dialog.locator('.art-address-map__search .el-input__wrapper')
  const spinner = input.locator('.el-input__suffix .is-loading')
  await expect(spinner).toBeVisible()
  // Pro renders the rotating glyph through a CSS mask on the icon.
  const glyph = await spinner.evaluate((el) => {
    const style = getComputedStyle(el, '::before')
    return {
      mask: style.maskImage,
      width: parseFloat(style.width),
      height: parseFloat(style.height)
    }
  })
  expect(glyph.mask).toContain('url(')
  expect(Math.min(glyph.width, glyph.height)).toBeGreaterThanOrEqual(16)
  await expect(spinner).toHaveCSS('animation-name', 'art-button-action-spin')
  const before = await spinner.evaluate((el) => getComputedStyle(el).transform)
  await expect.poll(() => spinner.evaluate((el) => getComputedStyle(el).transform)).not.toBe(before)
  const field = (await input.boundingBox())!
  const icon = (await spinner.boundingBox())!
  expect(icon.x).toBeGreaterThan(field.x + field.width - 60)
  expect(icon.x + icon.width).toBeLessThanOrEqual(field.x + field.width)
  await expect(dialog.getByText('暂无搜索结果')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: '保存水域' })).toBeDisabled()
  return spinner
}

test('a spot map tap shows progress through the ban check and recovers after a blocked point', async ({
  page
}) => {
  const { state, calls, failures } = await intercept(page)
  await mapFixture(page, 'denied')
  await openMenuFixture(page, '/#/waters/spots')
  await dismissGuide(page)
  await page.getByRole('button', { name: '新增钓位' }).click()
  const dialog = await openWaterPicker(page)
  const map = dialog.getByTestId('water-map')
  const save = dialog.getByRole('button', { name: '保存水域' })
  const check = Promise.withResolvers<void>()
  state.blocked = true
  await page.route('**/fishing_spot_creation_check', async (route) => {
    if (route.request().method() === 'POST') await check.promise
    return route.fallback()
  })
  const banRequest = page.waitForRequest(
    (req) => req.method() === 'POST' && req.url().endsWith('/fishing_spot_creation_check')
  )
  await map.click({ position: { x: 630, y: 350 } })
  await banRequest
  const spinner = await expectWaterSearchProgress(dialog)
  await dialog
    .locator('.art-address-map__panel')
    .screenshot({ path: '.artifacts/spot-map-progress.png' })
  check.resolve()
  await expect(dialog.getByText(/此处位于禁钓范围/)).toBeVisible()
  await expect(spinner).toHaveCount(0)
  await expect(save).toBeDisabled()
  state.blocked = false
  await map.click({ position: { x: 650, y: 370 } })
  await expect(save).toBeEnabled()
  await expect(spinner).toHaveCount(0)
  expect(calls).toHaveLength(0)
  expect(failures).toEqual([])
})

test('landmark suggestions and close map taps show progress and only save the latest water', async ({
  page
}) => {
  const { state, calls, failures } = await intercept(page)
  await mapFixture(page, 'denied')
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/posts')
  const publish = page.getByRole('button', { name: '发布动态' })
  await expect(publish).toBeVisible()
  await dismissGuide(page)
  await publish.click()
  const dialog = await openWaterPicker(page)
  const map = dialog.getByTestId('water-map')
  const search = dialog.getByPlaceholder('搜索水域、地名或附近地标')
  const save = dialog.getByRole('button', { name: '保存水域' })
  const field = page.getByPlaceholder('点击地图选择湖泊、河流或水库')
  state.noWater = true
  const shore = Promise.withResolvers<void>()
  await page.route('**/functions/v1/amap', async (route) => {
    const req = route.request()
    if (req.method() === 'POST' && req.postDataJSON().action === 'shoreline') await shore.promise
    return route.fallback()
  })
  await map.evaluate((el) => {
    Object.assign((el as HTMLElement).dataset, { zoom: '18', lng: '114.217482', lat: '30.533802' })
  })
  await map.click({ position: { x: 630, y: 350 } })
  const spinner = await expectWaterSearchProgress(dialog)
  await dialog
    .locator('.art-address-map__panel')
    .screenshot({ path: '.artifacts/post-map-progress.png' })
  await page.screenshot({ path: '.artifacts/water-matching.png', animations: 'disabled' })
  await search.fill('新新')
  const poi = dialog.getByRole('button', { name: /新新人家/ })
  await expect(poi).toBeVisible()
  await expect(dialog.getByRole('button', { name: /新新路口/ })).toBeVisible()
  await expect(spinner).toHaveCount(0)
  await expect(save).toBeDisabled()
  await page.screenshot({ path: '.artifacts/water-landmarks.png', animations: 'disabled' })
  await poi.click()
  await expect(spinner).toBeVisible()
  await expect(save).toBeDisabled()
  await expect(field).toHaveValue('')
  shore.resolve()
  await expect(spinner).toHaveCount(0)
  await expect(map).toHaveAttribute('data-view', '15,114.2047,30.5407')
  await expect(search).toHaveValue('墨水湖')
  await expect(save).toBeEnabled()
  await map.click({ position: { x: 630, y: 350 } })
  await expect(map).toHaveAttribute('data-view', '18,114.2149,30.5367')
  await save.click()
  await expect(field).toHaveValue('墨水湖')
  await expect(page.getByText('已匹配距选点 402 米的水域')).toBeVisible()
  expect(calls).toHaveLength(0)
  expect(failures).toEqual([])
})

test('an overview tap requires a detailed shore before accepting a distant river', async ({
  page
}) => {
  const { state, failures } = await intercept(page)
  await mapFixture(page, 'denied')
  // A synthetic north-south channel in z12/3413/1689, about 4 km east of the tap.
  const tile = new PbfWriter()
  tile.writeMessage(
    3,
    (_, layer) => {
      layer.writeVarintField(15, 2)
      layer.writeStringField(1, 'waterway')
      layer.writeMessage(
        2,
        (_, feature) => {
          feature.writeVarintField(3, 2)
          feature.writePackedVarint(4, [9, 3090 * 2, 3200 * 2, 10, 0, 700 * 2])
        },
        null
      )
    },
    null
  )
  const bytes = Buffer.from(tile.finish())
  let verify = false
  await page.route('https://tiles.openfreemap.org/planet**', (route) => {
    const path = new URL(route.request().url()).pathname
    const headers = { 'Access-Control-Allow-Origin': '*' }
    if (path === '/planet')
      return route.fulfill({
        headers,
        json: { tiles: ['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf'] }
      })
    if (verify) state.noWater = false
    return route.fulfill({
      headers,
      body: path.endsWith('/12/3413/1689.pbf') ? bytes : Buffer.alloc(0)
    })
  })
  await openMenuFixture(page, '/#/community/posts')
  const publish = page.getByRole('button', { name: '发布动态' })
  await expect(publish).toBeVisible()
  await dismissGuide(page)
  await publish.click()
  const dialog = await openWaterPicker(page)
  const map = dialog.getByTestId('water-map')
  await map.evaluate((el) => el.setAttribute('data-zoom', '12'))
  state.noWater = true
  await map.click({ position: { x: 630, y: 350 } })
  await expect(dialog.locator('.art-address-picker-map__selected')).toContainText(
    '附近没有可核实的水域'
  )
  const save = dialog.getByRole('button', { name: '保存水域' })
  await expect(save).toBeDisabled()
  verify = true
  await map.click({ position: { x: 630, y: 350 } })
  await expect(save).toBeEnabled()
  await expect(map).toHaveAttribute('data-view', '16,120.0418,30.0001')
  await save.click()
  await expect(page.getByText(/已匹配距选点 4\d{3} 米的水域/)).toBeVisible()
  expect(failures).toEqual([])
})

test('the Pro water picker keeps map changes separate until confirmed', async ({ page }) => {
  const { state, failures, calls } = await intercept(page)
  await mapFixture(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/posts')
  await expect(page.getByRole('button', { name: '发布动态' })).toBeVisible()
  await dismissGuide(page)
  await page.getByRole('button', { name: '发布动态' }).click()
  const field = page.getByPlaceholder('点击地图选择湖泊、河流或水库')
  await expect(field).toHaveValue('西湖')
  await expect(field).toHaveAttribute('readonly', '')
  await page.getByPlaceholder('填写正文或添加照片、视频').fill('保留草稿')
  await page.screenshot({ path: '.artifacts/post-water-field.png', animations: 'disabled' })
  await field.click()
  const dialog = page
    .locator('.art-dialog:visible')
    .filter({ has: page.locator('.art-address-picker-map') })
  await expect(dialog.getByTestId('water-map')).toBeVisible()
  const confirm = dialog.getByRole('button', { name: '保存水域' })
  await expect(confirm).toBeEnabled()
  await expect(dialog.locator('.art-address-picker-map__selected')).toContainText('西湖')
  await expect(dialog.getByTestId('water-map')).toHaveAttribute('data-boundary', 'true')
  await expect(dialog.getByTestId('water-map')).toHaveAttribute('data-view', '15,120.0047,29.9975')
  const marker = dialog.getByRole('img', { name: '当前选择位置' })
  await expect(marker).toBeVisible()
  await page.screenshot({ path: '.artifacts/water-nearby.png', animations: 'disabled' })
  await dialog.getByPlaceholder('搜索水域、地名或附近地标').fill('水库')
  await expect(confirm).toBeDisabled()
  await expect(marker).toHaveCount(0)
  await dialog.getByRole('button', { name: '加载更多' }).click()
  await expect(dialog.getByRole('button', { name: /南岸水库/ })).toBeVisible()
  await dialog.getByRole('button', { name: /测试水库/ }).click()
  await expect(confirm).toBeEnabled()
  await expect(field).toHaveValue('西湖')
  await confirm.click()
  await expect(dialog).not.toBeVisible()
  await expect(field).toHaveValue('测试水库')
  await openWaterPicker(page)
  const map = dialog.getByTestId('water-map')
  state.noWater = true
  await map.evaluate((el) => (el as HTMLElement).click())
  await expect(dialog.getByText(/附近.*水域/).first()).toBeVisible()
  await expect(confirm).toBeDisabled()
  state.noWater = false
  await map.evaluate((el) => (el as HTMLElement).click())
  await expect(dialog.locator('.art-address-picker-map__selected')).toContainText('西湖')
  await expect(confirm).toBeEnabled()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(field).toHaveValue('测试水库')
  await expect(page.getByPlaceholder('填写正文或添加照片、视频')).toHaveValue('保留草稿')
  await page.setViewportSize({ width: 390, height: 844 })
  await openWaterPicker(page)
  await dialog.getByRole('button', { name: '定位到我' }).click()
  await expect(confirm).toBeEnabled()
  await expect(dialog.locator('.art-address-picker-map__selected')).toContainText('西湖')
  await page.screenshot({ path: '.artifacts/water-picker-compact.png', animations: 'disabled' })
  await expect(confirm).toBeInViewport()
  await confirm.click()
  await expect(field).toHaveValue('西湖')
  expect(calls).toHaveLength(0)
  expect(failures).toEqual([])
})
test('a late device fix cannot replace a water selected by hand', async ({ page }) => {
  const { calls, failures } = await intercept(page)
  await mapFixture(page, 'delayed')
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/posts')
  await expect(page.getByRole('button', { name: '发布动态' })).toBeVisible()
  await dismissGuide(page)
  await page.getByRole('button', { name: '发布动态' }).click()
  await expect(page.getByText('正在查找附近水域…')).toBeVisible()
  await pickPlace(page)
  await page.evaluate(() => window.dispatchEvent(new Event('finish-location')))
  await page.getByPlaceholder('填写正文或添加照片、视频').fill('手动选点')
  await expect(page.getByPlaceholder('点击地图选择湖泊、河流或水库')).toHaveValue('测试水库')
  await page.locator('.art-dialog:visible').getByRole('button', { name: '发布动态' }).click()
  await expect
    .poll(() => calls[0])
    .toMatchObject({ action: 'create_post', section: 'posts', location_label: '测试水库' })
  expect(failures).toEqual([])
})

test('when geolocation is denied the water picker only accepts a verified manual point', async ({
  page
}) => {
  const { failures, events } = await intercept(page)
  await mapFixture(page, 'denied')
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/posts')
  await expect(page.getByRole('button', { name: '发布动态' })).toBeVisible()
  await dismissGuide(page)
  await page.getByRole('button', { name: '发布动态' }).click()
  await expect(page.getByText(/定位权限未开启/)).toBeVisible()
  const field = page.getByPlaceholder('点击地图选择湖泊、河流或水库')
  await expect(field).toHaveValue('')
  expect(events.filter((t) => t.endsWith('/amap'))).toHaveLength(0)
  await pickPlace(page)
  await expect(field).toHaveValue('测试水库')
  expect(failures).toEqual([])
})
test('publish posts and comments with uploads, retry and media removal', async ({ page }) => {
  const { state, events, calls, failures, threadQueries } = await intercept(page)
  state.comments = true
  await mapFixture(page)
  await login(page)
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/community/posts')
  const dialog = page.locator('.art-dialog:visible').last()
  const upload = dialog.locator('input[type=file]')
  await expect(page.getByRole('button', { name: '查看评论，5 条' })).toBeVisible()
  await dismissGuide(page)
  await expect(page.getByRole('radio', { name: '圈内动态' })).toHaveCount(0)
  await expect(page.getByRole('radio', { name: '动态评论' })).toHaveCount(0)
  await expect(page.locator('.el-table__row .el-avatar img').first()).toHaveAttribute(
    'src',
    /portraits\/mod\.png/
  )
  await page.screenshot({ path: '.artifacts/fishing-posts-clean.png', animations: 'disabled' })
  await page.getByRole('button', { name: '发布动态' }).first().click()
  await expect(dialog.getByText('晒渔获', { exact: true })).toBeVisible()
  await pickPlace(page)
  await expect(dialog.getByText(/杭州市 · 西湖区/)).toBeVisible()
  await dialog.getByPlaceholder('填写正文或添加照片、视频').fill('测试鱼情')
  await expect(upload).toHaveAttribute('accept', /video\/mp4/)
  await upload.setInputFiles([picture, video])
  await expect(dialog.getByText(/2\/9/)).toBeVisible()
  const media = dialog.getByRole('region', { name: '发布附件' })
  const playClip = media.getByRole('button', { name: '播放视频 1' })
  const deleteClip = media.getByRole('button', { name: '删除视频 1' })
  const deleteImage = media.getByRole('button', { name: '删除图片', exact: true })
  await playClip.hover()
  await expect(deleteClip).toHaveCSS('opacity', '1')
  const clip = await playClip.boundingBox()
  const add = await media.getByText('继续添加').boundingBox()
  const corner = await deleteClip.boundingBox()
  expect(clip && add && corner).toBeTruthy()
  expect(add!.x).toBeGreaterThan(clip!.x + clip!.width)
  expect(corner!.x).toBeGreaterThan(clip!.x + clip!.width / 2)
  expect(corner!.y - clip!.y).toBeLessThan(8)
  const background = (locator: Locator) =>
    locator.evaluate((el) => getComputedStyle(el).backgroundColor)
  await expect(deleteClip).toHaveCSS('background-color', await background(deleteImage))
  await deleteImage.hover()
  await expect(deleteImage).toHaveCSS('opacity', '1')
  await deleteImage.evaluate((el) =>
    Promise.all(el.getAnimations().map((a) => a.finished)).then(() => undefined)
  )
  const danger = await background(deleteImage)
  await deleteClip.hover()
  await expect(deleteClip).toHaveCSS('background-color', danger)
  await media.screenshot({ path: '.artifacts/video-remove.png', animations: 'disabled' })
  await deleteClip.click()
  await expect(dialog.getByText('1/9')).toBeVisible()
  await expect(playClip).toHaveCount(0)
  await expect(deleteImage).toHaveCount(1)
  await upload.setInputFiles(video)
  await expect(dialog.getByText('2/9')).toBeVisible()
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
    action: 'create_post',
    section: 'posts',
    kind: 'catch',
    body: '测试鱼情',
    location_label: '测试水库',
    media: [{ id: row.id }, { id: who }]
  })
  await chooseAction(page, '发表评论')
  await upload.setInputFiles([picture, video])
  await expect(dialog.getByText('2/6')).toBeVisible()
  await expect(dialog.locator('.art-upload .preview-list')).toHaveCount(1)
  await dialog.locator('.art-upload .preview-list').hover()
  const removePhoto = dialog.getByRole('button', { name: '删除图片', exact: true })
  await expect(removePhoto).toHaveCSS('opacity', '1')
  await removePhoto.click()
  await expect(dialog.getByText('1/6')).toBeVisible({ timeout: 3000 })
  await dialog.getByRole('button', { name: '发表评论', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls[1]).toMatchObject({ action: 'comment', post_id: row.id, media: [{ id: who }] })
  await chooseAction(page, '查看评论')
  const drawer = page.locator('.el-drawer:visible')
  await expect(drawer.getByRole('heading', { name: '动态评论' })).toBeVisible()
  await expect(drawer.getByText(threadText, { exact: true })).toBeVisible()
  expect(threadQueries.at(-1)).toMatchObject({ section: 'comments', topic: 'post:' + row.id })
  await expect(page).toHaveURL(/#\/community\/posts$/)
  await expect(drawer.getByRole('button', { name: '查看', exact: true })).toHaveCount(0)
  await expect(drawer.locator('.el-avatar img')).toBeVisible()
  await expect(page.getByText('已提交审核，通过后其他钓友可见')).toHaveCount(0)
  await page.screenshot({ path: '.artifacts/fishing-post-comments.png', animations: 'disabled' })
  await drawer.getByRole('button', { name: '回复', exact: true }).click()
  await dialog.locator('textarea').first().fill('测试回复')
  await upload.setInputFiles(picture)
  await dialog.getByRole('button', { name: '回复评论' }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls.at(-1)).toMatchObject({
    action: 'comment',
    post_id: row.id,
    reply_to_id: threadEntryId,
    media: [{ id: row.id }]
  })
  await expect.poll(() => threadQueries.length).toBeGreaterThan(1)
  await expect(drawer.getByText(threadText, { exact: true })).toBeVisible()
  await drawer.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(drawer).not.toBeVisible()
  await expect(page).toHaveURL(/#\/community\/posts$/)
  expect(failures).toEqual([])
})
test('batch tools follow permissions across water, reports, members and protected rows', async ({
  page
}) => {
  const { state, calls, failures } = await intercept(page)
  await mapFixture(page)
  await openMenuFixture(page, '/#/waters/spots')
  const select = page.locator('thead .el-checkbox').first()
  const bar = page.locator('.art-table-query__selection-bar:visible')
  await expect(select).toBeVisible()
  await dismissGuide(page)
  await select.click()
  await expect(bar.getByRole('button', { name: '批量隐藏' })).toBeVisible()
  await expect(bar.getByRole('button', { name: '批量删除' })).toBeVisible()
  await page
    .getByRole('button', { name: /重\s*置/ })
    .first()
    .click()
  await expect(bar).toHaveCount(0)
  await page.getByRole('button', { name: '评论设置', exact: true }).click()
  await expect(switchControl(page, '钓位评论开关')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.art-dialog:visible')).toHaveCount(0)
  await page.goto('/#/waters/discussions')
  await expect(page).toHaveURL(/tab=discussions/)
  await expect(page.getByText(/全站评论已关闭/)).toBeVisible()
  await select.click()
  await expect(bar.getByRole('button', { name: '批量删除' })).toBeVisible()
  await page.goto('/#/community/reports')
  await expect(page.getByRole('row').filter({ hasText: '待处理' })).toBeVisible()
  await select.click()
  await expect(bar.getByRole('button', { name: '批量驳回举报' })).toBeVisible()
  await chooseFilter(page, '举报分类', '水域上报')
  await expect(page.getByText('桥北水面疑似有违规网具')).toBeVisible()
  await select.click()
  await bar.getByRole('button', { name: '批量标记已处理' }).click()
  const dialog = page.locator('.art-dialog:visible')
  await dialog.locator('textarea').fill('核对上报内容')
  await dialog.getByRole('button', { name: '确认标记已处理' }).click()
  await expect(dialog).toHaveCount(0)
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({
    action: 'decide',
    decision: 'actioned',
    reason: '核对上报内容',
    revision: 2
  })
  await page.goto('/#/system/users')
  const me = page.getByRole('row').filter({ hasText: actor.handle })
  await expect(me.getByRole('checkbox')).toBeDisabled()
  await select.click()
  await expect(bar.getByText('批量限制发言 1 天')).toBeVisible()
  await expect(bar.getByRole('button', { name: /授予|删除|停用/ })).toHaveCount(0)
  await page.goto('/#/system/history')
  await expect(page.getByRole('heading', { name: '操作记录' })).toBeVisible()
  await expect(page.locator('.el-table__row').first()).toBeVisible()
  await expect(select).toHaveCount(0)
  state.authored = true
  state.postStatus = 'pending'
  await page.goto('/#/community/posts')
  await expect(page.getByText('查看审核说明')).toBeVisible()
  await select.click()
  await expect(bar.getByRole('button', { name: '批量删除' })).toBeVisible()
  await expect(bar.getByRole('button', { name: /通过|退回/ })).toHaveCount(0)
  expect(failures).toEqual([])
})

test('batch delete in a closed comment drawer keeps review tokens and reports partial conflicts', async ({
  page
}) => {
  const { state, calls, failures } = await intercept(page)
  state.multi = true
  state.conflictId = '00000000-0000-4000-8000-000000000009'
  await openMenuFixture(page, '/#/community/posts')
  await expect(page.getByRole('button', { name: '查看评论，5 条' }).first()).toBeVisible()
  await dismissGuide(page)
  await page.getByRole('button', { name: '查看评论，5 条' }).first().click()
  const drawer = page.locator('.el-drawer:visible')
  await expect(drawer.getByText(/全站评论已关闭/)).toBeVisible()
  await drawer.getByRole('button', { name: '评论设置', exact: true }).click()
  const dialog = page.locator('.art-dialog:visible').last()
  await expect(dialog.getByRole('switch', { name: '社区评论总开关' })).not.toBeChecked()
  await expect(switchControl(page, '钓友圈评论开关')).toBeVisible()
  await expect(switchControl(page, '钓位评论开关')).toBeVisible()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await drawer.locator('thead .el-checkbox').first().click()
  const remove = drawer.getByRole('button', { name: '批量删除' })
  await expect(remove).toBeVisible()
  await page.screenshot({ path: '.artifacts/batch-comments.png', animations: 'disabled' })
  await remove.click()
  await expect(dialog.getByText('待处理 2 条')).toBeVisible()
  const confirm = dialog.getByRole('button', { name: '确认删除', exact: true })
  await expect(confirm).toBeDisabled()
  await dialog.locator('textarea').fill('   ')
  await dialog.locator('textarea').blur()
  await expect(dialog.locator('.el-form-item__error')).toHaveText('请填写处理说明')
  await expect(confirm).toBeDisabled()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls).toHaveLength(0)
  await remove.click()
  await expect(dialog.getByText('待处理 2 条')).toBeVisible()
  await dialog.locator('textarea').fill('批量清理违规评论')
  await confirm.click()
  await expect(dialog.getByText('未处理 1 条')).toBeVisible()
  await expect(dialog.getByText('已完成 1 条')).toBeVisible()
  await expect(dialog.getByText(/内容或权限已经变化/)).toBeVisible()
  await page.screenshot({ path: '.artifacts/batch-conflict.png', animations: 'disabled' })
  expect(calls).toHaveLength(2)
  expect(new Set(calls.map((c) => c.request_id)).size).toBe(2)
  for (const c of calls)
    expect(c).toMatchObject({
      action: 'delete_content',
      section: 'comments',
      token: 'token-' + c.id,
      confirmation: '删除',
      reason: '批量清理违规评论'
    })
  await dialog.getByRole('button', { name: '关闭', exact: true }).last().click()
  await expect(dialog).not.toBeVisible()
  await expect(drawer.locator('.el-table__row')).toHaveCount(1)
  await expect(remove).toHaveCount(0)
  expect(failures).toEqual([])
})

test('batch review uses the focused toolbar without self-approval or deletion by reviewers', async ({
  page
}) => {
  const { state, calls, failures } = await intercept(page, 'moderator')
  state.multi = true
  state.postStatus = 'pending'
  await openMenuFixture(page, '/#/community/posts')
  await expect(page.getByRole('button', { name: '审核发布' }).first()).toBeVisible()
  await dismissGuide(page)
  await switchControl(page, '进入专注模式').click()
  await page.locator('thead .el-checkbox').first().click()
  const bar = page.locator('.art-table-query__selection-bar:visible')
  await expect(bar.getByRole('button', { name: '批量删除' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '评论设置' })).toHaveCount(0)
  await page.screenshot({ path: '.artifacts/batch-moderator.png', animations: 'disabled' })
  await bar.getByRole('button', { name: '批量通过并发布' }).click()
  const dialog = page.locator('.art-dialog:visible')
  await expect(dialog.getByText('待处理 2 条')).toBeVisible()
  await dialog.locator('textarea').fill('已逐条审核内容与附件')
  await dialog.getByRole('button', { name: '确认通过并发布' }).click()
  await expect(dialog).not.toBeVisible()
  await expect(bar).toHaveCount(0)
  expect(calls).toHaveLength(2)
  for (const c of calls)
    expect(c).toMatchObject({ decision: 'published', revision: 2, reason: '已逐条审核内容与附件' })
  expect(failures).toEqual([])
})

test('closed thread shows author photo and inline attachments and accepts media-only edits', async ({
  page
}) => {
  const { calls, failures, events } = await intercept(page)
  await openMenuFixture(page, '/#/community/posts')
  const comments = page.getByRole('button', { name: '查看评论，5 条' })
  await expect(comments).toBeVisible()
  await dismissGuide(page)
  await comments.click()
  const drawer = page.locator('.el-drawer:visible')
  const entry = drawer.getByRole('row').filter({ hasText: threadText })
  await expect(entry.locator('.el-avatar img')).toHaveAttribute('src', /portraits\/mod\.png/)
  await expect(drawer.getByRole('button', { name: /^(查看|刷新|发表评论)$/ })).toHaveCount(0)
  await expect(drawer.locator('.el-pagination:visible')).toHaveCount(0)
  const thumb = entry.getByRole('button', { name: '预览图片 1' })
  await expect(thumb).toHaveCSS('width', '72px')
  await page.screenshot({ path: '.artifacts/comments-closed.png', animations: 'disabled' })
  await thumb.click()
  await expect(page.locator('.el-image-viewer__wrapper')).toBeVisible()
  await page.locator('.el-image-viewer__close').click()
  await entry.getByRole('button', { name: '更多操作' }).hover()
  await page.getByRole('menuitem', { name: '编辑', exact: true }).click()
  const dialog = page.locator('.art-dialog:visible').last()
  await expect(dialog.getByText('1/6')).toBeVisible()
  await expect(dialog.locator('.el-avatar img')).toBeVisible()
  const save = dialog.getByRole('button', { name: '保存修改' })
  await dialog.getByPlaceholder('请填写操作原因，将记入操作记录').fill('按原文补充视频')
  await expect(save).toBeDisabled()
  await dialog.locator('input[type=file]').setInputFiles(video)
  await expect(dialog.getByText('2/6')).toBeVisible()
  await page.screenshot({ path: '.artifacts/edit-thread.png', animations: 'disabled' })
  await save.click()
  await expect(dialog).not.toBeVisible()
  expect(calls.at(-1)).toMatchObject({
    section: 'comments',
    action: 'edit_content',
    media: [{ id: threadEntryId }, { id: who }],
    token: 'fresh-content'
  })
  expect(events.some((path) => path.endsWith('/admin-comment-media'))).toBe(true)
  expect(failures).toEqual([])
})

test('post details show equal thumbnails and only play video on request', async ({ page }) => {
  const { state, failures } = await intercept(page)
  await openMenuFixture(page, '/#/community/posts')
  const view = page.getByRole('button', { name: '查看', exact: true }).first()
  await expect(view).toBeVisible()
  await dismissGuide(page)
  state.showMedia = true
  await view.click()
  const drawer = page.locator('.el-drawer:visible')
  const play = drawer.getByRole('button', { name: '播放视频 2' })
  await expect(play).toHaveCSS('width', '88px')
  await expect(drawer.getByRole('button', { name: '预览图片 1' })).toHaveCSS('width', '88px')
  await expect(drawer.locator('.el-avatar img')).toBeVisible()
  await expect(page.locator('video[controls]')).toHaveCount(0)
  await expect(play.locator('video')).toHaveJSProperty('paused', true)
  await page.screenshot({ path: '.artifacts/post-evidence.png', animations: 'disabled' })
  await play.click()
  const player = page.locator('video[controls]')
  await expect(player).toBeVisible()
  await expect
    .poll(() => player.evaluate((el) => (el as HTMLVideoElement).currentTime))
    .toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await expect(player).toHaveCount(0)
  await expect(play).toBeFocused()
  expect(failures).toEqual([])
})

test('a text comment automatically leaves AI review without a staff decision', async ({ page }) => {
  const { state, calls, failures } = await intercept(page)
  state.comments = true
  state.threadStatus = 'pending'
  state.reviewPhase = 'automatic'
  await openMenuFixture(page, '/#/community/posts')
  await dismissGuide(page)
  await page.getByRole('button', { name: '查看评论，5 条' }).click()
  const reply = page.getByRole('row').filter({ hasText: threadText })
  await expect(reply.getByText('AI 审核中')).toBeVisible()
  await expect(reply.getByRole('button', { name: '审核发布' })).toHaveCount(0)
  state.reviewPhase = ''
  state.threadStatus = 'published'
  await expect(reply.getByText('已发布', { exact: true })).toBeVisible()
  expect(calls).toHaveLength(0)
  expect(failures).toEqual([])
})
test('comment drawer retries, reviews a pending comment and keeps the filtered post list', async ({
  page
}) => {
  const { state, calls, threadQueries, failures } = await intercept(page)
  state.comments = true
  state.threadStatus = 'pending'
  await openMenuFixture(page, '/#/community/posts?author=' + row.handle)
  const keyword = page.getByPlaceholder('搜索内容或钓友')
  await expect(keyword).toHaveValue(row.handle)
  const original = page.url()
  const open = page.getByRole('button', { name: '查看评论，5 条' })
  await expect(open).toBeVisible()
  state.offline = true
  await open.click()
  const drawer = page
    .locator('.el-drawer:visible')
    .filter({ has: page.getByRole('heading', { name: '动态评论' }) })
  await expect(drawer.getByText('数据加载失败')).toBeVisible()
  state.offline = false
  state.empty = true
  await drawer.getByRole('button', { name: '重新加载' }).click()
  await expect(drawer.getByText('暂无评论', { exact: true })).toBeVisible()
  state.empty = false
  await expect(drawer.getByRole('button', { name: '刷新', exact: true })).toHaveCount(0)
  await drawer.getByRole('button', { name: '查询', exact: true }).click()
  const comment = drawer.getByRole('row').filter({ hasText: threadText })
  await expect(comment).toBeVisible()
  await expect(comment.getByRole('button', { name: '查看', exact: true })).toHaveCount(0)
  await expect(comment.locator('.el-avatar img')).toBeVisible()
  await expect(comment.getByRole('button', { name: '回复' })).toHaveCount(0)
  await expect(drawer.getByRole('button', { name: '发表评论' })).toBeVisible()
  await comment.getByRole('button', { name: '更多操作' }).hover()
  await page.getByRole('menuitem', { name: '审核与处理' }).click()
  const review = page
    .locator('.el-drawer:visible')
    .filter({ has: page.getByText('处理决定', { exact: true }) })
  await expect(review.getByText('内容可能违规，请人工复核')).toBeVisible()
  await review.locator('.el-select').click()
  await page.getByRole('option', { name: /通过/ }).click()
  const approve = review.getByRole('button', { name: /通过/ })
  await expect(approve).toBeDisabled()
  await review.locator('textarea').fill('已核实当前评论内容')
  await approve.click()
  await expect(review).not.toBeVisible()
  await expect(comment.getByRole('button', { name: '回复' })).toBeVisible()
  expect(calls.at(-1)).toMatchObject({
    type: 'comment',
    id: threadEntryId,
    decision: 'published',
    revision: 2
  })
  expect(threadQueries.every(({ topic }) => topic === 'post:' + row.id)).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(drawer.getByRole('button', { name: '发表评论' })).toBeInViewport()
  await expect(page.getByText('处理结果已保存')).toHaveCount(0)
  await page.screenshot({
    path: '.artifacts/fishing-post-comments-compact.png',
    animations: 'disabled'
  })
  await drawer.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(drawer).not.toBeVisible()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page).toHaveURL(original)
  await expect(keyword).toHaveValue(row.handle)
  state.threadAccess = false
  await page.reload()
  await expect(page.getByText(row.title, { exact: true }).first()).toBeVisible()
  await expect(open).toHaveCount(0)
  await page.locator('.el-table__row').first().getByRole('button', { name: '更多操作' }).hover()
  await expect(page.getByRole('menuitem', { name: '点赞' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '查看评论' })).toHaveCount(0)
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
  await expect(page.getByRole('button', { name: /显示距我|关闭距离/ })).toHaveCount(0)
  await expect(page.getByText('约 1.2 公里', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('第 2 名', { exact: true })).toBeVisible()
  await dismissGuide(page)
  await page.screenshot({ path: '.artifacts/fishing-waters-distance.png', animations: 'disabled' })
  state.blocked = true
  await page.getByRole('button', { name: '新增钓位' }).click()
  const dialog = page.locator('.art-dialog:visible').last()
  const upload = dialog.locator('input[type=file]')
  const publish = dialog.getByRole('button', { name: '发布钓位', exact: true })
  await expect(dialog.getByText(/此处位于禁钓范围/)).toBeVisible()
  await pickPlace(page, true)
  await expect(page.getByRole('button', { name: '发布钓位', exact: true })).toBeDisabled()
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
  await chooseAction(page, '查看讨论')
  const drawer = page.locator('.el-drawer:visible')
  await expect(drawer.getByRole('heading', { name: '钓位讨论' })).toBeVisible()
  await expect(drawer.getByText(threadText, { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/#\/waters\/spots$/)
  await drawer.getByRole('button', { name: '回复', exact: true }).click()
  await dialog.locator('textarea').first().fill('测试钓位讨论回复')
  await dialog.getByRole('button', { name: '回复讨论' }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls.at(-1)).toMatchObject({
    action: 'comment',
    target: 'spot:' + row.id,
    reply_to_id: threadEntryId
  })
  await page.keyboard.press('Escape')
  await expect(drawer).not.toBeVisible()
  await page.getByRole('button', { name: '查看讨论，4 条' }).click()
  await expect(drawer.getByText(threadText, { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/#\/waters\/spots$/)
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
  const water = dialog.getByPlaceholder('点击地图选择湖泊、河流或水库')
  await expect(water).toHaveValue('测试水库')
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
  await expect(water).toHaveValue('西湖')
  await expect(page.getByTestId('water-map')).toHaveCount(0)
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
    location_label: '西湖',
    location_longitude: 120,
    location_latitude: 30,
    media: []
  })
  await page.goto('/#/waters/spots')
  await expect(querySelect(page, '钓位类型')).toContainText('请选择')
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
  await expect(
    page.getByTestId('water-scope').locator('.is-selected, .el-select').first()
  ).toContainText('禁钓提醒')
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
  await expect(
    page.getByTestId('water-scope').locator('.is-selected, .el-select').first()
  ).toContainText('官方禁钓区')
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
  const selector = page.getByTestId('water-scope').locator('.el-select')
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

async function openRouteEditor(page: Page, path: string) {
  const row = page.getByRole('row').filter({ has: page.getByText(path, { exact: true }) })
  await row.getByRole('button', { name: '更多操作' }).hover()
  await page.getByRole('menuitem', { name: '编辑菜单', exact: true }).click()
  const dialog = page.getByRole('dialog').filter({ has: page.getByPlaceholder('填写侧栏显示名称') })
  await expect(dialog).toBeVisible()
  return {
    dialog,
    name: dialog.locator('[data-art-form-item-key="name"] input'),
    address: dialog.locator('[data-art-form-item-key="path"] input'),
    component: dialog.locator('[data-art-form-item-key="component"] input'),
    reason: dialog.getByPlaceholder('填写变更原因，便于追溯'),
    save: dialog.getByRole('button', { name: '保存', exact: true })
  }
}

async function checkMenuRequiredField(
  dialog: Locator,
  field: Locator,
  message: string,
  value: string,
  invalid: 'spaces' | 'clear'
) {
  const error = dialog.locator('.el-form-item__error')
  await expect(error).toHaveCount(0)
  await field.click()
  if (invalid === 'spaces') await field.fill('   ')
  else {
    await field.fill(value)
    await field.clear()
  }
  await field.blur()
  await expect(error).toHaveText(message)
  await expect(error).toBeVisible()
  await expect(dialog).not.toContainText(/is required/i)
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  if (invalid === 'spaces')
    await dialog.screenshot({
      path: '.artifacts/fishing-menu-required.png',
      animations: 'disabled'
    })
  await field.fill(value)
  await field.blur()
  await expect(error).toHaveCount(0)
}

test('Pro menu editor displays the protected overview and role route definitions', async ({
  page
}) => {
  const { calls, failures } = await intercept(page)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await openMenuFixture(page, '/#/system/menus')
  await expect(page.getByRole('heading', { name: '菜单管理', exact: true })).toBeVisible()
  const guide = page.getByRole('button', { name: '知道了', exact: true })
  if (await guide.isVisible()) await guide.click()
  const system = page.getByRole('row').filter({ has: page.getByText('/system', { exact: true }) })
  await system.getByRole('button', { name: '展开当前行' }).click()
  for (const [title, name, path, screenshot] of [
    ['工作台', 'Overview', '/overview', '.artifacts/fishing-overview-route-editor.png'],
    ['角色管理', 'FishingRoles', '/system/roles', '.artifacts/fishing-role-route-editor.png']
  ]) {
    const editor = await openRouteEditor(page, path)
    await expect(editor.dialog.getByPlaceholder('填写侧栏显示名称')).toHaveValue(title)
    await expect(editor.name).toHaveValue(name)
    await expect(editor.address).toHaveValue(path)
    await expect(editor.component).toHaveValue('/fishing' + path)
    await expect(editor.component).toBeInViewport()
    for (const input of [editor.name, editor.address, editor.component])
      await expect(input).toHaveJSProperty('readOnly', true)
    await expect(editor.reason).toBeVisible()
    await page.screenshot({ path: screenshot, animations: 'disabled' })
    await editor.dialog.getByRole('tab', { name: '页面行为' }).click()
    await expect(editor.dialog.getByRole('switch', { name: '是否启用' })).toBeDisabled()
    await expect(editor.dialog.getByRole('switch', { name: '隐藏菜单' })).toBeDisabled()
    await expect(editor.reason).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(editor.dialog).not.toBeVisible()
  }
  expect(calls.filter((call) => call.action === 'save_menu')).toHaveLength(0)
  expect(failures).toEqual([])
})

test('a menu path and component change survives refresh, redirects old links and respects disable', async ({
  page
}) => {
  const { menus, calls, failures } = await intercept(page)
  await openMenuFixture(page, '/#/system/menus')
  const original = '/community/posts'
  const path = '/community/feed'
  const component = '/fishing/community/posts/index'
  const editor = await openRouteEditor(page, original)
  await expect(editor.dialog.locator('.el-form-item__error')).toHaveCount(0)
  await expect(editor.name).toHaveValue('Fishing_posts')
  await expect(editor.name).toHaveJSProperty('readOnly', true)
  await expect(editor.address).toBeEditable()
  await expect(editor.component).toBeEditable()
  await expect(editor.component).toHaveValue('/fishing/community/posts')
  await editor.address.fill(path)
  await editor.component.fill(component)
  await checkMenuRequiredField(
    editor.dialog,
    editor.reason,
    '请填写变更说明',
    '调整钓友圈网址并显式指定已注册的首页组件',
    'spaces'
  )
  await editor.save.click()
  await expect(editor.dialog).not.toBeVisible()
  expect(calls.find((call) => call.action === 'save_menu')).toMatchObject({
    id: 'posts',
    version: 1,
    path,
    component
  })
  expect(menus.find((menu) => menu.id === 'posts')).toMatchObject({
    canonicalPath: original,
    path,
    component,
    version: 2
  })
  await expect(page.getByRole('row').filter({ hasText: path })).toBeVisible()
  await page.locator('.layout-sidebar').getByText('钓友圈', { exact: true }).click()
  await expect(page).toHaveURL(/#\/community\/feed$/)
  const posts = page.getByText(sections.posts.description, { exact: true })
  await expect(posts).toBeVisible()
  await page.reload()
  await expect(posts).toBeVisible()
  await page.goto('/#/community/comments')
  await expect(page).toHaveURL(/#\/community\/feed\?tab=comments$/)
  await expect(page.getByText(sections.comments.description, { exact: true })).toBeVisible()

  // Load an old bookmark in a fresh app instance, without a preinstalled route or tab.
  await page.goto('about:blank')
  await page.goto('/#/community/posts?tab=comments#reply')
  await expect(page).toHaveURL(/#\/community\/feed\?tab=comments#reply$/)
  await expect(page.getByText(sections.comments.description, { exact: true })).toBeVisible()
  await page.goto('/#/system/menus')
  const saved = await openRouteEditor(page, path)
  await expect(saved.address).toHaveValue(path)
  await expect(saved.component).toHaveValue(component)
  await saved.dialog.getByRole('tab', { name: '页面行为' }).click()
  await switchControl(page, '是否启用').click()
  await saved.reason.fill('暂时停用钓友圈所有访问地址')
  await saved.save.click()
  await expect(saved.dialog).not.toBeVisible()
  await expect(
    page.getByRole('row').filter({ hasText: path }).getByText('停用', { exact: true })
  ).toBeVisible()
  for (const address of [path, original, '/community/comments']) {
    // Clear the previous address's 404 before testing the next one.
    await page.goto('/#/overview')
    await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
    await page.goto('/#' + address)
    await expect(page.locator('.exception-page__code')).toHaveText('404')
    await expect(posts).toHaveCount(0)
    await expect(page.getByText(sections.comments.description, { exact: true })).toHaveCount(0)
  }
  await page.reload()
  await expect(page.locator('.exception-page__code')).toHaveText('404')
  expect(failures).toEqual([])
})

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
  await expect(page.getByText('结合原动态审核评论与回复，处理待审或已发布的内容。')).toBeVisible()
  await page.goto('/#/system/menus')
  await expect(page.getByRole('heading', { name: '菜单管理', exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: '所属应用' })).toHaveCount(0)

  const row = page.getByRole('row').filter({ hasText: '/community/posts' })
  const protectedRow = page.getByRole('row').filter({ hasText: '/overview' })
  await protectedRow.getByRole('button', { name: '更多操作' }).hover()
  await expect(page.getByText('编辑菜单', { exact: true })).toBeVisible()
  await expect(page.getByText('停用菜单', { exact: true })).toHaveCount(0)
  await page.getByRole('heading', { name: '菜单管理', exact: true }).hover()
  await expect(page.getByRole('menuitem', { name: '编辑菜单' })).not.toBeVisible()
  await row.getByRole('button', { name: '查看钓友圈' }).click()
  const drawer = page.getByRole('dialog', { name: /菜单详情/ })
  await expect(
    drawer
      .getByRole('tabpanel', { name: '基础定义与路由' })
      .getByText('Fishing_posts', { exact: true })
  ).toBeVisible()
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
  await row.getByRole('button', { name: '更多操作' }).hover()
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
  await expect
    .poll(async () => (await page.locator('.layout-sidebar').boundingBox())?.width ?? Infinity)
    .toBeLessThan(100)
  await expect(row.locator('.art-button-more')).toHaveAttribute('data-trigger', 'hover')
  await row.getByRole('button', { name: '更多操作' }).hover()
  await page.getByText('编辑菜单', { exact: true }).click()
  await expect(page.getByRole('dialog').last()).toBeVisible()
  await page.screenshot({ path: '.artifacts/menu-edit-compact.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog').last()).not.toBeVisible()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/community/posts')
  await expect(page.getByRole('heading', { name: '社区审核', exact: true })).toBeVisible()

  await page.goto('/#/system/menus')
  await row.getByRole('button', { name: '更多操作' }).hover()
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
  await row.getByRole('button', { name: '更多操作' }).hover()
  await page.getByText('编辑菜单', { exact: true }).click()
  dialog = page.getByRole('dialog').last()
  await dialog.getByRole('tab', { name: '页面行为' }).click()
  await expect(dialog.getByRole('switch', { name: '隐藏菜单' })).toBeChecked()
  await switchControl(page, '是否启用').click({ timeout: 10000 })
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
  await expect(page.getByRole('button', { name: '树形排序' })).toBeVisible()
  const guide = page.getByRole('button', { name: '知道了', exact: true })
  if (await guide.isVisible()) await guide.click()
  await page.getByRole('button', { name: '树形排序' }).click()
  const dialog = page.getByRole('dialog', { name: '树形拖拽排序' })
  const menuNode = (name: string) =>
    dialog.locator('.el-tree-node__content').filter({ has: page.getByText(name, { exact: true }) })
  const labels = dialog.locator('.menu-tree-sort__node-copy strong')
  const search = dialog.getByPlaceholder('搜索菜单名称或权限标识')
  const reason = page.getByPlaceholder('填写排序变更原因')
  const prompt = page.getByRole('dialog').filter({ has: reason })
  const save = prompt.getByRole('button', { name: '保存顺序' })
  const dragSpots = () =>
    menuNode('钓位管理').dragTo(menuNode('钓友圈'), { targetPosition: { x: 80, y: 5 } })

  await expect(dialog.getByText('按真实树结构调整菜单')).toBeVisible()
  await expect(dialog.getByText('同级目录')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /上移|下移/ })).toHaveCount(0)
  await expect(reason).not.toBeVisible()
  await expect(menuNode('钓友管理')).toBeVisible()
  await page.screenshot({ path: '.artifacts/fishing-menu-sort-dialog.png', animations: 'disabled' })
  await dialog.getByRole('button', { name: '全部收起' }).click()
  await expect(menuNode('钓友管理')).not.toBeVisible()
  await dialog.getByRole('button', { name: '全部展开' }).click()
  await expect(menuNode('钓友管理')).toBeVisible()
  await search.fill('钓友圈')
  await expect(dialog.getByText('排序已暂停')).toBeVisible()
  await expect(menuNode('钓位管理')).not.toBeVisible()
  await search.clear()
  await expect(menuNode('钓位管理')).toBeVisible()

  await menuNode('钓位管理').dragTo(menuNode('钓友管理'), { targetPosition: { x: 80, y: 5 } })
  await expect(reason).not.toBeVisible()
  await expect(labels.nth(2)).toHaveText('钓位管理')

  await dragSpots()
  await save.click()
  await expect(prompt.getByText('原因不能为空')).toBeVisible()
  await prompt.getByRole('button', { name: '取消' }).click()
  await expect(reason).not.toBeVisible()
  await expect(labels.nth(1)).toHaveText('钓友圈')

  navigation.conflict = true
  await dragSpots()
  await reason.fill('验证排序版本冲突')
  await save.click()
  await expect(page.getByText('该菜单已在其他会话修改，请刷新后重新编辑。')).toBeVisible()
  await expect(labels.nth(1)).toHaveText('钓友圈')
  expect(calls.filter((call) => call.action === 'reorder_menu')).toHaveLength(0)

  navigation.conflict = false
  await dragSpots()
  await reason.fill('合并日常菜单入口排序')
  await save.click()
  await expect(dialog).not.toBeVisible()
  expect(calls.find((call) => call.action === 'reorder_menu')).toMatchObject({
    ids: ['overview', 'spots', 'posts', 'reports', 'system'],
    versions: { overview: 1, spots: 1, posts: 1, reports: 1, system: 1 },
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
  await expect(dialog.locator('.el-form-item__error')).toHaveCount(0)
  await page.screenshot({
    path: '.artifacts/fishing-menu-add-directory.png',
    animations: 'disabled'
  })
  await page.setViewportSize({ width: 960, height: 800 })
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeInViewport()
  await page.screenshot({ path: '.artifacts/fishing-menu-add-compact.png', animations: 'disabled' })
  await page.setViewportSize(desktop)
  await dialog.getByPlaceholder('输入目录名称').fill('新运营目录')
  await checkMenuRequiredField(
    dialog,
    dialog.getByPlaceholder('输入 2–30 位小写英文字母'),
    '请填写地址标识',
    'operations',
    'clear'
  )
  await expect(dialog.locator('[data-art-form-item-key="path"] input')).toHaveValue(
    '/fishingmenu/operations'
  )
  await expect(dialog.locator('[data-art-form-item-key="component"] input')).toHaveValue(
    '/index/index'
  )
  await checkMenuRequiredField(
    dialog,
    dialog.getByPlaceholder('填写菜单变更原因'),
    '请填写变更说明',
    '验证运营菜单归类',
    'clear'
  )
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).not.toBeVisible()

  const directory = page.getByRole('row').filter({
    has: page.getByText('/fishingmenu/operations', { exact: true })
  })
  const posts = page.getByRole('row').filter({
    has: page.getByText('/community/posts', { exact: true })
  })
  await expect(directory).toBeVisible()
  await posts.getByRole('button', { name: '更多操作' }).hover()
  await page.getByRole('menuitem', { name: '移动菜单' }).click()
  dialog = page.getByRole('dialog', { name: '移动菜单 · 钓友圈' })
  await expect(dialog.getByText(/页面地址 \/community\/posts 保持不变/)).toBeVisible()
  await expect(dialog.locator('[data-art-form-item-key="component"] input')).toHaveValue(
    '/fishing/community/posts'
  )
  await dialog.locator('.el-select:visible').click()
  await page.getByRole('option', { name: '新运营目录', exact: true }).click()
  await dialog.getByPlaceholder('填写菜单变更原因').fill('归到新运营目录')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await directory.getByRole('button', { name: '展开当前行' }).click()
  await expect(posts).toBeVisible()

  await directory.getByRole('button', { name: '更多操作' }).hover()
  await expect(page.getByRole('menuitem', { name: '停用菜单' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: '删除目录' }).click()
  await expect(page.getByText(/请先移出：钓友圈/)).toBeVisible()
  await expect(page.getByRole('dialog', { name: '删除目录' })).toHaveCount(0)

  await page.goto('/#/community/comments', { waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page).toHaveURL(/#\/community\/posts\?tab=comments/)
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page.getByText('结合原动态审核评论与回复，处理待审或已发布的内容。')).toBeVisible()
  await page.goto('/#/system/menus', { waitUntil: 'domcontentloaded', timeout: 45000 })
  await directory.getByRole('button', { name: '展开当前行' }).click()
  await posts.getByRole('button', { name: '更多操作' }).hover()
  await page.getByRole('menuitem', { name: '移动菜单' }).click()
  dialog = page.getByRole('dialog', { name: '移动菜单 · 钓友圈' })
  await dialog.locator('.el-select:visible').click()
  await page.getByRole('option', { name: '顶级菜单', exact: true }).click()
  await dialog.getByPlaceholder('填写菜单变更原因').fill('恢复原目录位置')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(directory.getByRole('button', { name: /当前行/ })).toHaveCount(0)

  await directory.getByRole('button', { name: '更多操作' }).hover()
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
  await mapFixture(page, 'denied')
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
  await expect(page.getByText(/定位权限未开启/)).toBeVisible({ timeout: 6000 })
  await expect(page.getByRole('button', { name: '重新定位' })).toBeVisible()
  await expect(page.getByText('可以垂钓').first()).toBeVisible()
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
  await page.goto('/#/overview')
  await expect(page.getByText('社区概况', { exact: true })).toBeVisible()
  await page.goto('/#/system/roles')
  await expect(page.locator('.exception-page__code')).toHaveText('404')
  await expect(page.getByRole('heading', { name: '角色管理', exact: true })).toHaveCount(0)
  await page.goto('/#/system/security')
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible()
  await page.getByRole('button', { name: '退出登录' }).click()
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  await page.goto('/#/system/menus')
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  expect(failures).toEqual([])
})

for (const withPhoto of [false, true]) {
  test(`a flagged ${withPhoto ? 'image' : 'text'} comment waits for manual review and stays unpublished when returned`, async ({
    page
  }) => {
    const { state, calls, failures } = await intercept(page)
    state.comments = true
    state.threadStatus = 'pending'
    state.showMedia = withPhoto
    state.reviewPhase = withPhoto ? 'manual' : 'automatic'
    await openMenuFixture(page, '/#/community/posts')
    await dismissGuide(page)
    await page.getByRole('button', { name: '查看评论，5 条' }).click()
    const comment = page.getByRole('row').filter({ hasText: threadText })
    if (!withPhoto) {
      await expect(comment.getByText('AI 审核中')).toBeVisible()
      state.reviewPhase = 'manual'
    }
    await expect(comment.getByText('待人工复核')).toBeVisible()
    await expect(comment.getByRole('button', { name: '回复' })).toHaveCount(0)
    await comment.getByRole('button', { name: '审核发布' }).click()
    const review = page
      .locator('.el-drawer:visible')
      .filter({ has: page.getByText('处理决定', { exact: true }) })
    await expect(
      review.getByText(withPhoto ? '包含图片或视频，请人工审核' : '内容可能违规，请人工复核')
    ).toBeVisible()
    await review.locator('.el-select').click()
    await page.getByRole('option', { name: /退回/ }).click()
    const decline = review.getByRole('button', { name: /退回/ })
    await expect(decline).toBeDisabled()
    expect(calls).toHaveLength(0)
    if (withPhoto) {
      await expect(review.getByRole('button', { name: '预览图片 1' })).toBeVisible()
      await review.getByText('图片 1', { exact: true }).click()
    }
    await review.locator('textarea').fill('经核对，退回本次提交')
    await decline.click()
    await expect(review).not.toBeVisible()
    await expect(comment.getByText('已退回', { exact: true })).toBeVisible()
    await expect(comment.getByRole('button', { name: '回复' })).toHaveCount(0)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      id: threadEntryId,
      type: 'comment',
      decision: 'rejected',
      reason: '经核对，退回本次提交',
      revision: 2
    })
    if (withPhoto) expect(calls[0].blocked_images).toEqual([threadEntryId])
    else expect(calls[0]).not.toHaveProperty('blocked_images')
    expect(failures).toEqual([])
  })
}
