import { createClient } from '@supabase/supabase-js'
import { createHmac } from 'node:crypto'
export const URL_ = 'http://localhost:54321', SECRET = 'local-test-secret-local-test-secret-1234'
const b = o => Buffer.from(JSON.stringify(o)).toString('base64url')
export const jwt = role => { const h = b({ alg: 'HS256', typ: 'JWT' }) + '.' + b({ role, iss: 'supabase', exp: 4102444800 }); return h + '.' + createHmac('sha256', SECRET).update(h).digest('base64url') }
export const ANON = jwt('anon'), SERVICE = jwt('service_role')
const opt = { auth: { persistSession: false, autoRefreshToken: false } }
export const client = () => createClient(URL_, ANON, opt)
export const service = () => createClient(URL_, SERVICE, opt)
export const PASS = 'Test-pass-9182'
export const STAFF = { owner: 'خاوەن', manager: 'بەڕێوەبەر', receptionist: 'پێشواز', laundry: 'کارمەند', delivery: 'گەیاندن' }
export async function seedStaff() {
  const s = service(), ids = {}
  for (const [role, name] of Object.entries(STAFF)) {
    const { data, error } = await s.auth.admin.createUser({ email: `${role}@test.local`, password: PASS, email_confirm: true, user_metadata: { full_name: name } })
    if (error) throw error
    ids[role] = data.user.id
    if (role !== 'owner') { const r = await s.from('profiles').update({ role, active: true }).eq('id', data.user.id); if (r.error) throw r.error }
  }
  return ids
}
export async function login(role) { const c = client(); const { error } = await c.auth.signInWithPassword({ email: `${role}@test.local`, password: PASS }); if (error) throw error; return c }
export const ok = r => { if (r.error) throw new Error(`${r.error.message} ${r.error.details ?? ''} ${r.error.code ?? ''}`); return r.data }
