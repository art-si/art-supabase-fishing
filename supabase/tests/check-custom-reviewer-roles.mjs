// Isolated PGlite only. Usage: node supabase/tests/check-custom-reviewer-roles.mjs PATH_TO_PGLITE
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'

if (!process.argv[2]) throw new Error('Specify an isolated PGlite directory.')
const requireFrom = createRequire(resolve(process.argv[2], 'package.json'))
const { PGlite } = requireFrom('@electric-sql/pglite')
const db = new PGlite()
const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')
const owner = '00000000-0000-4000-8000-000000000001'
const reviewer = '00000000-0000-4000-8000-000000000002'
const otherOwner = '00000000-0000-4000-8000-000000000003'
const request = '11111111-1111-4111-8111-111111111111'

async function rpc(uid, fn, action, payload = {}) {
  await db.exec('begin')
  try {
    await db.exec('set local role authenticated')
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid])
    const result = await db.query('select public.' + fn + '($1,$2::jsonb) result', [
      action,
      JSON.stringify(payload)
    ])
    await db.exec('commit')
    return result.rows[0].result
  } catch (err) {
    await db.exec('rollback')
    throw err
  }
}

try {
  await db.exec(await read('./fixtures/console-navigation-fixture.sql'))
  await db.exec(await read('./fixtures/configuration-administrator-fixture.sql'))
  // Exercise the same splice anchors and effective section guard as the production console API.
  await db.exec(await read('./fixtures/reviewer-roles-console-api-fixture.sql'))
  await db.exec(await read('../migrations/20261219023247_fishing_console_navigation.sql'))
  for (const [file, name] of [
    ['20261218092500_fishing_shared_dictionaries.sql', 'save_option'],
    ['20261218111900_fishing_dictionary_directories.sql', 'update_fixed_option']
  ]) {
    const source = await read('../migrations/' + file)
    const start = source.indexOf('create function fishing_private.' + name + '(')
    const revoke = source.indexOf('revoke all on function fishing_private.' + name, start)
    assert(start >= 0 && revoke > start, 'Historical implementation changed: ' + name)
    await db.exec(source.slice(start, source.indexOf(';', revoke) + 1))
  }
  for (const file of [
    '20261219025314_fishing_configuration_administrator.sql',
    '20261219034308_fishing_console_sibling_order.sql',
    '20261219034347_fishing_console_menu_lifecycle.sql',
    '20261219044410_fishing_console_custom_dictionaries.sql',
  '20261219044426_fishing_console_reviewer_roles.sql'
  ]) {
    await db.exec('begin')
    await db.exec(await read('../migrations/' + file))
    await db.exec('commit')
  }

  const banned = '00000000-0000-4000-8000-000000000004'
  const ordinary = '00000000-0000-4000-8000-000000000005'
  await db.exec(
    'create table auth.users(id uuid primary key, deleted_at timestamptz, banned_until timestamptz)'
  )
  for (const [id, active, moderator] of [
    [owner, true, false],
    [reviewer, true, false],
    [otherOwner, true, true],
    [banned, false, true],
    [ordinary, true, false]
  ]) {
    await db.query(
      "insert into auth.users values($1,null,case when $2 then null else 'infinity'::timestamptz end)",
      [id, active]
    )
    if (moderator) await db.query('insert into fishing_private.moderators values($1)', [id])
  }
  await db.query('insert into fishing_private.site_owners values($1)', [otherOwner])
  await db.exec('begin')
  await db.exec(
    await read('../migrations/20261219051836_fishing_console_custom_reviewer_roles.sql')
  )
  await db.exec('commit')

  const platformSession = await rpc(owner, 'fishing_admin', 'session')
  for (const capability of ['menuOrdering', 'menuLifecycle', 'dictionaryManagement']) {
    assert.equal(platformSession[capability], true, 'Migration chain removed ' + capability)
  }
  const fn = 'fishing_console_roles'
  const act = (action, payload = {}) => rpc(owner, fn, action, payload)
  const mutation = (seq, values) => ({
    reason: 'Isolated configuration audit',
    request_id: '20000000-0000-4000-8000-' + String(seq).padStart(12, '0'),
    ...values
  })
  const create = mutation(1, { name: 'Synthetic role', menuIds: ['posts'] })
  assert.equal((await act('list')).supportsCustomReviewerRoles, true)
  assert.deepEqual(await act('custom_list'), { roles: [], eligibleModeratorIds: [reviewer] })
  await assert.rejects(rpc(reviewer, fn, 'custom_list'), /ROLE_FORBIDDEN/)
  await assert.rejects(rpc(otherOwner, fn, 'custom_create', create), /CONFIGURATION_FORBIDDEN/)
  const { id } = await act('custom_create', create)
  assert.deepEqual(await act('custom_create', create), { ok: true, id })
  await assert.rejects(act('custom_create', { ...create, reason: 'new' }), /EDIT_REQUEST_REUSED/)
  await assert.rejects(
    act('custom_create', mutation(2, { name: 'SYNTHETIC ROLE', menuIds: [] })),
    /ROLE_NAME_EXISTS/
  )
  await assert.rejects(
    act('custom_create', mutation(2, { name: 'Other', menuIds: ['menus'] })),
    /INVALID_INPUT/
  )

  assert.deepEqual(
    await act(
      'custom_update',
      mutation(12, { id, version: 1, name: 'Renamed reviewer', menuIds: ['posts'] })
    ),
    { ok: true, id }
  )
  assert.equal((await act('custom_list')).roles[0].name, 'Renamed reviewer')
  for (const disallowed of [owner, otherOwner, banned, ordinary]) {
    await assert.rejects(
      act('custom_members', mutation(3, { id, version: 2, members: [disallowed] })),
      /ROLE_MEMBER_UNAVAILABLE/
    )
  }
  assert.deepEqual(
    await act('custom_members', mutation(4, { id, version: 2, members: [reviewer] })),
    { ok: true, id }
  )
  assert.deepEqual((await rpc(reviewer, 'fishing_admin', 'session')).pages, [
    'posts',
    'comments',
    'reports',
    'updates'
  ])
  for (const action of ['list', 'item', 'change'])
    await assert.rejects(rpc(reviewer, 'fishing_admin', action, { section: 'spots' }), /FORBIDDEN/)
  assert(
    !(await rpc(reviewer, 'fishing_console_menus', 'navigation')).some((row) => row.id === 'spots')
  )
  assert.deepEqual(await rpc(otherOwner, 'fishing_admin', 'list', { section: 'spots' }), {
    allowed: true
  })
  await assert.rejects(act('custom_delete', mutation(5, { id, version: 3 })), /ROLE_IN_USE/)
  await assert.rejects(
    act('custom_update', mutation(5, { id, version: 1, menuIds: [], name: 'Old' })),
    /ROLE_CONFLICT/
  )

  const separate = (
    await act('custom_create', mutation(6, { name: 'Second role', menuIds: ['spots'] }))
  ).id
  await assert.rejects(
    act('custom_members', mutation(7, { id: separate, version: 1, members: [reviewer] })),
    /ROLE_MEMBER_CONFLICT/
  )

  const global = await act('list')
  await act(
    'assign',
    mutation(8, {
      role: 'reviewer',
      menuIds: ['spots'],
      version: global.reviewerVersion,
      menuCatalog: global.menuCatalog
    })
  )
  assert.deepEqual((await rpc(reviewer, 'fishing_admin', 'session')).pages, [])
  await assert.rejects(
    act('custom_update', mutation(9, { id, version: 3, name: 'Outside', menuIds: ['posts'] })),
    /ROLE_MENU_OUTSIDE_BASE/
  )
  assert.deepEqual(await act('custom_members', mutation(10, { id, version: 3, members: [] })), {
    ok: true,
    id
  })
  assert.deepEqual((await rpc(reviewer, 'fishing_admin', 'session')).pages, ['spots'])
  assert.deepEqual(await act('custom_delete', mutation(11, { id, version: 4 })), { ok: true, id })
  assert.deepEqual(await act('custom_delete', mutation(11, { id, version: 4 })), { ok: true, id })
  assert.equal(
    (await db.query('select count(*)::int as n from fishing_private.console_custom_reviewer_audit'))
      .rows[0].n,
    6
  )
  assert.equal(
    (
      await db.query(
        "select has_table_privilege('authenticated','fishing_private.console_custom_reviewer_audit','UPDATE') as leaked"
      )
    ).rows[0].leaked,
    false
  )
  console.log(
    'PASS custom reviewer lifecycle, singleton, scoped RPCs, eligible existing moderators, revision and audit'
  )
} catch (error) {
  const position = Number(error.position)
  const around =
    position && typeof error.query === 'string'
      ? error.query.slice(position - 80, position + 80)
      : undefined
  console.error(error.message, around ?? error.where ?? '')
  process.exitCode = 1
} finally {
  await db.close()
}
