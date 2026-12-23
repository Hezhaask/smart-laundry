import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPin, Pencil, Plus, Truck } from 'lucide-react'
import { DRIVER_ROLES, rpc, run, sb, useAct, useQ, useStaff, type Row } from '../lib/db'
import { day, fromInput, money, parseNum, phoneShow, stamp, toInput } from '../lib/format'
import { t, tk, type Key } from '../lib/i18n'
import { PhoneLine } from '../components/WhatsApp'
import { Area, Badge, Btn, Chips, Empty, Field, FormModal, IconBtn, Num, NumIn, Page, SearchBox, Select, State, Tag, Text, useDebounced } from '../components/ui'
import { useCustomers } from './Customers'

export const mapLink = (a: string) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a)
export function DeliveryForm({ order, d, onClose }: { order?: Row; d?: Row; onClose: () => void }) {
  const staff = useStaff(DRIVER_ROLES), [type, setType] = useState(d?.type ?? (order ? 'delivery' : 'pickup')), [at, setAt] = useState(d ? toInput(d.scheduled_at) : toInput(new Date(Date.now() + 36e5))), [emp, setEmp] = useState(d?.employee_id ?? ''), [fee, setFee] = useState(d ? String(+d.fee) : ''), [addr, setAddr] = useState(d?.address ?? ''), [notes, setNotes] = useState(d?.notes ?? ''), [c, setC] = useState<Row | null>(null), [q, setQ] = useState(''), dq = useDebounced(q), found = useCustomers(dq, 'all', 5).data ?? []
  const save = useAct<void, unknown>(() => rpc('schedule_delivery', { p: { id: d?.id, order_id: order?.id, customer_id: c?.id, type, scheduled_at: fromInput(at), employee_id: emp, fee: parseNum(fee) || 0, address: addr, notes } }), { onOk: onClose }), known = Boolean(order || d || c)
  return <FormModal title={t(d ? 'edit' : order ? 'schedule' : 'new_pickup')} onClose={onClose} onSave={() => save.mutate()} busy={save.isPending} disabled={!known || !at}>
    {!order && !d && (c ? <div className="flex items-center gap-2"><b className="flex-1">{c.name} <Num className="font-normal text-mute">{phoneShow(c.phone)}</Num></b><Btn small kind="line" onClick={() => setC(null)}>{t('change')}</Btn></div> : <div><SearchBox value={q} onChange={setQ} placeholder={t('find_customer')} autoFocus /><ul className="divide-y divide-line">{found.map(x => <li key={x.id}><button type="button" className="flex min-h-11 w-full items-center justify-between" onClick={() => { setC(x); setAddr(x.address) }}><b>{x.name}</b><Num className="text-mute">{phoneShow(x.phone)}</Num></button></li>)}</ul></div>)}
    {order && !d && <Chips label={t('kind')} value={type} onChange={setType} options={[['delivery', t('delivery')], ['pickup', t('pickup')]]} />}
    <Field label={t('scheduled_at')}><Text type="datetime-local" dir="ltr" value={at} onChange={setAt} /></Field><Field label={t('address')}><Text value={addr} onChange={setAddr} /></Field>
    <div className="grid grid-cols-2 gap-3"><Field label={t('driver')}><Select value={emp} onChange={setEmp} options={[['', t('unassigned')], ...staff.map(p => [p.id, p.full_name] as [string, string])]} /></Field><Field label={t('fee')}><NumIn value={fee} onChange={setFee} placeholder="0" /></Field></div><Field label={t('notes')}><Area rows={2} value={notes} onChange={setNotes} /></Field></FormModal>
}
export function Deliveries() {
  const [tab, setTab] = useState('up'), [add, setAdd] = useState(false), [ed, setEd] = useState<Row | null>(null)
  const q = useQ(['deliveries', tab], () => run(tab === 'up' ? sb.from('delivery_list').select('*').in('status', ['scheduled', 'en_route', 'failed']).order('scheduled_at').limit(200) : sb.from('delivery_list').select('*').in('status', ['completed', 'cancelled']).order('scheduled_at', { ascending: false }).limit(200)), { every: 60_000 })
  const set = useAct((a: { id: string; s: string }) => rpc('set_delivery_status', { p_delivery: a.id, p_status: a.s }))
  const groups = Object.entries((q.data ?? []).reduce<Record<string, Row[]>>((a, d) => { (a[day(d.scheduled_at)] ??= []).push(d); return a }, {}))
  return <Page title={t('deliveries')} actions={<Btn onClick={() => setAdd(true)}><Plus size={19} />{t('new_pickup')}</Btn>}>
    <div className="mb-3"><Chips label={t('deliveries')} value={tab} onChange={setTab} options={[['up', t('upcoming')], ['past', t('past')]]} /></div>
    <State q={q}>{!groups.length ? <Empty icon={Truck} text={t('no_deliveries')} /> : groups.map(([g, l]) => <section key={g} className="mb-5"><h2 className="mb-2 font-bold"><Num>{g}</Num> {g === day(new Date().toISOString()) && <Badge tone="good">{t('today')}</Badge>}</h2><ul className="panel divide-y divide-line">{l.map(d => <li key={d.id} className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-2"><Num className="text-lg font-bold">{stamp(d.scheduled_at).slice(11)}</Num><Badge tone={d.type === 'pickup' ? 'gold' : 'good'}>{t(d.type as Key)}</Badge><Badge tone={d.status === 'failed' ? 'bad' : 'mute'}>{tk('d_', d.status)}</Badge>{d.order_no && <Tag no={d.order_no} to={`/orders/${d.order_id}`} />}<span className="ms-auto text-sm text-mute">{d.employee ?? t('unassigned')}</span></div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3"><Link to={`/customers/${d.customer_id}`} className="font-bold">{d.customer_name}</Link><PhoneLine phone={d.customer_whatsapp} customer={d.customer_id} bare />{d.address && <a href={mapLink(d.address)} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-sm"><MapPin size={16} />{d.address}</a>}{+d.fee > 0 && <span className="text-sm">{money(d.fee)}</span>}</div>{d.notes && <p className="text-sm text-mute whitespace-pre-wrap">{d.notes}</p>}
      {tab === 'up' ? <div className="mt-2 flex flex-wrap gap-2">{d.status !== 'en_route' && <Btn small kind="line" disabled={set.isPending} onClick={() => set.mutate({ id: d.id, s: 'en_route' })}>{t('start_run')}</Btn>}<Btn small disabled={set.isPending} onClick={() => set.mutate({ id: d.id, s: 'completed' })}>{t('mark_done')}</Btn><Btn small kind="line" disabled={set.isPending} onClick={() => set.mutate({ id: d.id, s: 'cancelled' })}>{t('cancel')}</Btn><IconBtn label={t('edit')} onClick={() => setEd(d)}><Pencil size={17} /></IconBtn></div>
        : d.type === 'pickup' && d.status === 'completed' && !d.order_id && <Link to={`/orders/new?c=${d.customer_id}&pickup=${d.id}`} className="btn btn-main btn-sm mt-2">{t('create_from_pickup')}</Link>}
    </li>)}</ul></section>)}</State>{add && <DeliveryForm onClose={() => setAdd(false)} />}{ed && <DeliveryForm d={ed} onClose={() => setEd(null)} />}</Page>
}
