import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowRight, MessageCircle, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { rpc, run, sb, searchFilter, useAct, useQ, useSettings, useStatuses, type Row } from '../lib/db'
import { day, money, numf, parseNum, phoneE164, phoneShow, stamp } from '../lib/format'
import { nm, t, tk, type Key } from '../lib/i18n'
import { MessageModal, MsgStatus, PhoneLine } from '../components/WhatsApp'
import { Area, Badge, Btn, Chips, ConfirmModal, Empty, Field, FormModal, IconBtn, KV, MethodChips, Num, NumIn, Page, Panel, PhoneIn, SearchBox, Select, State, StatusPill, Tag, Text, useDebounced } from '../components/ui'

export function CustomerForm({ c, initial, onClose, onDone }: { c?: Row; initial?: { name?: string; phone?: string }; onClose: () => void; onDone?: (id: string) => void }) {
  const { mgmt, me } = useAuth(), [f, setF] = useState({ name: c?.name ?? initial?.name ?? '', phone: phoneShow(c?.phone) || initial?.phone || '', phone2: phoneShow(c?.phone2), whatsapp: phoneShow(c?.whatsapp), address: c?.address ?? '', notes: c?.notes ?? '', status: c?.status ?? 'active', lang: c?.lang ?? '', discount: String(+(c?.discount_percent ?? 0)) }), [tried, setTried] = useState(false), [dup, setDup] = useState<Row | null>(null)
  const up = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); if (k === 'phone') setDup(null) }
  const bad = { name: f.name.trim().length < 2, phone: !phoneE164(f.phone), phone2: Boolean(f.phone2) && !phoneE164(f.phone2), whatsapp: Boolean(f.whatsapp) && !phoneE164(f.whatsapp) }
  const save = useAct(async () => {
    const row: Row = { name: f.name, phone: f.phone, phone2: f.phone2 || null, whatsapp: f.whatsapp || null, address: f.address, notes: f.notes, status: f.status, lang: f.lang || null, ...(mgmt ? { discount_percent: parseNum(f.discount) || 0 } : {}) }
    return c ? run<Row>(sb.from('customers').update(row).eq('id', c.id).select('id').single()) : run<Row>(sb.from('customers').insert({ ...row, created_by: me!.id }).select('id').single())
  }, { onOk: r => { onClose(); onDone?.(r.id) }, onErr: e => { if (e.code !== '23505') return; run<Row | null>(sb.from('customers').select('id,name').eq('phone', phoneE164(f.phone)!).is('deleted_at', null).maybeSingle()).then(setDup); return true } })
  const phoneErr = (k: 'phone' | 'phone2' | 'whatsapp') => (tried || f[k].replace(/\D/g, '').length > 10) && bad[k] ? t('err_invalid_phone') : undefined
  return <FormModal title={t(c ? 'edit' : 'new_customer')} onClose={onClose} busy={save.isPending} onSave={() => { setTried(true); if (!Object.values(bad).some(Boolean)) save.mutate(undefined) }}>
    <Field label={t('full_name')} error={tried && bad.name ? t('err_required') : undefined}><Text value={f.name} onChange={up('name')} autoFocus={!initial?.name} maxLength={120} autoComplete="off" /></Field>
    <Field label={t('phone')} error={phoneErr('phone')}><PhoneIn value={f.phone} onChange={up('phone')} /></Field>
    {dup && <p role="alert" className="flex items-center gap-2 rounded-lg bg-warn-soft px-4 py-3 text-warn"><span className="flex-1">{t('exists_open')}: <b>{dup.name}</b></span><Btn small kind="line" onClick={() => { onClose(); onDone?.(dup.id) }}>{t('open')}</Btn></p>}
    <div className="grid grid-cols-2 gap-3"><Field label={t('phone2')} error={phoneErr('phone2')}><PhoneIn value={f.phone2} onChange={up('phone2')} placeholder={t('optional')} /></Field><Field label={t('whatsapp_no')} error={phoneErr('whatsapp')}><PhoneIn value={f.whatsapp} onChange={up('whatsapp')} placeholder={t('optional')} /></Field></div>
    <p className="!mt-1 text-[13px] text-mute">{t('whatsapp_no')}: {t('whatsapp_same')}</p>
    <Field label={t('address')}><Text value={f.address} onChange={up('address')} maxLength={500} /></Field><Field label={t('notes')}><Area rows={2} value={f.notes} onChange={up('notes')} maxLength={2000} /></Field>
    <div className="grid grid-cols-2 gap-3"><Field label={t('status')}><Select value={f.status} onChange={up('status')} options={(['active', 'vip', 'inactive', 'blocked'] as Key[]).map(k => [k, t(k)])} /></Field><Field label={t('msg_lang')}><Select value={f.lang} onChange={up('lang')} options={[['', t('default_')], ['ku', 'کوردی'], ['ar', 'العربية'], ['en', 'English']]} /></Field></div>
    {mgmt && <Field label={t('discount_pct')}><NumIn value={f.discount} onChange={up('discount')} /></Field>}
  </FormModal>
}
export const useCustomers = (q: string, filter: string, limit: number) => useQ(['customers', q, filter, limit], () => {
  let r = sb.from('customer_list').select('*'); const s = searchFilter(q, ['name', 'code'], ['phone', 'phone2', 'whatsapp']); if (s) r = r.or(s)
  if (filter === 'debt') r = r.gt('balance', 0).order('balance', { ascending: false }); else if (filter === 'frequent') r = r.eq('frequent', true).order('total_orders', { ascending: false }); else if (filter === 'vip') r = r.eq('status', 'vip')
  return run(r.order('created_at', { ascending: false }).limit(limit))
}, { keep: true })
export const CustTags = ({ c }: { c: Row }) => <>{c.status !== 'active' && <Badge tone={c.status === 'vip' ? 'gold' : c.status === 'blocked' ? 'bad' : 'mute'}>{t(c.status as Key)}</Badge>} {c.frequent && <Badge tone="good">{t('frequent')}</Badge>}</>

