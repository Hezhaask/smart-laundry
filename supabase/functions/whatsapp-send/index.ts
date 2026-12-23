// Sends one WhatsApp message (text, approved template, or receipt PDF) through the Cloud API and records the real result.
import { Fail, json, requireStaff, serve } from '../_shared/base.ts'
import { resultRow, sendPdf, sendTemplate, sendText, waConfigured } from '../_shared/wa.ts'

serve(async (req) => {
  const { db, me } = await requireStaff(req, ['owner', 'manager', 'receptionist'])
  const b = await req.json().catch(() => ({}))
  if (b.action === 'status') return json({ configured: waConfigured() })
  const { data: s } = await db.from('settings').select('wa_api_enabled').eq('id', 1).single()
  if (!waConfigured() || !s?.wa_api_enabled) throw new Fail('wa_not_configured', 409)

  const { data: c } = await db.from('customers').select('id,phone,phone2,whatsapp').eq('id', b.customer_id).maybeSingle()
  if (!c) throw new Fail('customer_not_found')
  const to = b.phone || c.whatsapp || c.phone
  if (![c.phone, c.phone2, c.whatsapp].includes(to)) throw new Fail('invalid_phone') // only numbers on file
  const body = String(b.body ?? '').trim().slice(0, 1000)
  if (!body) throw new Fail('invalid_input')

  let tpl: { wa_template_name: string | null; wa_template_lang: string | null; params: string[]; body: string } | null = null
  if (b.key) {
    const { data, error } = await db.rpc('render_message_internal', { p_key: b.key, p_lang: b.lang ?? null, p_customer: c.id, p_order: b.order_id ?? null })
    if (error) throw new Fail(error.message)
    tpl = data
  }
  const { data: m, error } = await db.from('messages').insert({ customer_id: c.id, order_id: b.order_id ?? null, mode: 'cloud_api', template_key: b.key ?? null, lang: b.lang ?? null, to_phone: to, body, has_document: Boolean(b.pdf), status: 'sending', created_by: me.id }).select('id').single()
  if (error) throw error

  let r
  if (b.pdf) {
    const bytes = Uint8Array.from(atob(String(b.pdf)), (x) => x.charCodeAt(0))
    if (bytes.length > 8_000_000 || new TextDecoder().decode(bytes.slice(0, 4)) !== '%PDF') r = { error: 'invalid PDF' }
    else r = await sendPdf(to, bytes, String(b.filename ?? 'receipt.pdf').replace(/[^\w.-]/g, '_'), body)
  } else if (tpl?.wa_template_name && tpl.body === body) r = await sendTemplate(to, tpl.wa_template_name, tpl.wa_template_lang || b.lang || 'ar', tpl.params)
  else r = await sendText(to, body)
  const row = resultRow(r)
  await db.from('messages').update(row).eq('id', m.id)
  return json({ id: m.id, ...row })
})
