import assert from 'node:assert/strict'
import test from 'node:test'
import { activeMenuRows, decodeConsoleMenus } from '../../src/domain/navigation'
import { initialMenus } from '../fixtures/navigation'

test('navigation validates backend rows and keeps menu metadata/order', () => {
  const rows = initialMenus()
  const posts = rows.find((row) => row.id === 'posts')!
  Object.assign(posts, { title: '社区审核', sort: 1, hidden: true, icon: 'ri:history-line' })
  const next = decodeConsoleMenus(rows)
  const registered = activeMenuRows(next, { owner: true, pages: ['comments', 'history'] })
  assert.deepEqual(registered[0], posts)
  assert.equal(
    registered.some((row) => row.id === 'spots'),
    false
  )
  assert.equal(
    registered.some((row) => row.id === 'menus'),
    true
  )
  assert.equal(
    registered.some((row) => row.id === 'security'),
    false
  )
  posts.enabled = false
  assert.equal(
    activeMenuRows(decodeConsoleMenus(rows), {
      owner: false,
      pages: ['comments', 'users']
    }).some((row) => row.id === 'posts' || row.id === 'menus' || row.id === 'users'),
    false
  )
})

test('navigation rejects unsafe and broken registry inputs rather than using static data', () => {
  assert.throws(() => decodeConsoleMenus([]), /INVALID_NAVIGATION/)
  for (const bad of [
    { component: '/system/settings' },
    { component: '/fishing/menu', scope: 'staff' },
    { path: '//external.invalid' },
    { path: '/auth/login' },
    { name: 'Account' },
    { parentId: 'unknown' },
    { parentId: 'spots' },
    { name: 'Overview' },
    { sort: -1 },
    { icon: 'https://external.invalid/icon.svg' }
  ]) {
    const rows = initialMenus()
    Object.assign(
      rows.find((row) => row.id === 'posts')!,
      bad
    )
    assert.throws(() => decodeConsoleMenus(rows), /INVALID_NAVIGATION/)
  }
  const locked = initialMenus()
  locked[0].hidden = true
  assert.throws(() => decodeConsoleMenus(locked), /INVALID_NAVIGATION/)
})

test('menu audit time is optional and cannot block route decoding', () => {
  const rows = initialMenus()
  rows[0].updatedAt = '2026-12-19T03:09:12.000Z'
  rows[1].updatedAt = 'not-a-date'
  const decoded = decodeConsoleMenus(rows)
  assert.equal(decoded.find((row) => row.id === rows[0].id)?.updatedAt, rows[0].updatedAt)
  assert.equal(decoded.find((row) => row.id === rows[1].id)?.updatedAt, undefined)
})

test('role configuration is restricted to the canonical owner-only route', () => {
  const rows = initialMenus()
  const role = rows.find((row) => row.id === 'roles')!
  const decoded = decodeConsoleMenus(rows)
  assert.equal(
    activeMenuRows(decoded, { owner: true, pages: [] }).some((row) => row.id === 'roles'),
    true
  )
  assert.equal(
    activeMenuRows(decoded, { owner: false, pages: [] }).some((row) => row.id === 'roles'),
    false
  )
  for (const bad of [{ scope: 'staff' }, { path: '/random' }, { protected: false }])
    assert.throws(
      () => decodeConsoleMenus(rows.map((row) => (row === role ? { ...role, ...bad } : row))),
      /INVALID_NAVIGATION/
    )
})

test('legacy menus and published views resolve to the same nested entry', () => {
  const menus = initialMenus()
  const old = menus.map((row) => {
    const { id, component } = row
    return {
      ...row,
      canonicalPath: undefined,
      routeEditable: undefined,
      viewOptions: undefined,
      component:
        component === '/index/index'
          ? component
          : ['posts', 'spots', 'reports', 'users', 'history'].includes(id)
            ? '/fishing/catalog'
            : '/fishing/' + (id === 'menus' ? 'menu' : id)
    }
  })
  const actual = decodeConsoleMenus(old)
  assert.deepEqual(
    actual.map((item) => item.component),
    decodeConsoleMenus(menus).map((item) => item.component)
  )
  assert.ok(actual.every((item) => !item.routeEditable))
})

test('navigation accepts new addresses and rejects cross-page bindings or occupied bookmarks', () => {
  const rows = initialMenus()
  const posts = rows.find((row) => row.id === 'posts')!
  posts.path = '/community/feed'
  posts.component = '/fishing/community/posts/index'
  assert.equal(decodeConsoleMenus(rows).find((row) => row.id === 'posts')?.path, posts.path)
  const spots = rows.find((row) => row.id === 'spots')!
  spots.path = '/community/posts'
  assert.throws(() => decodeConsoleMenus(rows), /INVALID_NAVIGATION/)
  spots.path = '/waters/spots'
  posts.component = '/fishing/system/menus'
  assert.throws(() => decodeConsoleMenus(rows), /INVALID_NAVIGATION/)
})
