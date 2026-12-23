import { createClient } from 'npm:@supabase/supabase-js@2'

export const env = (k: string) => Deno.env.get(k) ?? ''
const dict = (k: string) => { try { return JSON.parse(env(k) || '{}') } catch { return {} } }
// New Supabase projects provide key dictionaries; older ones the single legacy keys.
export const secretKey = () => dict('SUPABASE_SECRET_KEYS').default || env('SUPABASE_SERVICE_ROLE_KEY')

export const admin = () => createClient(env('SUPABASE_URL'), secretKey(), { auth: { persistSession: false, autoRefreshToken: false } })

export const cors = {
  'Access-Control-Allow-Origin': env('APP_ORIGIN') || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-retry-count, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
export class Fail extends Error { constructor(public code: string, public status = 400) { super(code) } }

/** Verifies the caller's session with Supabase Auth, then reads role + active from the database. */
export async function requireStaff(req: Request, roles: string[]) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) throw new Fail('unauthorized', 401)
  const db = admin()
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) throw new Fail('unauthorized', 401)
  const { data: p } = await db.from('profiles').select('id,full_name,role,active').eq('id', data.user.id).maybeSingle()
  if (!p?.active || !roles.includes(p.role)) throw new Fail('forbidden', 403)
  return { db, me: p }
}

export const serve = (fn: (req: Request) => Promise<Response>) => Deno.serve({ port: Number(env('PORT')) || 8000 }, async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  try { return await fn(req) } catch (e) {
    if (e instanceof Fail) return json({ error: e.code }, e.status)
    console.error(e); return json({ error: 'server_error' }, 500)
  }
})
export const safeEqual = (a: string, b: string) => {
  if (!a || a.length !== b.length) return false
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0
}
