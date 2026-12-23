// Owner only: create staff accounts, reset passwords, block or unblock sign-in.
import { Fail, json, requireStaff, serve } from '../_shared/base.ts'
const ROLES = ['owner', 'manager', 'receptionist', 'laundry', 'delivery']
const checkPass = (p: unknown) => { if (typeof p !== 'string' || p.length < 8 || p.length > 72) throw new Fail('weak_password'); return p }

serve(async (req) => {
  const { db, me } = await requireStaff(req, ['owner'])
  const b = await req.json().catch(() => ({}))
  const log = (action: string, id: string, changes = {}) => db.from('audit_log').insert({ actor: me.id, actor_name: me.full_name, action, entity: 'staff_account', entity_id: id, changes })

  if (b.action === 'create') {
    const email = String(b.email ?? '').trim().toLowerCase(), name = String(b.full_name ?? '').trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Fail('invalid_email')
    if (name.length < 2 || !ROLES.includes(b.role)) throw new Fail('invalid_input')
    const { data, error } = await db.auth.admin.createUser({ email, password: checkPass(b.password), email_confirm: true, user_metadata: { full_name: name } })
    if (error) throw new Fail(/already|exists|registered/i.test(error.message) ? 'email_exists' : /password/i.test(error.message) ? 'weak_password' : 'server_error')
    const r = await db.from('profiles').update({ role: b.role, active: true, full_name: name, phone: b.phone || null }).eq('id', data.user.id)
    if (r.error) { await db.from('profiles').update({ role: b.role, active: true, full_name: name }).eq('id', data.user.id) }
    await log('create', data.user.id, { email, role: b.role })
    return json({ id: data.user.id, phone_saved: !r.error })
  }
  if (b.action === 'password') {
    const { error } = await db.auth.admin.updateUserById(String(b.id), { password: checkPass(b.password) })
    if (error) throw new Fail(/password/i.test(error.message) ? 'weak_password' : 'server_error')
    await log('password_reset', String(b.id)); return json({ ok: true })
  }
  if (b.action === 'active') {
    if (b.id === me.id) throw new Fail('last_owner')
    const r = await db.from('profiles').update({ active: Boolean(b.active) }).eq('id', String(b.id))
    if (r.error) throw new Fail(r.error.message)
    await db.auth.admin.updateUserById(String(b.id), { ban_duration: b.active ? 'none' : '87600h' })
    await log(b.active ? 'activate' : 'deactivate', String(b.id)); return json({ ok: true })
  }
  throw new Fail('invalid_input')
})
