// Runs against a real Postgres + PostgREST + Supabase Auth stack (tests/stack). Every call is made as a signed-in user, the way the app does it.
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { client, service, seedStaff, login, ok } from './lib.mjs'
let ids, own, mgr, rec, lau, del, svc, shirt, suit, cust
const fails = async (p, code) => { const r = await p; assert.ok(r.error, 'expected an error ' + code); assert.match(r.error.message + r.error.code, new RegExp(code)) }
const order = id => own.from('order_list').select('*').eq('id', id).single().then(ok)
const mk = (c, o = {}) => c.rpc('create_order', { p: { customer_id: cust.id, items: [{ service_id: svc[0].id, garment_id: shirt.id, qty: 3 }], confirm_duplicate: true, ...o } })
const credit = async () => +(ok(await own.from('customer_list').select('credit').eq('id', cust.id).single()).credit)

before(async () => {
  ids = await seedStaff(); [own, mgr, rec, lau, del] = await Promise.all(['owner', 'manager', 'receptionist', 'laundry', 'delivery'].map(login))
  svc = ok(await own.from('services').select('*').order('sort')); const g = ok(await own.from('garments').select('*').order('sort')); shirt = g[0]; suit = g[2]
})
test('bootstrap: only the first user is an active owner', async () => {
  const p = ok(await own.from('profiles').select('*')); assert.equal(p.filter(x => x.role === 'owner').length, 1); assert.equal(p.find(x => x.role === 'owner').id, ids.owner)
  const s = service(); const { data } = await s.auth.admin.createUser({ email: 'stranger@test.local', password: 'Stranger-123', email_confirm: true, user_metadata: { role: 'owner' }, app_metadata: { role: 'owner' } })
  const row = ok(await own.from('profiles').select('*').eq('id', data.user.id).single()); assert.equal(row.active, false); assert.equal(row.role, 'laundry')
  const c = client(); await c.auth.signInWithPassword({ email: 'stranger@test.local', password: 'Stranger-123' })
  assert.deepEqual(ok(await c.from('settings').select('*')), []); await fails(c.rpc('dashboard'), 'forbidden')
  const up = await client().auth.signUp({ email: 'x@y.co', password: 'Abcdef-1234' }); assert.ok(up.error)
})
test('anonymous visitors get nothing', async () => {
  const a = client(); for (const t of ['customers', 'orders', 'payments', 'settings', 'profiles', 'order_list']) await fails(a.from(t).select('*'), '42501')
  await fails(a.rpc('dashboard'), '42501'); await fails(a.rpc('create_order', { p: {} }), '42501')
})
test('customers: create, edit, phone format, duplicate protection', async () => {
  cust = ok(await rec.from('customers').insert({ name: '  ئاراس   عومەر ', phone: '0750 123 4567', phone2: '٠٧٧٠١٢٣٤٥٦٧', created_by: ids.receptionist }).select('id,code,name,phone,phone2').single())
  assert.equal(cust.phone, '+9647501234567'); assert.equal(cust.phone2, '+9647701234567'); assert.equal(cust.name, 'ئاراس عومەر'); assert.match(cust.code, /^C-\d{5}$/)
  await fails(rec.from('customers').insert({ name: 'Other', phone: '+964 750 123 4567', created_by: ids.receptionist }), '23505')
  for (const bad of ['0750123', '07501234567890', 'abc', '0720123456']) await fails(rec.from('customers').insert({ name: 'Bad', phone: bad, created_by: ids.receptionist }), 'invalid_phone')
  ok(await rec.from('customers').update({ address: 'هەولێر', notes: 'x' }).eq('id', cust.id))
  await fails(rec.from('customers').update({ discount_percent: 50 }).eq('id', cust.id), 'forbidden'); await fails(rec.from('customers').update({ loyalty_points: 999 }).eq('id', cust.id), '42501')
})
test('pricing: owner sets prices, reception cannot sell unpriced or change prices', async () => {
  await fails(mk(rec), 'price_not_set')
  assert.deepEqual(ok(await rec.from('services').update({ price: 1 }).eq('id', svc[0].id).select()), [])
  ok(await own.from('services').update({ price: 1000 }).eq('id', svc[0].id)); ok(await mgr.from('services').update({ price: 5000 }).eq('id', svc[2].id))
  ok(await own.from('service_prices').insert({ service_id: svc[2].id, garment_id: suit.id, price: 8000 }))
  await fails(mk(rec, { items: [{ service_id: svc[0].id, garment_id: shirt.id, qty: 1, unit_price: 1 }] }), 'price_override_denied')
})
test('order: totals are computed on the server, garment price wins, deposit, number, history', async () => {
  const r = ok(await mk(rec, { items: [{ service_id: svc[0].id, garment_id: shirt.id, qty: 3 }, { service_id: svc[2].id, garment_id: suit.id, qty: 1, note: 'ڕەش' }], discount_type: 'percent', discount_value: 10, extra_charges: 100, payment: { amount: 4000, method: 'cash' } }))
  const o = await order(r.id); assert.equal(+o.subtotal, 11000); assert.equal(+o.discount_amount, 1100); assert.equal(+o.total, 10000); assert.equal(+o.paid, 4000); assert.equal(+o.balance, 6000); assert.match(o.order_no, /^L-\d{6}$/)
  assert.equal(ok(await rec.from('order_status_history').select('*').eq('order_id', r.id)).length, 1)
  await fails(rec.rpc('record_payment', { p_order: r.id, p_amount: 7000, p_method: 'cash' }), 'amount_exceeds_balance'); await fails(rec.rpc('record_payment', { p_order: r.id, p_amount: -5, p_method: 'cash' }), 'invalid_amount')
  const tok = crypto.randomUUID(); const [a, b] = await Promise.all([1, 2].map(() => rec.rpc('record_payment', { p_order: r.id, p_amount: 2000, p_method: 'card', p_token: tok }))); assert.equal(ok(a), ok(b)); assert.equal(+(await order(r.id)).paid, 6000)
  const race = await Promise.all([1, 2].map(() => rec.rpc('record_payment', { p_order: r.id, p_amount: 4000, p_method: 'cash' }))); assert.equal(race.filter(x => !x.error).length, 1); assert.equal(+(await order(r.id)).balance, 0)
})
test('duplicate order prevention', async () => {
  const p = { customer_id: cust.id, items: [{ service_id: svc[0].id, garment_id: shirt.id, qty: 7 }], client_token: crypto.randomUUID() }
  const [a, b] = await Promise.all([rec.rpc('create_order', { p }), rec.rpc('create_order', { p })]); assert.equal(ok(a).id, ok(b).id)
  await fails(rec.rpc('create_order', { p: { ...p, client_token: crypto.randomUUID() } }), 'possible_duplicate')
})
test('discount limits', async () => { await fails(mk(rec, { discount_type: 'percent', discount_value: 60 }), 'discount_too_high'); ok(await mk(mgr, { discount_type: 'percent', discount_value: 60 })) })
test('every status in the workflow, with an audit trail', async () => {
  const { id } = ok(await mk(rec, { assigned_to: ids.laundry })); const path = ['inspection', 'washing', 'dry_cleaning', 'ironing', 'quality', 'ready']
  for (const s of path) ok(await lau.rpc('set_order_status', { p_order: id, p_status: s, p_note: 'n' }))
  await fails(lau.rpc('set_order_status', { p_order: id, p_status: 'delivered' }), 'forbidden')
  for (const s of ['out_for_delivery', 'delivered']) ok(await rec.rpc('set_order_status', { p_order: id, p_status: s }))
  await fails(rec.rpc('set_order_status', { p_order: id, p_status: 'washing' }), 'forbidden')
  const h = ok(await rec.from('order_status_history').select('*').eq('order_id', id).order('id')); assert.equal(h.length, 9); assert.equal(h[1].from_status, 'received'); assert.equal(h[1].changed_by_name, 'کارمەند'); assert.equal(h[1].note, 'n')
  assert.ok((await order(id)).delivered_at)
})
test('cancelling a paid order needs a refund decision and leaves no debt or income', async () => {
  const { id } = ok(await mk(rec, { payment: { amount: 1000, method: 'cash' } })); await fails(rec.rpc('set_order_status', { p_order: id, p_status: 'cancelled' }), 'refund_required')
  await fails(rec.rpc('set_order_status', { p_order: id, p_status: 'cancelled', p_refund: 'cash' }), 'forbidden')
  const c0 = await credit(); ok(await rec.rpc('set_order_status', { p_order: id, p_status: 'cancelled', p_refund: 'credit' })); const o = await order(id); assert.equal(+o.paid, 0); assert.equal(+o.balance, 0); assert.equal(await credit(), c0 + 1000)
  await fails(own.rpc('set_order_status', { p_order: id, p_status: 'washing' }), 'order_closed'); await fails(rec.rpc('record_payment', { p_order: id, p_amount: 1, p_method: 'cash' }), 'order_closed')
})
test('credit: apply, overdraw blocked, paid out by manager only', async () => {
  const { id } = ok(await mk(rec)); await fails(rec.rpc('record_payment', { p_order: id, p_amount: 1500, p_method: 'credit' }), 'not_enough_credit'); ok(await rec.rpc('record_payment', { p_order: id, p_amount: 1000, p_method: 'credit' })); assert.equal(await credit(), 0)
  ok(await rec.rpc('add_credit', { p_customer: cust.id, p_amount: 500, p_method: 'cash' })); await fails(rec.rpc('pay_out_credit', { p_customer: cust.id, p_amount: 500, p_method: 'cash', p_note: '' }), 'forbidden'); ok(await mgr.rpc('pay_out_credit', { p_customer: cust.id, p_amount: 500, p_method: 'cash', p_note: 'x' })); assert.equal(await credit(), 0)
})
test('refunds and reversals', async () => {
  const { id } = ok(await mk(rec, { payment: { amount: 3000, method: 'cash' } })); await fails(rec.rpc('refund_order', { p_order: id, p_amount: 100, p_method: 'cash', p_note: 'x' }), 'forbidden'); await fails(mgr.rpc('refund_order', { p_order: id, p_amount: 3001, p_method: 'cash', p_note: 'x' }), 'amount_exceeds_paid')
  const rf = ok(await mgr.rpc('refund_order', { p_order: id, p_amount: 500, p_method: 'cash', p_note: 'لەکە', p_reduce_price: true })); let o = await order(id); assert.equal(+o.total, 2500); assert.equal(+o.paid, 2500); assert.equal(+o.balance, 0)
  ok(await mgr.rpc('reverse_payment', { p_payment: rf, p_note: 'هەڵە' })); o = await order(id); assert.equal(+o.total, 3000); assert.equal(+o.paid, 3000)
  await fails(mgr.rpc('reverse_payment', { p_payment: rf, p_note: 'x' }), 'already_reversed')
  const pay = ok(await own.from('payments').select('id').eq('order_id', id).eq('kind', 'payment').single()); ok(await mgr.rpc('reverse_payment', { p_payment: pay.id, p_note: 'x' })); assert.equal(+(await order(id)).paid, 0)
})
test('editing an order: quoted price kept, excess becomes credit', async () => {
  const { id } = ok(await mk(rec, { payment: { amount: 3000, method: 'cash' } })); const it = ok(await rec.from('order_items').select('*').eq('order_id', id)); ok(await own.from('services').update({ price: 1200 }).eq('id', svc[0].id)); const c0 = await credit()
  ok(await rec.rpc('update_order', { p_order: id, p: { items: [{ id: it[0].id, service_id: svc[0].id, garment_id: shirt.id, qty: 2 }] } })); const o = await order(id); assert.equal(+o.total, 2000); assert.equal(+o.paid, 2000); assert.equal(await credit(), c0 + 1000)
  ok(await own.from('services').update({ price: 1000 }).eq('id', svc[0].id)); ok(await mgr.rpc('pay_out_credit', { p_customer: cust.id, p_amount: c0 + 1000, p_method: 'cash', p_note: 'x' }))
})
test('pay_debt pays oldest first, remainder to credit', async () => {
  const bal = +ok(await rec.from('customer_list').select('balance').eq('id', cust.id).single()).balance; assert.ok(bal > 0)
  const r = ok(await rec.rpc('pay_debt', { p_customer: cust.id, p_amount: bal + 250, p_method: 'cash' })); assert.equal(+r.credit, 250); const c = ok(await rec.from('customer_list').select('*').eq('id', cust.id).single()); assert.equal(+c.balance, 0); assert.equal(+c.credit, 250)
  const pays = ok(await own.from('payments').select('cash_delta,order_delta,credit_delta').eq('customer_id', cust.id)); const sum = k => pays.reduce((a, p) => a + +p[k], 0); assert.equal(sum('cash_delta'), sum('order_delta') + sum('credit_delta'))
})
test('ledger cannot be edited or deleted, not even with the service key', async () => {
  for (const c of [own, service()]) { await fails(c.from('payments').update({ amount: 1 }).eq('customer_id', cust.id), '42501|append_only'); await fails(c.from('payments').delete().eq('customer_id', cust.id), '42501|append_only'); await fails(c.from('audit_log').delete().gt('id', 0), '42501|append_only') }
  await fails(own.from('orders').update({ total: 0 }).eq('customer_id', cust.id), '42501'); await fails(rec.from('payments').insert({ customer_id: cust.id, kind: 'payment', method: 'cash', amount: 5 }), '42501')
})
test('delivery flow and least-privilege views', async () => {
  const { id } = ok(await mk(rec, { delivery: { scheduled_at: new Date(Date.now() + 864e5).toISOString(), employee_id: ids.delivery, fee: 2000, address: 'گەڕەکی ئازادی' } })); assert.equal(+(await order(id)).total, 5000)
  const [d] = ok(await del.rpc('my_deliveries')); assert.equal(d.phone, cust.phone); assert.equal(+d.balance, 5000)
  await fails(del.rpc('set_delivery_status', { p_delivery: d.id, p_status: 'en_route' }), 'order_not_ready'); ok(await rec.rpc('set_order_status', { p_order: id, p_status: 'ready' }))
  ok(await del.rpc('set_delivery_status', { p_delivery: d.id, p_status: 'en_route' })); assert.equal((await order(id)).status, 'out_for_delivery'); ok(await del.rpc('set_delivery_status', { p_delivery: d.id, p_status: 'completed', p_note: 'ok' })); assert.equal((await order(id)).status, 'delivered')
  for (const c of [lau, del]) { for (const t of ['customers', 'orders', 'payments', 'expenses', 'audit_log', 'order_list', 'customer_list', 'messages', 'services']) assert.deepEqual(ok(await c.from(t).select('*')), [], t); await fails(c.rpc('dashboard'), 'forbidden'); await fails(c.rpc('record_payment', { p_order: id, p_amount: 1, p_method: 'cash' }), 'forbidden') }
  assert.ok(!JSON.stringify(ok(await lau.rpc('my_tasks'))).includes('phone'))
})
test('expenses and inventory', async () => {
  await fails(rec.rpc('add_expense', { p: { category: 'rent', amount: 5 } }), 'forbidden'); assert.deepEqual(ok(await rec.from('expenses').select('*')), [])
  const e = ok(await mgr.rpc('add_expense', { p: { category: 'rent', amount: 10000 } })); ok(await mgr.rpc('reverse_expense', { p_expense: e, p_note: 'دووبارە' })); await fails(mgr.rpc('reverse_expense', { p_expense: e, p_note: 'x' }), 'already_reversed')
  const it = ok(await mgr.from('inventory_items').insert({ name: 'تایت', category: 'detergent', unit: 'kg', min_stock: 5 }).select().single()); ok(await mgr.rpc('move_stock', { p: { item_id: it.id, type: 'purchase', qty: 10, unit_cost: 1500 } })); await fails(mgr.rpc('move_stock', { p: { item_id: it.id, type: 'usage', qty: 11 } }), 'not_enough_stock'); ok(await mgr.rpc('move_stock', { p: { item_id: it.id, type: 'usage', qty: 6 } }))
  assert.equal(+ok(await mgr.from('inventory_items').select('stock').eq('id', it.id).single()).stock, 4); assert.equal(ok(await mgr.from('notifications').select('*').eq('type', 'low_stock')).length, 1); assert.equal(ok(await rec.from('notifications').select('*').eq('type', 'low_stock')).length, 0)
  assert.equal(ok(await mgr.from('expenses').select('amount')).reduce((a, x) => a + +x.amount, 0), 15000)
})
test('dashboard and reports agree with the ledger', async () => {
  const d = ok(await own.rpc('dashboard')); const pays = ok(await own.from('payments').select('cash_delta')); const cash = pays.reduce((a, p) => a + +p.cash_delta, 0); assert.equal(+d.collected_today, cash)
  const os = ok(await own.from('order_list').select('*')); const live = os.filter(o => o.kind !== 'cancelled'); assert.equal(+d.value_today, live.reduce((a, o) => a + +o.total, 0)); assert.equal(+d.outstanding, live.reduce((a, o) => a + +o.balance, 0))
  const p = ok(await own.rpc('report', { p_type: 'pnl', p_from: d.today, p_to: d.today })); assert.equal(+p.collected, cash); assert.equal(+p.expenses, 15000); assert.equal(+p.profit, +p.revenue - 15000)
  for (const t of ['orders', 'orders_monthly', 'revenue', 'payments', 'debts', 'expenses', 'employees', 'services', 'customers']) assert.ok(Array.isArray(ok(await mgr.rpc('report', { p_type: t, p_from: d.today, p_to: d.today, f: { service: svc[0].id, customer: cust.id, status: 'delivered', employee: ids.receptionist } }))), t)
  assert.equal(ok(await mgr.rpc('report', { p_type: 'payments', p_from: d.today, p_to: d.today })).reduce((a, x) => a + +x.amount, 0), cash)
  await fails(rec.rpc('report', { p_type: 'pnl', p_from: d.today, p_to: d.today }), 'forbidden'); const rd = ok(await rec.rpc('dashboard')); assert.equal(rd.profit_month, undefined)
  const s = ok(await rec.rpc('day_summary', { p_day: d.today })); ok(await rec.rpc('close_day', { p_day: d.today, p_counted: +s.expected_cash - 250, p_note: '' })); assert.equal(+ok(await own.from('closings').select('*').single()).difference, -250); await fails(rec.rpc('close_day', { p_day: d.today, p_counted: 1 }), 'day_closed')
})
test('loyalty', async () => {
  ok(await own.from('settings').update({ loyalty_enabled: true }).eq('id', 1)); const pts = async () => ok(await own.from('customers').select('loyalty_points').eq('id', cust.id).single()).loyalty_points
  const a = ok(await mk(rec)); ok(await rec.rpc('set_order_status', { p_order: a.id, p_status: 'delivered' })); assert.equal(await pts(), 3); await fails(mk(rec, { redeem_points: 4 }), 'not_enough_points')
  const b = ok(await mk(rec, { redeem_points: 3 })); assert.equal(+b.total, 2970); assert.equal(await pts(), 0); ok(await rec.rpc('set_order_status', { p_order: b.id, p_status: 'cancelled' })); assert.equal(await pts(), 3)
})
test('messages: click-to-chat never claims delivery; queue only when the API is on', async () => {
  const { id } = ok(await mk(rec)); const m = ok(await rec.rpc('render_message', { p_key: 'order_ready', p_customer: cust.id, p_order: id, p_lang: 'ku' })); assert.match(m.body, /ئاراس عومەر/); assert.doesNotMatch(m.body, /[{}]/)
  const mid = ok(await rec.rpc('log_chat_opened', { p_customer: cust.id, p_order: id, p_key: 'order_ready', p_lang: 'ku', p_body: m.body, p_phone: cust.phone })); assert.equal(ok(await rec.from('messages').select('*').eq('id', mid).single()).status, 'link_opened')
  await fails(rec.from('messages').update({ status: 'delivered' }).eq('id', mid), '42501'); await fails(service().from('messages').update({ status: 'delivered' }).eq('id', mid), '23514'); await fails(rec.rpc('wa_status', { p_provider_id: 'x', p_status: 'read', p_at: new Date() }), '42501'); await fails(rec.rpc('log_chat_opened', { p_customer: cust.id, p_order: null, p_key: null, p_lang: 'ku', p_body: '', p_phone: '07509999999' }), 'invalid_phone')
  assert.equal(ok(await own.from('messages').select('id').eq('status', 'queued')).length, 0); ok(await own.from('settings').update({ wa_api_enabled: true, wa_auto: { order_ready: true } }).eq('id', 1)); ok(await rec.rpc('set_order_status', { p_order: id, p_status: 'ready' })); assert.equal(ok(await own.from('messages').select('id').eq('status', 'queued')).length, 1); ok(await own.from('settings').update({ wa_api_enabled: false, wa_auto: {} }).eq('id', 1))
})
test('overdue detection, statuses, staff rules, export, audit', async () => {
  const { id } = ok(await mk(rec)); ok(await rec.rpc('update_order', { p_order: id, p: { due_at: new Date(Date.now() - 36e5).toISOString() } })); ok(await rec.rpc('scan_reminders')); ok(await rec.rpc('scan_reminders')); assert.equal(ok(await rec.from('notifications').select('*').eq('type', 'order_overdue').eq('order_id', id)).length, 1); assert.equal((await order(id)).overdue, true)
  ok(await own.from('order_statuses').insert({ key: 'drying', name_ku: 'وشککردنەوە', kind: 'open', sort: 35 })); ok(await rec.rpc('set_order_status', { p_order: id, p_status: 'drying' })); await fails(own.from('order_statuses').delete().eq('key', 'ready'), 'system_status'); await fails(own.from('order_statuses').delete().eq('key', 'drying'), '23503')
  await fails(own.from('profiles').update({ role: 'laundry' }).eq('id', ids.owner), 'last_owner'); assert.deepEqual(ok(await mgr.from('profiles').update({ role: 'owner' }).eq('id', ids.manager).select()), [])
  await fails(mgr.rpc('export_all'), 'forbidden'); const ex = ok(await own.rpc('export_all')); assert.ok(ex.tables.payments.length > 5); assert.ok(ok(await own.from('audit_log').select('id')).length > 50); await fails(mgr.rpc('delete_customer', { p_customer: cust.id }), 'customer_has_open_items')
  ok(await own.from('profiles').update({ active: false }).eq('id', ids.laundry)); await fails(lau.rpc('my_tasks'), 'forbidden')
})
