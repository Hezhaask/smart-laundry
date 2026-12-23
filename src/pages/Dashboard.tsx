import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, ChevronLeft, Circle, MessageCircle, Plus } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { rpc, sb, useCatalogue, useQ, useSettings, useStaff, useStatuses, type Row } from '../lib/db'
import { money, numf, stamp } from '../lib/format'
import { nj, nm, t, tk } from '../lib/i18n'
import { RankBars } from '../components/RankBars'
import { Num, Page, Panel, State, StatusPill, Tag } from '../components/ui'

const RevenueBars = lazy(() => import('../components/Charts').then(m => ({ default: m.RevenueBars }))), GrowthArea = lazy(() => import('../components/Charts').then(m => ({ default: m.GrowthArea })))
const Fig = ({ k, v, hint, tone }: { k: string; v: string; hint?: string; tone?: string }) => <div className="min-w-0"><dt className="text-sm text-mute">{k}</dt><dd className={`text-lg font-bold leading-snug ${tone ?? ''}`}>{v}</dd>{hint && <dd className="text-[12.5px] text-mute">{hint}</dd>}</div>

function SetupList() {
  const s = useSettings(), cat = useCatalogue().data, staff = useStaff()
  if (!s || !cat) return null
  const steps: [boolean, string, 'setup_name' | 'setup_prices' | 'setup_staff'][] = [[Boolean(s.business_name && s.phones?.length), '/settings', 'setup_name'], [cat.services.some(x => +x.price > 0) || cat.prices.length > 0, '/services', 'setup_prices'], [staff.length > 1, '/staff', 'setup_staff']]
  if (steps.every(x => x[0])) return null
  return <Panel title={t('setup_title')} className="mb-4"><ul>{steps.map(([ok, to, k]) => <li key={k}><Link to={to} className="flex min-h-11 items-center gap-3">{ok ? <CheckCircle2 className="text-brand-text" size={21} /> : <Circle className="text-gold" size={21} />}<span className={`flex-1 ${ok ? 'text-mute line-through' : 'font-semibold'}`}>{t(k)}</span><ChevronLeft size={18} className="text-mute ltr:rotate-180" /></Link></li>)}</ul></Panel>
}
export function Dashboard() {
  const { mgmt, role } = useAuth(), sts = useStatuses()
  const q = useQ<Row>(['dashboard'], () => rpc('dashboard'), { every: 60_000 }), d = q.data
  const todo = useQ<number>(['todo-count'], async () => { const { count, error } = await sb.from('message_todo').select('order_id', { count: 'exact', head: true }); if (error) throw error; return count ?? 0 }, { every: 60_000 }).data ?? 0
  const st = (k: string) => sts.find(s => s.key === k), md = (v: string) => v.slice(5).replace('-', '/'), ym = (v: string) => v.slice(2).replace('-', '/')
  return <Page title={t('dashboard')} actions={<Link to="/orders/new" className="btn btn-main max-lg:hidden"><Plus size={19} />{t('new_order')}</Link>}>
    <State q={q}>{d && <>
      {role === 'owner' && <SetupList />}
      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <Panel><dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3"><div className="col-span-2 sm:col-span-3"><dt className="text-mute">{t('collected_today')}</dt><dd className="text-3xl font-extrabold leading-tight">{money(d.collected_today)}</dd></div>
          <Fig k={t('value_today')} v={money(d.value_today)} /><Fig k={t('orders_today')} v={numf(d.orders_today)} /><Fig k={t('outstanding')} v={money(d.outstanding)} tone={+d.outstanding > 0 ? 'text-warn' : ''} /><Fig k={t('total_customers')} v={numf(d.customers)} /><Fig k={t('delivered_n')} v={numf(d.delivered)} /><Fig k={t('processing')} v={numf(d.processing)} /></dl></Panel>
        {mgmt ? <Panel title={t('this_month')}><dl className="grid grid-cols-2 gap-4"><Fig k={t('month_value')} v={money(d.value_month)} /><Fig k={t('month_collected')} v={money(d.collected_month)} /><Fig k={t('expenses')} v={money(d.expenses_month)} /><Fig k={t('net_profit')} v={money(d.profit_month)} hint={t('profit_hint')} tone={+d.profit_month < 0 ? 'text-bad' : 'text-brand-text'} /></dl></Panel> : null}
      </div>
      {(+d.overdue > 0 || todo > 0) && <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {+d.overdue > 0 && <Link to="/orders?f=overdue" className="flex min-h-14 items-center gap-3 rounded-xl bg-bad-soft px-4 font-semibold text-bad"><AlertTriangle size={21} /><Num>{d.overdue}</Num> {t('overdue')}<ChevronLeft size={18} className="ms-auto ltr:rotate-180" /></Link>}
        {todo > 0 && <Link to="/messages" className="flex min-h-14 items-center gap-3 rounded-xl bg-brand-soft px-4 font-semibold text-brand-text"><MessageCircle size={21} /><Num>{todo}</Num> {t('to_send')}<ChevronLeft size={18} className="ms-auto ltr:rotate-180" /></Link>}
      </div>}
      <h2 className="mb-1 mt-6 font-bold">{t('shop_line')}</h2>
      <div className="rope -mx-4 lg:mx-0 lg:px-3">{d.by_status.filter((s: Row) => !['delivered', 'cancelled'].includes(st(s.key)?.kind)).map((s: Row) => <Link key={s.key} to={`/orders?f=${s.key}`} className="hang"><span><b className={`num block text-2xl leading-none ${s.n ? '' : 'text-mute opacity-60'}`}>{s.n}</b><span className="mt-1.5 block text-[13px] leading-tight text-mute">{nm(st(s.key))}</span></span></Link>)}</div>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {mgmt && <Suspense fallback={<div className="panel min-h-72 lg:col-span-2" />}><RevenueBars title={t('daily_revenue')} data={d.daily} fmt={md} /><RevenueBars title={t('monthly_revenue')} data={d.monthly} fmt={ym} /></Suspense>}
        <RankBars title={t('orders_by_status')} rows={d.by_status.map((s: Row) => ({ name: nm(st(s.key)), n: s.n }))} /><RankBars title={t('popular_services')} rows={d.services.map((s: Row) => ({ name: nj(s.name), n: +s.qty }))} />
        {mgmt && <Suspense fallback={<div className="panel min-h-72" />}><GrowthArea title={t('customer_growth')} data={d.growth} fmt={ym} /></Suspense>}
        <Panel title={t('recent_payments')} pad={false}>{!d.recent_payments.length ? <p className="p-6 text-center text-mute">{t('no_payments')}</p> : <ul className="divide-y divide-line">{d.recent_payments.map((p: Row) => <li key={p.id}><Link to={p.order_id ? `/orders/${p.order_id}` : `/customers/${p.customer_id}`} className="flex items-center gap-3 px-4 py-2.5"><span className="min-w-0 flex-1"><b className="block truncate">{p.customer}</b><span className="text-[13px] text-mute">{tk('k_', p.kind)} <Num>{p.order_no}</Num></span></span><span className="text-end"><b className={+p.cash_delta < 0 ? 'text-bad' : ''}>{money(+p.cash_delta || p.amount)}</b><Num className="block text-[13px] text-mute">{stamp(p.created_at)}</Num></span></Link></li>)}</ul>}</Panel>
        <Panel title={t('recent_activity')} pad={false}>{!d.recent_orders.length ? <div className="p-6 text-center text-mute"><p className="mb-3">{t('no_orders')}</p><Link to="/orders/new" className="btn btn-main">{t('new_order')}</Link></div> : <ul className="divide-y divide-line">{d.recent_orders.map((o: Row) => <li key={o.id}><Link to={`/orders/${o.id}`} className="flex items-center gap-3 px-4 py-2.5"><Tag no={o.order_no} /><b className="min-w-0 flex-1 truncate">{o.customer}</b><StatusPill s={st(o.status)} label={nm(st(o.status))} /></Link></li>)}</ul>}</Panel>
      </div></>}</State>
  </Page>
}
