// Edge functions against the local stack. WhatsApp calls go to a mock of Meta's API, never to real numbers.
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { client, login, ok, seedStaff, URL_ } from './lib.mjs'
let own, rec, cust, ord, ids
const fn = (c, name, body) => c.functions.invoke(name, { body }).then(async r => r.error ? { error: (await r.error.context.json()).error } : r.data)
const hook = (p, secret = 'app-secret') => { const raw = JSON.stringify(p); return fetch(URL_ + '/functions/v1/whatsapp-webhook', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex') } }) }
const st = (id, status, errors) => ({ entry: [{ changes: [{ value: { statuses: [{ id, status, timestamp: '1766500000', errors }] } }] }] })
const msg = async id => ok(await own.from('messages').select('*').eq('id', id).single())
before(async () => {
  ids = await seedStaff(); own = await login('owner'); rec = await login('receptionist')
  const s = ok(await own.from('services').select('id').order('sort').limit(1).single()); ok(await own.from('services').update({ price: 1000 }).eq('id', s.id))
  cust = ok(await rec.from('customers').insert({ name: 'شیلان', phone: '07501112233', created_by: ids.receptionist }).select('id').single()); ord = ok(await rec.rpc('create_order', { p: { customer_id: cust.id, items: [{ service_id: s.id, qty: 2 }] } }))
})
test('staff accounts: only the owner can create them', async () => {
  const p = { action: 'create', email: 'new@test.local', password: 'Newpass-123', full_name: 'نوێ', role: 'receptionist' }
  assert.equal((await fn(rec, 'admin-users', p)).error, 'forbidden'); assert.equal((await fn(client(), 'admin-users', p)).error, 'unauthorized')
  const r = await fn(own, 'admin-users', p); assert.ok(r.id); assert.equal((await fn(own, 'admin-users', p)).error, 'email_exists'); assert.equal((await fn(own, 'admin-users', { ...p, email: 'z@test.local', password: '123' })).error, 'weak_password')
  const c = client(); assert.equal((await c.auth.signInWithPassword({ email: p.email, password: p.password })).error, null); ok(await c.rpc('dashboard'))
  await fn(own, 'admin-users', { action: 'active', id: r.id, active: false }); assert.ok((await c.rpc('dashboard')).error); assert.ok((await client().auth.signInWithPassword({ email: p.email, password: p.password })).error)
})
test('sending is refused while the API is off', async () => { assert.equal((await fn(rec, 'whatsapp-send', { customer_id: cust.id, body: 'hi' })).error, 'wa_not_configured'); ok(await own.from('settings').update({ wa_api_enabled: true, wa_auto: { order_ready: true } }).eq('id', 1)) })
test('accepted -> sent -> delivered -> read only from signed webhooks, never backwards', async () => {
  const r = await fn(rec, 'whatsapp-send', { customer_id: cust.id, order_id: ord.id, key: 'order_ready', lang: 'ku', body: 'سڵاو' }); assert.equal(r.status, 'accepted')
  assert.equal((await hook(st(r.provider_message_id, 'read'), 'wrong')).status, 403); assert.equal((await msg(r.id)).status, 'accepted')
  await hook(st(r.provider_message_id, 'delivered')); assert.equal((await msg(r.id)).status, 'delivered'); await hook(st(r.provider_message_id, 'sent')); assert.equal((await msg(r.id)).status, 'delivered'); await hook(st(r.provider_message_id, 'read')); assert.equal((await msg(r.id)).status, 'read')
})
test('failures are recorded as failures', async () => {
  const r = await fn(rec, 'whatsapp-send', { customer_id: cust.id, body: 'FAIL' }); assert.equal(r.status, 'failed'); assert.match((await msg(r.id)).error, /131047/)
  const g = await fn(rec, 'whatsapp-send', { customer_id: cust.id, body: 'ok' }); await hook(st(g.provider_message_id, 'failed', [{ code: 131026, title: 'Undeliverable' }])); assert.equal((await msg(g.id)).status, 'failed')
  assert.equal((await fn(rec, 'whatsapp-send', { customer_id: cust.id, body: 'x', phone: '+9647509999999' })).error, 'invalid_phone')
})
test('receipt PDF is uploaded and sent as a document', async () => {
  const r = await fn(rec, 'whatsapp-send', { customer_id: cust.id, order_id: ord.id, body: 'پسوولە', pdf: Buffer.from('%PDF-1.4 test').toString('base64'), filename: 'L-1.pdf' }); assert.equal(r.status, 'accepted')
  const calls = await (await fetch('http://localhost:8200/_calls')).json(); assert.ok(calls.some(c => c.media && c.pdf)); assert.equal(calls.at(-1).document.id, 'media-1'); assert.equal(calls.at(-1).to, '9647501112233')
  assert.equal((await fn(rec, 'whatsapp-send', { customer_id: cust.id, body: 'x', pdf: btoa('nope') })).status, 'failed')
})
test('automatic message: queued by the status change, sent by the worker as an approved template', async () => {
  ok(await own.from('message_templates').update({ wa_template_name: 'order_ready_ku', wa_template_lang: 'ar' }).eq('key', 'order_ready').eq('lang', 'ku')); ok(await rec.rpc('set_order_status', { p_order: ord.id, p_status: 'ready' }))
  assert.equal((await fetch(URL_ + '/functions/v1/dispatch', { method: 'POST' })).status, 401)
  const r = await (await fetch(URL_ + '/functions/v1/dispatch', { method: 'POST', headers: { 'x-cron-secret': 'cron-secret' } })).json(); assert.equal(r.wa_accepted, 1)
  const last = (await (await fetch('http://localhost:8200/_calls')).json()).at(-1); assert.equal(last.template.name, 'order_ready_ku'); assert.equal(last.template.components[0].parameters.length, 3)
  assert.equal((await fn(rec, 'dispatch', {})).wa_accepted, 0)
})
test('incoming message lands in the customer history; webhook verification', async () => {
  const p = { entry: [{ changes: [{ value: { messages: [{ from: '9647501112233', id: 'wamid.in1', type: 'text', text: { body: 'سوپاس' } }] } }] }] }; await hook(p); await hook(p)
  const m = ok(await own.from('messages').select('*').eq('direction', 'in')); assert.equal(m.length, 1); assert.equal(m[0].customer_id, cust.id)
  assert.equal(await (await fetch(URL_ + '/functions/v1/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=77')).text(), '77'); assert.equal((await fetch(URL_ + '/functions/v1/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=no&hub.challenge=77')).status, 403)
})
