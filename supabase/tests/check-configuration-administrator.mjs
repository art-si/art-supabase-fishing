// Isolated PGlite only; this never connects to Supabase or external databases.
// From the repo on Windows PowerShell:
//   $sandbox = Join-Path $env:TEMP 'fishing-configuration-policy-test'
//   npm install --prefix $sandbox --no-save @electric-sql/pglite@0.3.14
//   node supabase/tests/check-configuration-administrator.mjs $sandbox
//
// Production: after separate authorization and verified-owner preflight, set
// fishing.approved_configuration_admin with SET LOCAL in the same transaction
// as the migration. Do not put the approved UUID in the repository.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

if (!process.argv[2]) throw new Error('Pass the isolated PGlite install directory.')
const externalRequire = createRequire(resolve(process.argv[2], 'package.json'))
const { PGlite } = externalRequire('@electric-sql/pglite')
const db = new PGlite()
const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')
const owner = '00000000-0000-4000-8000-000000000001'
const otherOwner = '00000000-0000-4000-8000-000000000002'

async function readWrappers() {
  return (await db.query(
    `select
       pg_get_functiondef('public.fishing_admin(text,jsonb)'::regprocedure) as admin_definition,
       pg_get_functiondef('public.fishing_console_menus(text,jsonb)'::regprocedure) as menu_definition,
       has_function_privilege('authenticated','public.fishing_admin(text,jsonb)','execute') as admin_authenticated,
       has_function_privilege('anon','public.fishing_admin(text,jsonb)','execute') as admin_anon,
       has_function_privilege('authenticated','public.fishing_console_menus(text,jsonb)','execute') as menu_authenticated,
       has_function_privilege('anon','public.fishing_console_menus(text,jsonb)','execute') as menu_anon`
  )).rows
}

try {
  for (const path of [
    './fixtures/console-navigation-fixture.sql',
    './fixtures/configuration-administrator-fixture.sql',
    '../migrations/20261219023247_fishing_console_navigation.sql'
  ]) await db.exec(await read(path))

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

  const before = await readWrappers()
  const migration = await read('../migrations/20261219025314_fishing_configuration_administrator.sql')
  await db.exec('begin')
  await db.exec("set local fishing.approved_configuration_admin = '" + otherOwner + "'")
  await assert.rejects(db.exec(migration), /no longer matches the sole site owner/)
  await db.exec('rollback')
  assert.equal((await db.query(
    "select to_regclass('fishing_private.platform_configuration_admin') is null as absent"
  )).rows[0].absent, true)

  // Keep the default available for empty local fixtures, not production bridging.
  await db.exec('begin')
  await db.exec(migration)
  await db.exec('rollback')

  await db.exec('begin')
  await db.exec("set local fishing.approved_configuration_admin = '" + owner + "'")
  await db.exec(migration)
  await db.exec('commit')
  assert.deepEqual(await readWrappers(), before)

  for (const path of ['./console-navigation.sql', './configuration-administrator.sql']) {
    await db.exec(await read(path))
    console.log('PASS ' + path)
  }
  console.log('PASS deployment UUID assertion, rollback and unchanged public RPC contracts')

  const orderingMigration = await read('../migrations/20261219034308_fishing_console_sibling_order.sql')
  await db.exec('begin')
  await db.exec("set local role authenticated")
  await db.exec("set local request.jwt.claim.sub = '" + owner + "'")
  await db.query("select public.fishing_console_menus('save',$1::jsonb)", [
    JSON.stringify({
      id: 'posts',
      version: 1,
      title: 'Existing synthetic edit',
      icon: 'ri:chat-1-line',
      sort: 20,
      enabled: true,
      hidden: false,
      reason: 'Verify timestamp backfill from existing audit',
      request_id: '00000000-0000-4000-8000-000000000605'
    })
  ])
  await db.exec('reset role')
  await db.exec(orderingMigration)
  assert.deepEqual((await db.query(
    "select m.updated_at=a.created_at as matches from fishing_private.console_menu m join fishing_private.console_menu_audit a on a.menu_id=m.id where m.id='posts'"
  )).rows, [{ matches: true }])
  await db.exec('rollback')

  await db.exec('begin')
  await db.exec(orderingMigration)
  await db.exec('commit')
  assert.deepEqual(await readWrappers(), before)
  await db.exec(await read('./console-menu-sibling-order.sql'))
  console.log('PASS sibling ordering, idempotency, visibility, and unchanged public RPC contracts')

  await db.exec('begin')
  await db.exec(await read('../migrations/20261219034347_fishing_console_menu_lifecycle.sql'))
  await db.exec('commit')
  assert.deepEqual(await readWrappers(), before)
  await db.exec(await read('./console-menu-lifecycle.sql'))
  console.log('PASS menu lifecycle, sibling versions, protected identifiers and retained audit')
} finally {
  await db.close()
}