export function Customers() {
  const nav = useNavigate(), [q, setQ] = useState(''), [f, setF] = useState('all'), [n, setN] = useState(40), [add, setAdd] = useState(false), dq = useDebounced(q), list = useCustomers(dq, f, n)
  return <Page title={t('customers')} actions={<Btn onClick={() => setAdd(true)}><Plus size={19} />{t('new_customer')}</Btn>}>
    <div className="mb-3 space-y-3"><SearchBox value={q} onChange={setQ} placeholder={t('find_customer')} /><Chips label={t('status')} value={f} onChange={setF} options={[['all', t('all')], ['debt', t('outstanding')], ['frequent', t('frequent')], ['vip', t('vip')]]} /></div>
    <State q={list}>{!list.data?.length ? <Empty icon={Users} text={t(dq || f !== 'all' ? 'no_match' : 'no_customers')} action={!dq && f === 'all' && <Btn onClick={() => setAdd(true)}>{t('new_customer')}</Btn>} /> : <ul className="panel divide-y divide-line">
      {list.data.map(c => <li key={c.id} className="flex items-center gap-1 pe-2"><Link to={`/customers/${c.id}`} className="min-w-0 flex-1 px-4 py-3"><span className="flex flex-wrap items-center gap-x-2"><b>{c.name}</b><CustTags c={c} /></span><span className="flex flex-wrap gap-x-3 text-sm text-mute"><Num>{phoneShow(c.phone)}</Num><span>{t('total_orders')} <Num>{c.total_orders}</Num></span>{+c.balance > 0 && <b className="text-warn">{t('balance')} {money(c.balance)}</b>}</span></Link><PhoneLine phone={c.whatsapp || c.phone} customer={c.id} bare /></li>)}</ul>}
      {list.data?.length === n && <Btn kind="line" className="mt-3 w-full" onClick={() => setN(n + 40)}>{t('load_more')}</Btn>}</State>
    {add && <CustomerForm initial={/^[+\d\s٠-٩۰-۹]+$/.test(q) && q ? { phone: q } : { name: q }} onClose={() => setAdd(false)} onDone={id => nav(`/customers/${id}`)} />}
  </Page>
}

