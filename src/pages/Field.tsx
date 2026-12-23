import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ClipboardList, MapPin, Truck } from 'lucide-react'
import { rpc, useAct, useQ, useStatuses, type Row } from '../lib/db'
import { money, qtyf, stamp } from '../lib/format'
import { nj, nm, t, tk, type Key } from '../lib/i18n'
import { PhoneLine } from '../components/WhatsApp'
import { Badge, Btn, Empty, Num, Page, ReasonModal, State, StatusPill, Tag } from '../components/ui'
import { StatusForm } from './Orders'
import { mapLink } from './Deliveries'

export function Tasks() {
  const q = useQ(['tasks'], () => rpc<Row[]>('my_tasks'), { every: 30_000 }), sts = useStatuses().filter(s => s.active), [pick, setPick] = useState<Row | null>(null), { hash } = useLocation()
  const set = useAct((a: { id: string; to: string; note?: string }) => rpc('set_order_status', { p_order: a.id, p_status: a.to, p_note: a.note ?? '' }), { onOk: () => setPick(null) }), flow = sts.filter(s => ['open', 'ready'].includes(s.kind))
  useEffect(() => { if (hash && q.data) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'center' }) }, [hash, Boolean(q.data)])
  return <Page title={t('my_tasks')}><State q={q}>{!q.data?.length ? <Empty icon={ClipboardList} text={t('no_tasks')} /> : <ul className="grid gap-3 md:grid-cols-2">{q.data.map(o => { const next = flow[flow.findIndex(s => s.key === o.status) + 1], late = new Date(o.due_at) < new Date() && o.kind === 'open'; return <li key={o.id} id={o.id} className={`panel p-4 ${hash === '#' + o.id ? 'ring-2 ring-gold' : ''}`}>
    <div className="flex flex-wrap items-center gap-2"><Tag no={o.order_no} />{o.express && <Badge tone="gold">{t('express')}</Badge>}{late && <Badge tone="bad">{t('overdue')}</Badge>}<span className="ms-auto"><StatusPill s={sts.find(s => s.key === o.status)} label={nm(sts.find(s => s.key === o.status))} /></span></div><p className="mt-1 text-sm text-mute">{t('due_at')} <Num>{stamp(o.due_at)}</Num></p>
    <ul className="my-3 space-y-1.5">{(o.items ?? []).map((i: Row, k: number) => <li key={k} className="flex gap-2"><b className="num min-w-8 rounded-md bg-sunk px-2 text-center">{qtyf(i.qty)}</b><span><b>{nj(i.garment)}</b> {nj(i.service)}{i.note && <span className="block text-sm text-warn">{i.note}</span>}</span></li>)}</ul>{o.instructions && <p className="mb-3 rounded-lg bg-gold-soft px-3 py-2">{o.instructions}</p>}
    <div className="flex gap-2">{next && <Btn className="flex-1" disabled={set.isPending} onClick={() => set.mutate({ id: o.id, to: next.key })}>{t('next_step', { s: nm(next) })}</Btn>}<Btn kind="line" onClick={() => setPick(o)}>{t('change_status')}</Btn></div></li> })}</ul>}</State>
    {pick && <StatusForm current={pick.status} list={flow} busy={set.isPending} onClose={() => setPick(null)} onSave={(to, note) => set.mutate({ id: pick.id, to, note })} />}</Page>
}
export function Runs() {
  const q = useQ(['runs'], () => rpc<Row[]>('my_deliveries'), { every: 30_000 }), [fail, setFail] = useState<Row | null>(null), set = useAct((a: { id: string; s: string; note?: string }) => rpc('set_delivery_status', { p_delivery: a.id, p_status: a.s, p_note: a.note ?? '' }), { onOk: () => setFail(null) })
  return <Page title={t('my_deliveries')}><State q={q}>{!q.data?.length ? <Empty icon={Truck} text={t('no_deliveries')} /> : <ul className="grid gap-3 md:grid-cols-2">{q.data.map(d => { const wait = d.type === 'delivery' && d.order_kind === 'open', open = d.status !== 'completed'; return <li key={d.id} className="panel p-4"><div className="flex flex-wrap items-center gap-2"><Num className="text-lg font-bold">{stamp(d.scheduled_at)}</Num><Badge tone={d.type === 'pickup' ? 'gold' : 'good'}>{t(d.type as Key)}</Badge><Badge tone={d.status === 'failed' ? 'bad' : 'mute'}>{tk('d_', d.status)}</Badge>{d.order_no && <Tag no={d.order_no} />}</div>
    <b className="mt-2 block text-lg">{d.customer}</b><PhoneLine phone={d.whatsapp} />{d.address && <a className="flex items-center gap-2 py-1" href={mapLink(d.address)} target="_blank" rel="noopener"><MapPin size={18} className="flex-none text-brand-text" />{d.address}</a>}{d.notes && <p className="text-sm text-mute whitespace-pre-wrap">{d.notes}</p>}{+d.balance > 0 && open && <p className="mt-2 rounded-lg bg-gold-soft px-3 py-2 font-bold">{t('collect')}: {money(d.balance)}</p>}
    {open && (wait ? <p className="mt-3 text-sm text-warn">{t('err_order_not_ready')}</p> : <div className="mt-3 flex gap-2">{d.status === 'en_route' ? <><Btn className="flex-1" disabled={set.isPending} onClick={() => set.mutate({ id: d.id, s: 'completed' })}>{t('mark_done')}</Btn><Btn kind="bad" onClick={() => setFail(d)}>{t('mark_failed')}</Btn></> : <Btn className="flex-1" disabled={set.isPending} onClick={() => set.mutate({ id: d.id, s: 'en_route' })}>{t('start_run')}</Btn>}</div>)}</li> })}</ul>}</State>
    {fail && <ReasonModal title={t('mark_failed')} busy={set.isPending} onClose={() => setFail(null)} onSave={note => set.mutate({ id: fail.id, s: 'failed', note })} />}</Page>
}
