// Receives sent/delivered/read/failed updates and incoming messages from Meta. Deployed without JWT check; every call must carry Meta's signature.
import { admin, env, json, safeEqual, serve } from '../_shared/base.ts'

serve(async (req) => {
  if (req.method === 'GET') {
    const q = new URL(req.url).searchParams
    if (q.get('hub.mode') === 'subscribe' && safeEqual(env('WHATSAPP_VERIFY_TOKEN'), q.get('hub.verify_token') ?? '')) return new Response(q.get('hub.challenge') ?? '')
    return json({ error: 'forbidden' }, 403)
  }
  const raw = await req.text(), secret = env('WHATSAPP_APP_SECRET')
  if (!secret) return json({ error: 'not_configured' }, 503)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))].map((x) => x.toString(16).padStart(2, '0')).join('')
  if (!safeEqual('sha256=' + mac, req.headers.get('x-hub-signature-256') ?? '')) return json({ error: 'forbidden' }, 403)

  const db = admin(), p = JSON.parse(raw)
  for (const e of p.entry ?? []) for (const ch of e.changes ?? []) {
    for (const s of ch.value?.statuses ?? []) {
      const er = s.errors?.[0]
      const { error } = await db.rpc('wa_status', { p_provider_id: s.id, p_status: s.status, p_at: new Date(Number(s.timestamp) * 1000).toISOString(), p_error: er ? `${er.code}: ${er.error_data?.details ?? er.title ?? ''}` : null })
      if (error) { console.error(error); return json({ error: 'retry' }, 500) } // Meta retries
    }
    for (const m of ch.value?.messages ?? []) {
      if (!m.from) continue
      const phone = '+' + m.from
      const { data: c } = await db.from('customers').select('id').or(`phone.eq."${phone}",whatsapp.eq."${phone}",phone2.eq."${phone}"`).is('deleted_at', null).limit(1).maybeSingle()
      await db.from('messages').upsert({ customer_id: c?.id ?? null, direction: 'in', mode: 'cloud_api', to_phone: phone, body: String(m.text?.body ?? `[${m.type}]`).slice(0, 2000), status: 'received', provider_message_id: m.id }, { onConflict: 'provider_message_id', ignoreDuplicates: true })
    }
  }
  return json({ ok: true })
})
