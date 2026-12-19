const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'no-store'
}
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const reply = (status: number, files: { id: string; url: string }[] = []) =>
  Response.json({ files }, { status, headers: cors })

export function createMediaHandler(base: string, anon: string, key: string, send = fetch) {
  return async (request: Request) => {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
    if (request.method !== 'POST') return reply(405)
    const authorization = request.headers.get('authorization') || ''
    if (!/^Bearer \S+$/i.test(authorization)) return reply(401)
    const input = await request.json().catch(() => null)
    const ids: unknown = input?.ids
    if (
      !Array.isArray(ids) ||
      Object.keys(input).length !== 1 ||
      !ids.length ||
      ids.length > 100 ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => typeof id !== 'string' || !uuid.test(id))
    )
      return reply(400)
    const options = { redirect: 'error', signal: AbortSignal.timeout(8500) } as const
    const headers = { apikey: anon, authorization, 'Content-Type': 'application/json' }
    try {
      // Validate the session with Auth, then use its own privileges for every ID.
      const user = await send(base + '/auth/v1/user', { ...options, headers })
      if (!user.ok || !(await user.json()).id) return reply(401)
      const allowed = await send(base + '/rest/v1/rpc/fishing_admin_media_paths', {
        ...options,
        headers,
        method: 'POST',
        body: JSON.stringify({ ids })
      })
      if (!allowed.ok) return reply(403)
      const paths = new Map<string, string>()
      for (const { id, path } of await allowed.json()) {
        if (
          ids.includes(id) &&
          typeof path === 'string' &&
          /^[a-z0-9_-]+\/[a-z0-9_-]+\.(jpg|jpeg|png|webp|mp4)$/i.test(path)
        )
          paths.set(path, id)
      }
      if (!paths.size) return reply(200)
      // Storage alone uses server privileges. No caller-supplied path is accepted.
      const signed = await send(base + '/storage/v1/object/sign/fishing-media', {
        ...options,
        method: 'POST',
        headers: {
          apikey: key,
          authorization: 'Bearer ' + key,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ expiresIn: 300, paths: [...paths.keys()] })
      })
      if (!signed.ok) return reply(502)
      const files = []
      for (const { path, signedURL, error } of await signed.json()) {
        const id = paths.get(path)
        if (
          id &&
          !error &&
          typeof signedURL === 'string' &&
          signedURL.startsWith('/object/sign/fishing-media/' + path + '?')
        )
          files.push({ id, url: base + '/storage/v1' + signedURL })
      }
      return reply(200, files)
    } catch {
      return reply(503)
    }
  }
}
