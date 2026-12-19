import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { createMediaHandler } from '../../supabase/functions/admin-comment-media/handler'

const base = 'https://example.invalid'
const id = randomUUID()
const other = randomUUID()
const path = randomUUID() + '/' + id + '.jpg'
function request(input: unknown, authorization = 'Bearer session') {
  return new Request(base, {
    method: 'POST',
    headers: { authorization },
    body: JSON.stringify(input)
  })
}

test('rejects paths, duplicates, oversize batches and invalid credentials before signing', async () => {
  const calls: string[] = []
  const handler = createMediaHandler(base, 'public', 'server', async (url) => {
    calls.push(String(url))
    return Response.json({}, { status: 401 })
  })
  for (const input of [
    { ids: [id], path },
    { ids: [id, id] },
    { ids: [path] },
    { ids: Array.from({ length: 101 }, () => randomUUID()) }
  ])
    assert.equal((await handler(request(input))).status, 400)
  assert.equal((await handler(request({ ids: [id] }, ''))).status, 401)
  assert.equal((await handler(request({ ids: [id] }))).status, 401)
  assert.deepEqual(calls, [base + '/auth/v1/user'])
})

test('only signs authorized attachments for the active user and rejects stale permissions', async () => {
  let permitted = true
  let signed = 0
  const handler = createMediaHandler(base, 'public', 'server', async (url, options) => {
    const headers = new Headers(options?.headers)
    if (String(url).endsWith('/sign/fishing-media')) {
      signed++
      assert.equal(headers.get('authorization'), 'Bearer server')
      assert.deepEqual(JSON.parse(String(options?.body)), { expiresIn: 300, paths: [path] })
      return Response.json([
        { path, signedURL: '/object/sign/fishing-media/' + path + '?test' },
        { path, signedURL: 'https://example.invalid/other' },
        { path: 'other', signedURL: '/object/sign/fishing-media/other?test' }
      ])
    }
    assert.equal(headers.get('apikey'), 'public')
    assert.equal(headers.get('authorization'), 'Bearer session')
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: other })
    assert.equal(String(url), base + '/rest/v1/rpc/fishing_admin_media_paths')
    assert.deepEqual(JSON.parse(String(options?.body)), { ids: [id] })
    return permitted
      ? Response.json([
          { id, path },
          { id: other, path: 'other/file.jpg' }
        ])
      : Response.json({}, { status: 403 })
  })
  const response = await handler(request({ ids: [id] }))
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), {
    files: [{ id, url: base + '/storage/v1/object/sign/fishing-media/' + path + '?test' }]
  })
  permitted = false
  assert.equal((await handler(request({ ids: [id] }))).status, 403)
  assert.equal(signed, 1)
})
