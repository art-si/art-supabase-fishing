import { createReviewHandler } from './handler.ts'

const base = Deno.env.get('SUPABASE_URL')
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
if (base !== 'https://jupuypvmgjpnpntfetqv.supabase.co' || !key)
  throw new Error('Fishing worker configuration unavailable')

Deno.serve(
  createReviewHandler(async (name, args) => {
    const result = await fetch(base + '/rest/v1/rpc/' + name, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + key },
      body: JSON.stringify(args)
    })
    if (!result.ok) throw new Error('Review service unavailable')
    return await result.json()
  })
)
