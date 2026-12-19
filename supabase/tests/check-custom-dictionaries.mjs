// Run against a fresh PGlite fixture, never against a remote project.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const { PGlite } = createRequire(resolve(process.argv[2], 'package.json'))('@electric-sql/pglite')
const db = new PGlite()
const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')
const owner = '00000000-0000-4000-8000-000000000001'
const reviewer = '00000000-0000-4000-8000-000000000002'
const group = 'custom_fixture'
let sequence = 0
const rid = () => '00000000-0000-4000-8000-' + String(++sequence).padStart(12, '0')
const mutation = (props = {}) => ({
  code: group,
  version: 0,
  label: 'Fixture',
  sort: 10,
  reason: 'Fixture deployment checks',
  request_id: rid(),
  ...props
})
const rpc = async (action, payload = {}) =>
  (
    await db.query('select public.fishing_admin($1,$2::jsonb) as result', [
      action,
      JSON.stringify(payload)
    ])
  ).rows[0].result
try {
  for (const file of ['console-navigation-fixture.sql', 'configuration-administrator-fixture.sql'])
    await db.exec(await read('./fixtures/' + file))
  await db.exec(await read('../migrations/20261219023247_fishing_console_navigation.sql'))
  await db.exec(`alter table fishing_private.dict_type add column name text not null default 'Shared',
    add column sort int not null default 10, add column directory text not null default 'Built-in';
    alter table fishing_private.dictionary add column parent_id text, add column parent_name text;
    create function fishing_private.account_active() returns boolean language sql stable set search_path='' as $active$ select auth.uid() is not null $active$;`)
  for (const [file, name] of [
    ['20261218092500_fishing_shared_dictionaries.sql', 'save_option'],
    ['20261218111900_fishing_dictionary_directories.sql', 'update_fixed_option']
  ]) {
    const source = await read('../migrations/' + file)
    const start = source.indexOf('create function fishing_private.' + name + '(')
    const end = source.indexOf('revoke all on function fishing_private.' + name, start)
    assert(start >= 0 && end > start)
    await db.exec(source.slice(start, source.indexOf(';', end) + 1))
  }
  const history = await read('../migrations/20261218092500_fishing_shared_dictionaries.sql')
  const historyStart = history.indexOf('create function fishing_private.dictionary_list(')
  const historyStop = history.indexOf('-- Free text presets', historyStart)
  await db.exec(
    history
      .slice(historyStart, historyStop)
      .replace("'editable',t.editable", "'directory',t.directory,'editable',t.editable")
  )
  await db.exec(await read('../migrations/20261219025314_fishing_configuration_administrator.sql'))
  await db.exec(await read('../migrations/20261219044410_fishing_console_custom_dictionaries.sql'))

  await db.exec("set role authenticated; set request.jwt.claim.sub = '" + reviewer + "'")
  await assert.rejects(rpc('custom_dictionary_save_type', mutation()), /CONFIGURATION_FORBIDDEN/)
  await assert.rejects(rpc('custom_dictionary_list'), /CONFIGURATION_FORBIDDEN/)
  await db.exec("set request.jwt.claim.sub = '" + owner + "'")
  const create = mutation()
  assert.deepEqual(await rpc('custom_dictionary_save_type', create), { ok: true })
  assert.deepEqual(await rpc('custom_dictionary_save_type', create), { ok: true })
  await assert.rejects(
    rpc('custom_dictionary_save_type', { ...create, label: 'Different' }),
    /EDIT_REQUEST_REUSED/
  )
  await assert.rejects(
    rpc('custom_dictionary_delete_type', mutation({ code: 'fishingMethod', version: 1 })),
    /INVALID_INPUT/
  )
  await rpc('custom_dictionary_save_option', mutation({ value: 'one', status: '1' }))
  await assert.rejects(
    rpc('custom_dictionary_delete_type', mutation({ version: 1 })),
    /DELETE_BLOCKED/
  )
  await assert.rejects(
    rpc('custom_dictionary_save_option', mutation({ value: 'one', status: '0' })),
    /REVIEW_CONFLICT/
  )
  await rpc(
    'custom_dictionary_save_option',
    mutation({ value: 'one', status: '0', version: 1, sort: 20 })
  )
  const custom = await rpc('custom_dictionary_list')
  assert.equal(custom[0].options[0].status, '0')
  assert.equal(custom[0].options[0].sort, 20)
  assert.equal(custom[0].options[0].version, 2)
  const legacy = (await db.query('select public.fishing_dictionaries() as result')).rows[0].result
  assert(legacy.every((row) => row.customManagement === undefined))
  assert.equal((await rpc('session')).dictionaryManagement, true)
  assert(!legacy.some((row) => row.code === group))
  await rpc('custom_dictionary_delete_option', mutation({ value: 'one', version: 2 }))
  await rpc('custom_dictionary_delete_type', mutation({ version: 1 }))
  assert.deepEqual(await rpc('custom_dictionary_list'), [])
  await assert.rejects(
    db.query('select * from fishing_private.console_dictionary_type'),
    /permission denied/
  )
  console.log(
    'PASS custom dictionary isolation, permissions, save, toggle, sort, dependencies, audit and deletion'
  )
} finally {
  await db.close()
}
