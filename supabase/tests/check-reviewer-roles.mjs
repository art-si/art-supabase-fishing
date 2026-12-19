// Isolated PGlite only. Usage: node supabase/tests/check-reviewer-roles.mjs PATH_TO_PGLITE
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
    '20261219044426_fishing_console_reviewer_roles.sql',
    '20261219051836_fishing_console_custom_reviewer_roles.sql'
  ]) {
    await db.exec('begin')
    await db.exec(await read('../migrations/' + file))
    await db.exec('commit')
  }

  assert.equal(
    (await rpc(owner, 'fishing_console_menus', 'manage')).some((row) => row.id === 'roles'),
    false
  )
  assert.equal(
    (
      await rpc(owner, 'fishing_console_menus', 'navigation', { supportsRoleManagement: true })
    ).some((row) => row.id === 'roles'),
    true
  )
  const initial = await rpc(reviewer, 'fishing_admin', 'session')
  assert.equal(initial.reviewerMenuRevision, 1)
  assert.deepEqual(initial.pages, ['posts', 'comments', 'reports', 'updates', 'spots', 'history'])
  assert.deepEqual(await rpc(reviewer, 'fishing_admin', 'list', { section: 'spots' }), {
    allowed: true
  })
  await assert.rejects(rpc(reviewer, 'fishing_console_roles', 'list'), /ROLE_FORBIDDEN/)
  const snapshot = await rpc(owner, 'fishing_console_roles', 'list')
  assert.equal(snapshot.canAssign, true)
  assert.equal(snapshot.menuCatalog.length, 6)
  await db.query('insert into fishing_private.moderators values($1);', [otherOwner])
  await db.query('insert into fishing_private.site_owners values($1);', [otherOwner])
  assert.equal((await rpc(otherOwner, 'fishing_console_roles', 'list')).canAssign, false)
  const payload = {
    role: 'reviewer',
    menuIds: ['posts'],
    version: snapshot.reviewerVersion,
    menuCatalog: snapshot.menuCatalog,
    reason: 'Isolated test',
    request_id: request
  }
  await assert.rejects(
    rpc(otherOwner, 'fishing_console_roles', 'assign', payload),
    /CONFIGURATION_FORBIDDEN/
  )
  await assert.rejects(
    rpc(owner, 'fishing_console_roles', 'assign', { ...payload, menuIds: ['users'] }),
    /INVALID_INPUT/
  )
  await assert.rejects(
    rpc(owner, 'fishing_console_roles', 'assign', { ...payload, menuCatalog: [] }),
    /ROLE_CONFLICT/
  )
  assert.deepEqual(await rpc(owner, 'fishing_console_roles', 'assign', payload), { ok: true })
  assert.deepEqual(await rpc(owner, 'fishing_console_roles', 'assign', payload), { ok: true })
  await assert.rejects(
    rpc(owner, 'fishing_console_roles', 'assign', { ...payload, reason: 'different' }),
    /EDIT_REQUEST_REUSED/
  )
  await assert.rejects(
    rpc(owner, 'fishing_console_roles', 'assign', {
      ...payload,
      request_id: '22222222-2222-4222-8222-222222222222'
    }),
    /ROLE_CONFLICT/
  )
  const nav = await rpc(reviewer, 'fishing_console_menus', 'navigation', {
    supportsRoleManagement: true
  })
  assert.deepEqual(nav.map((menu) => menu.id).sort(), ['overview', 'posts', 'security', 'system'])
  const next = await rpc(reviewer, 'fishing_admin', 'session')
  assert.deepEqual(next.pages, ['posts', 'comments', 'reports', 'updates'])
  assert.equal(next.reviewerMenuRevision, 2)
  for (const action of ['list', 'item', 'change']) {
    await assert.rejects(rpc(reviewer, 'fishing_admin', action, { section: 'spots' }), /FORBIDDEN/)
  }
  assert.deepEqual(await rpc(owner, 'fishing_admin', 'list', { section: 'spots' }), {
    allowed: true
  })
  assert.equal(
    (await db.query('select count(*)::int n from fishing_private.console_reviewer_role_audit'))
      .rows[0].n,
    1
  )
  const acls = (
    await db.query(
      "select has_function_privilege('anon','public.fishing_console_roles(text,jsonb)','EXECUTE') as anon, has_table_privilege('authenticated','fishing_private.console_reviewer_role','SELECT') as direct"
    )
  ).rows[0]
  assert.deepEqual(acls, { anon: false, direct: false })
  console.log(
    'PASS role assignment, owner isolation, navigation/API intersection, replay, conflicts and old client compatibility'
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
