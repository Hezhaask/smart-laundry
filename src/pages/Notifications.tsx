import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { qc, run, sb, useAct, useQ, VAPID, type Row } from '../lib/db'
import { day, money, qtyf, stamp } from '../lib/format'
import { t, tk } from '../lib/i18n'
import { pushOff, pushOn, pushState, pushSupported } from '../lib/push'
import { Btn, Empty, Num, Page, Panel, State } from '../components/ui'
const text = (n: Row) => { let s = tk('n_', n.type); const d: Row = { ...n.data }; if (d.amount) d.amount = money(d.amount); if (d.at) d.at = stamp(d.at); if (d.day) d.day = day(d.day); if (d.stock !== undefined) d.stock = qtyf(d.stock); for (const k in d) s = s.replaceAll(`{${k}}`, String(d[k] ?? '')); return s }
export function PushPanel() {
  const { me } = useAuth(), [on, set] = useState(false); useEffect(() => { pushState().then(set) }, []); const act = useAct<void, boolean>(async () => { if (on) { await pushOff(); return false } return pushOn(me!.id) }, { ok: null, onOk: set })
  return <Panel title={t('push')}>{!pushSupported() ? <p className="text-mute">{t('push_unsupported')}</p> : !VAPID ? <p className="text-mute">{t('push_unconfigured')}</p> : <Btn kind={on ? 'line' : 'main'} busy={act.isPending} onClick={() => act.mutate()}>{t(on ? 'push_off' : 'push_on')}</Btn>}</Panel>
}
export function Notifications() {
  const nav = useNavigate(), { me, front, mgmt } = useAuth(), [seen, setSeen] = useState<number | null>(null), q = useQ(['notifications'], () => run(sb.from('notifications').select('*').order('id', { ascending: false }).limit(100)), { every: 30_000 })
  useEffect(() => { if (!q.data || !me) return; (async () => { const r = await run(sb.from('notification_reads').select('last_read_id')), last = r[0]?.last_read_id ?? 0, top = q.data?.[0]?.id ?? 0; setSeen(x => x ?? last); if (top > last) { await run(sb.from('notification_reads').upsert({ user_id: me.id, last_read_id: top })); qc.invalidateQueries({ queryKey: ['unread'] }) } })().catch(console.error) }, [q.data?.[0]?.id, me?.id])
  const go = (n: Row) => n.type === 'assigned' && !front ? '/' : n.order_id && front ? `/orders/${n.order_id}` : n.type === 'low_stock' && mgmt ? '/inventory' : n.type === 'closing_ready' ? '/closing' : n.type === 'delivery_scheduled' ? '/deliveries' : ''
  return <Page title={t('notifications')}><div className="grid gap-4 lg:grid-cols-[1fr_340px] lg:items-start"><State q={q}>{!q.data?.length ? <Empty icon={Bell} text={t('no_notifs')} /> : <ul className="panel divide-y divide-line">{q.data.map(n => <li key={n.id}><button disabled={!go(n)} onClick={() => nav(go(n))} className="flex w-full items-start gap-3 px-4 py-3 text-start"><i className={`mt-2 h-2.5 w-2.5 flex-none rounded-full ${seen !== null && n.id > seen ? 'bg-gold' : 'bg-line'}`} /><span className="flex-1">{text(n)}<Num className="block text-[13px] text-mute">{stamp(n.created_at)}</Num></span></button></li>)}</ul>}</State><PushPanel /></div></Page>
}
