import { createMediaHandler } from './handler.ts'

const base = Deno.env.get('SUPABASE_URL')
const anon = Deno.env.get('SUPABASE_ANON_KEY')
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
if (base !== 'https://jupuypvmgjpnpntfetqv.supabase.co' || !anon || !key)
  throw new Error('Fishing media configuration unavailable')

Deno.serve(createMediaHandler(base, anon, key))
