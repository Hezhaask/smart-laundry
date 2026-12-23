// Background worker: overdue scan, queued WhatsApp messages, browser push. Called by the app after changes and by a scheduler every few minutes.
import webpush from 'npm:web-push@3.6.7'
import { admin, env, json, requireStaff, safeEqual, serve } from '../_shared/base.ts'
import { resultRow, sendTemplate, sendText, waConfigured } from '../_shared/wa.ts'

const TITLES: Record<string, Record<string, string>> = {
  order_new: { ku: 'داواکاری نوێ', ar: 'طلب جديد', en: 'New order' }, order_ready: { ku: 'داواکاری ئامادەیە', ar: 'الطلب جاهز', en: 'Order ready' },
  order_overdue: { ku: 'داواکاری دواکەوتوو', ar: 'طلب متأخر', en: 'Overdue order' }, delivery_scheduled: { ku: 'گەیاندن دیاری کرا', ar: 'تمت جدولة توصيل', en: 'Delivery scheduled' },
  balance_due: { ku: 'قەرزی ماوە', ar: 'رصيد مستحق', en: 'Outstanding balance' }, payment_received: { ku: 'پارە وەرگیرا', ar: 'تم استلام دفعة', en: 'Payment received' },
  low_stock: { ku: 'کەرەستە کەمە', ar: 'مخزون منخفض', en: 'Low stock' }, closing_ready: { ku: 'ڕاپۆرتی داخستنی ڕۆژ ئامادەیە', ar: 'تقرير الإغلاق جاهز', en: 'Daily closing ready' }, assigned: { ku: 'کارێکی نوێت پێ سپێردرا', ar: 'أسندت إليك مهمة', en: 'New task for you' },
}
serve(async (req) => {
  const cron = req.headers.get('x-cron-secret') ?? ''
  if (!(env('CRON_SECRET') && safeEqual(env('CRON_SECRET'), cron))) await requireStaff(req, ['owner', 'manager', 'receptionist', 'laundry', 'delivery'])
  const db = admin(), out = { wa_accepted: 0, wa_failed: 0, push: 0 }
  await db.rpc('scan_reminders')

  const { data: s } = await db.from('settings').select('wa_api_enabled').eq('id', 1).single()
  if (s?.wa_api_enabled && waConfigured()) {
    const { data: q } = await db.rpc('claim_wa_queue', { p_limit: 20 })
    for (const m of q ?? []) {
      const { data: t } = m.template_key ? await db.rpc('render_message_internal', { p_key: m.template_key, p_lang: m.lang, p_customer: m.customer_id, p_order: m.order_id }) : { data: null }
      const r = t?.wa_template_name ? await sendTemplate(m.to_phone, t.wa_template_name, t.wa_template_lang || m.lang, t.params) : await sendText(m.to_phone, m.body)
      await db.from('messages').update(resultRow(r)).eq('id', m.id)
      r.id ? out.wa_accepted++ : out.wa_failed++
    }
  }
  if (env('VAPID_PUBLIC_KEY') && env('VAPID_PRIVATE_KEY')) {
    webpush.setVapidDetails(env('VAPID_SUBJECT') || 'mailto:admin@example.com', env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'))
    const { data: ns } = await db.from('notifications').update({ pushed_at: new Date().toISOString() }).is('pushed_at', null).gt('created_at', new Date(Date.now() - 36e5).toISOString()).select('*')
    if (ns?.length) {
      const { data: subs } = await db.from('push_subscriptions').select('*'), { data: staff } = await db.from('profiles').select('id,role').eq('active', true)
      const role = new Map((staff ?? []).map((p) => [p.id, p.role]))
      for (const n of ns) for (const u of subs ?? []) {
        if (!role.has(u.user_id) || (n.user_id ? n.user_id !== u.user_id : !n.roles.includes(role.get(u.user_id)))) continue
        const d = n.data ?? {}
        try {
          await webpush.sendNotification({ endpoint: u.endpoint, keys: { p256dh: u.p256dh, auth: u.auth } }, JSON.stringify({ title: TITLES[n.type]?.[u.lang] ?? n.type, body: [d.order_no, d.customer, d.item].filter(Boolean).join(' - '), url: n.order_id ? `/orders/${n.order_id}` : '/notifications', tag: String(n.id) }), { TTL: 3600 })
          out.push++
        } catch (e) { if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)) await db.from('push_subscriptions').delete().eq('endpoint', u.endpoint) }
      }
    }
  }
  return json(out)
})