function MoneyForm({ c, mode, onClose }: { c: Row; mode: 'pay_debt' | 'add_credit' | 'pay_out' | 'adjust_points'; onClose: () => void }) {
  const [a, setA] = useState(mode === 'pay_debt' ? String(+c.balance) : mode === 'pay_out' ? String(+c.credit) : ''), [m, setM] = useState('cash'), [note, setNote] = useState(''), v = parseNum(a)
  const save = useAct<void, unknown>(() => mode === 'adjust_points' ? rpc('adjust_points', { p_customer: c.id, p_points: v, p_note: note }) : rpc(mode === 'pay_out' ? 'pay_out_credit' : mode, { p_customer: c.id, p_amount: v, p_method: m, p_note: note }), { onOk: onClose })
  return <FormModal title={t(mode)} onClose={onClose} onSave={() => save.mutate()} busy={save.isPending} disabled={!v || (mode !== 'adjust_points' && v < 0) || (mode === 'adjust_points' && !note.trim())}>
    {mode === 'pay_debt' && <p className="text-mute">{t('pay_debt_hint')}</p>}<Field label={t(mode === 'adjust_points' ? 'points' : 'amount')} hint={mode === 'adjust_points' ? t('adjust_hint') : undefined}><NumIn value={a} onChange={setA} autoFocus inputMode={mode === 'adjust_points' ? 'text' : 'decimal'} /></Field>
    {mode !== 'adjust_points' && <MethodChips value={m} onChange={setM} credit={mode === 'pay_debt' && +c.credit > 0} />}<Field label={t(mode === 'adjust_points' ? 'reason' : 'note')}><Text value={note} onChange={setNote} /></Field></FormModal>
}
export function CustomerPage() {
  const { id } = useParams(), nav = useNavigate(), { mgmt } = useAuth(), s = useSettings(), sts = useStatuses(), [tab, setTab] = useState('orders'), [mod, setMod] = useState('')
  const q = useQ<Row>(['customer', id], () => run<Row>(sb.from('customer_list').select('*').eq('id', id!).single())), c = q.data
  const orders = useQ(['c-orders', id], () => run(sb.from('order_list').select('*').eq('customer_id', id!).order('seq', { ascending: false }).limit(200))), pays = useQ(['c-pays', id], () => run(sb.from('payment_list').select('*').eq('customer_id', id!).order('created_at', { ascending: false }).limit(200)), { enabled: tab === 'payments' }), msgs = useQ(['c-msgs', id], () => run(sb.from('message_list').select('*').eq('customer_id', id!).order('created_at', { ascending: false }).limit(200)), { enabled: tab === 'messages' })
  const del = useAct<void, unknown>(() => rpc('delete_customer', { p_customer: id }), { ok: 'done', onOk: () => nav('/customers') })
  return <Page title={c?.name ?? t('customer')} back={<IconBtn label={t('back')} onClick={() => nav(-1)}><ArrowRight size={21} className="ltr:rotate-180" /></IconBtn>} actions={c && <><IconBtn label={t('edit')} onClick={() => setMod('edit')}><Pencil size={19} /></IconBtn>{mgmt && <IconBtn label={t('delete')} className="text-bad" onClick={() => setMod('del')}><Trash2 size={19} /></IconBtn>}</>}>
    <State q={q}>{c && <div className="grid gap-4 lg:grid-cols-[340px_1fr] lg:items-start">
      <div className="space-y-4"><Panel>
        <div className="mb-2 flex flex-wrap items-center gap-2"><Num className="text-mute">{c.code}</Num><CustTags c={c} />{+c.discount_percent > 0 && <Badge tone="gold">{t('discount')} {+c.discount_percent}%</Badge>}</div>
        {[c.phone, c.phone2, c.whatsapp !== c.phone && c.whatsapp].filter(Boolean).map((p: string) => <div key={p}><PhoneLine phone={p} customer={c.id} /></div>)}
        <Btn kind="wa" className="mt-2 w-full" onClick={() => setMod('msg')}><MessageCircle size={19} />{t('send_message')}</Btn>
        {c.address && <p className="mt-3">{c.address}</p>}{c.notes && <p className="mt-2 rounded-lg bg-gold-soft px-3 py-2 whitespace-pre-wrap">{c.notes}</p>}</Panel>
        <Panel><dl><KV k={t('balance')}><span className={+c.balance > 0 ? 'text-warn' : ''}>{money(c.balance)}</span></KV><KV k={t('credit')}>{money(c.credit)}</KV><KV k={t('total_orders')}>{numf(c.total_orders)}</KV><KV k={t('total_purchases')}>{money(c.total_purchases)}</KV><KV k={t('total_payments')}>{money(c.total_payments)}</KV>{s?.loyalty_enabled && <KV k={t('points')}>{numf(c.loyalty_points)}</KV>}<KV k={t('registered')}><Num>{day(c.created_at)}</Num></KV></dl>
          <div className="mt-3 flex flex-wrap gap-2">{+c.balance > 0 && <Btn small onClick={() => setMod('pay_debt')}>{t('pay_debt')}</Btn>}<Btn small kind="line" onClick={() => setMod('add_credit')}>{t('add_credit')}</Btn>{mgmt && +c.credit > 0 && <Btn small kind="line" onClick={() => setMod('pay_out')}>{t('pay_out')}</Btn>}{mgmt && s?.loyalty_enabled && <Btn small kind="line" onClick={() => setMod('adjust_points')}>{t('adjust_points')}</Btn>}</div></Panel></div>
      <div><div className="mb-3 flex items-center gap-2"><div className="min-w-0 flex-1"><Chips label={t('history')} value={tab} onChange={setTab} options={[['orders', t('orders')], ['payments', t('payments')], ['messages', t('communication')]]} /></div><Link to={`/orders/new?c=${c.id}`} className="btn btn-main btn-sm"><Plus size={17} />{t('new_order')}</Link></div>
        {tab === 'orders' && <State q={orders}>{!orders.data?.length ? <Empty text={t('no_orders')} /> : <ul className="panel divide-y divide-line">{orders.data.map(o => <li key={o.id}><Link to={`/orders/${o.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3"><Tag no={o.order_no} /><StatusPill s={sts.find(x => x.key === o.status)} label={nm(sts.find(x => x.key === o.status))} /><Num className="text-sm text-mute">{day(o.received_at)}</Num><b className="ms-auto">{money(o.total)}</b>{+o.balance > 0 && <span className="text-sm text-warn">{t('balance')} {money(o.balance)}</span>}</Link></li>)}</ul>}</State>}
        {tab === 'payments' && <State q={pays}>{!pays.data?.length ? <Empty text={t('no_payments')} /> : <ul className="panel divide-y divide-line">{pays.data.map(p => <li key={p.id} className="flex items-center gap-3 px-4 py-3"><span className="flex-1"><b>{tk('k_', p.kind)}</b> <span className="text-mute">{t(p.method as Key)}</span><Num className="block text-sm text-mute">{p.receipt_no} {p.order_no} {stamp(p.created_at)}</Num>{p.note && <span className="block text-sm">{p.note}</span>}</span><b className={+p.cash_delta < 0 ? 'text-bad' : ''}>{money(+p.cash_delta || p.amount)}</b></li>)}</ul>}</State>}
        {tab === 'messages' && <State q={msgs}>{!msgs.data?.length ? <Empty icon={MessageCircle} text={t('no_messages')} /> : <ul className="panel divide-y divide-line">{msgs.data.map(m => <MsgRow key={m.id} m={m} />)}</ul>}</State>}
      </div></div>}</State>
    {c && mod === 'edit' && <CustomerForm c={c} onClose={() => setMod('')} />}{c && mod === 'msg' && <MessageModal customer={c.id} initial={+c.balance > 0 ? 'balance_reminder' : ''} onClose={() => setMod('')} />}
    {c && ['pay_debt', 'add_credit', 'pay_out', 'adjust_points'].includes(mod) && <MoneyForm c={c} mode={mod as 'pay_debt'} onClose={() => setMod('')} />}
    {mod === 'del' && <ConfirmModal bad title={t('delete')} text={t('delete_customer_q')} busy={del.isPending} onClose={() => setMod('')} onYes={() => del.mutate()} />}
  </Page>
}
export const MsgRow = ({ m, who }: { m: Row; who?: boolean }) => <li className="px-4 py-3"><div className="flex flex-wrap items-center gap-2">{who && m.customer_id && <Link to={`/customers/${m.customer_id}`} className="font-bold">{m.customer_name}</Link>}<span className="text-sm text-mute">{m.channel === 'sms' ? 'SMS' : t('whatsapp')}{m.template_key && ` ${tk('t_', m.template_key)}`}</span><MsgStatus m={m} /><Num className="ms-auto text-sm text-mute">{stamp(m.created_at)}</Num></div>{m.body && <p className="mt-1 whitespace-pre-wrap text-[14px]" dir="auto">{m.body}</p>}{m.error && <p className="mt-1 text-sm text-bad" dir="ltr">{m.error}</p>}<p className="text-[13px] text-mute">{m.order_no && <Link to={`/orders/${m.order_id}`}><Num>{m.order_no}</Num></Link>} {m.employee}</p></li>
