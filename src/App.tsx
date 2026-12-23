import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Bell, Boxes, CalendarCheck, ClipboardList, FileBarChart, History, Home, LogOut, Menu, MessageCircle, Moon, Plus, QrCode, Settings2, Shirt, Sun, Truck, UserCog, Users, Wallet, WifiOff, ReceiptText, type LucideIcon } from 'lucide-react'
import { useAuth } from './lib/auth'
import { configured, rpc, run, sb, useQ, useSettings, type Row } from './lib/db'
import { hadLang, setLang, setTheme, t, useLang, type Key, type Lang } from './lib/i18n'
import { Btn, Field, IconBtn, Modal, Spinner, Text, Toasts } from './components/ui'
import { Scanner } from './components/Scanner'
import { Dashboard } from './pages/Dashboard'
import { NewOrder, OrderPage, Orders } from './pages/Orders'
import { CustomerPage, Customers } from './pages/Customers'
const Payments = lazy(() => import('./pages/Money').then(m => ({ default: m.Payments }))), Expenses = lazy(() => import('./pages/Money').then(m => ({ default: m.Expenses }))), Closing = lazy(() => import('./pages/Money').then(m => ({ default: m.Closing })))
const Services = lazy(() => import('./pages/Services').then(m => ({ default: m.Services }))), Inventory = lazy(() => import('./pages/Inventory').then(m => ({ default: m.Inventory }))), Deliveries = lazy(() => import('./pages/Deliveries').then(m => ({ default: m.Deliveries })))
const Messages = lazy(() => import('./pages/Messages').then(m => ({ default: m.Messages }))), Reports = lazy(() => import('./pages/Reports').then(m => ({ default: m.Reports }))), Staff = lazy(() => import('./pages/Staff').then(m => ({ default: m.Staff }))), Activity = lazy(() => import('./pages/Staff').then(m => ({ default: m.Activity })))
const Settings = lazy(() => import('./pages/Settings').then(m => ({ default: m.Settings }))), Notifications = lazy(() => import('./pages/Notifications').then(m => ({ default: m.Notifications })))
const Tasks = lazy(() => import('./pages/Field').then(m => ({ default: m.Tasks }))), Runs = lazy(() => import('./pages/Field').then(m => ({ default: m.Runs })))

type Nav = [string, Key, LucideIcon]
const FRONT: Nav[] = [['/', 'dashboard', Home], ['/orders', 'orders', ClipboardList], ['/customers', 'customers', Users], ['/deliveries', 'deliveries', Truck], ['/messages', 'messages', MessageCircle], ['/payments', 'payments', Wallet], ['/closing', 'closing', CalendarCheck]]
const MGMT: Nav[] = [['/expenses', 'expenses', ReceiptText], ['/services', 'services', Shirt], ['/inventory', 'inventory', Boxes], ['/reports', 'reports', FileBarChart], ['/activity', 'activity', History]]
const OWNER: Nav[] = [['/staff', 'staff', UserCog], ['/settings', 'settings', Settings2]]

const LangSwitch = () => { const { lang } = useLang(); return <div role="group" aria-label={t('language')} className="flex rounded-lg border border-line p-0.5">{([['ku', 'کوردی'], ['ar', 'العربية'], ['en', 'English']] as [Lang, string][]).map(([l, n]) => <button key={l} aria-pressed={lang === l} onClick={() => setLang(l)} className={`min-h-9 flex-1 rounded-md px-3 text-sm font-semibold ${lang === l ? 'bg-brand text-brand-ink' : 'text-mute'}`}>{n}</button>)}</div> }
const ThemeBtn = () => { const { theme } = useLang(); return <IconBtn label={t(theme === 'dark' ? 'light' : 'dark')} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</IconBtn> }

function Login() {
  const [email, setEmail] = useState(''), [pass, setPass] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState<Key | ''>('')
  const go = async () => { setBusy(true); setErr(''); const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pass }); setBusy(false); if (error) setErr(/fetch|network/i.test(error.message) ? 'err_network' : 'err_login') }
  return <main className="grid min-h-dvh place-items-center px-5 py-8"><div className="w-full max-w-sm">
    <img src="/icon.svg" alt="" className="mb-5 h-16 w-16" /><h1 className="mb-6 text-2xl font-bold">{t('app')}</h1>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); go() }}>
      <Field label={t('email')}><Text type="email" dir="ltr" autoComplete="username" required value={email} onChange={setEmail} /></Field>
      <Field label={t('password')}><Text type="password" dir="ltr" autoComplete="current-password" required value={pass} onChange={setPass} /></Field>
      {err && <p role="alert" className="rounded-lg bg-bad-soft px-4 py-3 text-bad">{t(err)}</p>}
      <Btn type="submit" busy={busy} className="w-full">{t('sign_in')}</Btn></form>
    <p className="my-5 text-sm text-mute">{t('login_hint')}</p><div className="flex items-center gap-2"><div className="flex-1"><LangSwitch /></div><ThemeBtn /></div>
  </div></main>
}
const Setup = () => <main className="mx-auto grid min-h-dvh max-w-md place-items-center px-5"><div className="space-y-4"><img src="/icon.svg" alt="" className="h-14 w-14" /><h1 className="text-xl font-bold">{t('setup_needed')}</h1><p>{t('setup_text')}</p><pre dir="ltr" className="overflow-x-auto rounded-lg bg-sunk p-4 text-sm">VITE_SUPABASE_URL{'\n'}VITE_SUPABASE_KEY</pre><LangSwitch /></div></main>

export const useUnread = () => {
  const { me, role } = useAuth()
  return useQ<number>(['unread', me?.id], async () => {
    const r = await run(sb.from('notification_reads').select('last_read_id')); const { count, error } = await sb.from('notifications').select('id', { count: 'exact', head: true }).gt('id', r[0]?.last_read_id ?? 0); if (error) throw error; return count ?? 0
  }, { enabled: Boolean(role), every: 30_000 }).data ?? 0
}
const Bellish = () => { const n = useUnread(); return <NavLink to="/notifications" className="icon-btn relative" aria-label={`${t('notifications')} ${n || ''}`}><Bell size={21} />{n > 0 && <b className="num absolute end-0.5 top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-bad px-1 text-[11px] text-page">{n > 99 ? '99+' : n}</b>}</NavLink> }

/** A receipt QR opens this address, from the in-app scanner or the phone's own camera. */
function OpenQr() {
  const { token } = useParams(), { front } = useAuth()
  const q = useQ<string | null>(['qr', token], async () => {
    if (front) return (await run<Row | null>(sb.from('orders').select('id').eq('qr_token', token!).maybeSingle()))?.id ?? null
    return (await rpc<Row[]>('my_tasks')).find(x => x.qr_token === token)?.id ?? null
  })
  if (q.isPending) return <Spinner />
  return q.data ? <Navigate replace to={front ? `/orders/${q.data}` : `/#${q.data}`} /> : <p className="p-10 text-center">{t('err_not_found')}</p>
}

function Shell() {
  const { me, role, front, mgmt } = useAuth(), s = useSettings(), [more, setMore] = useState(false), [scan, setScan] = useState(false), loc = useLocation(), nav = useNavigate()
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => { const f = () => setOnline(navigator.onLine); addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f) } }, [])
  useEffect(() => { setMore(false); if (!loc.hash) scrollTo(0, 0) }, [loc.pathname])
  useEffect(() => { if (s && !hadLang()) setLang(s.default_lang, false) }, [s?.default_lang])
  useEffect(() => { if (front) rpc('scan_reminders').catch(() => {}); if (!front) return; const i = setInterval(() => rpc('scan_reminders').catch(() => {}), 300_000); return () => clearInterval(i) }, [front])
  const items = front ? [...FRONT, ...(mgmt ? MGMT : []), ...(role === 'owner' ? OWNER : [])] : [], tabs = [FRONT[0], FRONT[1], FRONT[2]]
  const Side = ({ list }: { list: Nav[] }) => <>{list.map(([to, k, I]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-lg px-3 font-semibold ${isActive ? 'bg-brand-soft text-brand-text' : 'text-ink hover:bg-sunk'}`}><I size={20} />{t(k)}</NavLink>)}</>
  const foot = <div className="space-y-2 border-t border-line pt-3"><div className="flex items-center gap-1"><div className="min-w-0 flex-1 px-1"><b className="block truncate">{me?.full_name}</b><span className="text-sm text-mute">{t(`role_${role}` as Key)}</span></div><ThemeBtn /><IconBtn label={t('logout')} onClick={() => sb.auth.signOut()}><LogOut size={20} className="rtl:-scale-x-100" /></IconBtn></div><LangSwitch /></div>
  return <div className="lg:flex">
    {front && <aside className="sticky top-0 hidden h-dvh w-64 flex-none flex-col gap-1 border-e border-line bg-surface p-4 lg:flex"><div className="mb-3 flex items-center gap-3">{s?.logo ? <img src={s.logo} alt="" className="h-11 w-11 rounded-lg bg-white object-contain" /> : <img src="/icon.svg" alt="" className="h-11 w-11" />}<b className="leading-tight">{s?.business_name || t('app')}</b></div><Btn className="mb-2" onClick={() => nav('/orders/new')}><Plus size={19} />{t('new_order')}</Btn><nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto"><Side list={items} /></nav>{foot}</aside>}
    <div className="min-w-0 flex-1">
      <div className="sticky top-0 z-30 flex items-center gap-1 border-b border-line bg-surface px-3 py-1.5" style={{ paddingTop: 'max(6px, env(safe-area-inset-top))' }}>
        <div className={`flex min-w-0 flex-1 items-center gap-2.5 ${front ? 'lg:invisible' : ''}`}>{s?.logo ? <img src={s.logo} alt="" className="h-9 w-9 rounded-lg bg-white object-contain" /> : <img src="/icon.svg" alt="" className="h-9 w-9" />}<b className="truncate">{s?.business_name || t('app')}</b></div>
        {role !== 'delivery' && <IconBtn label={t('find_order')} onClick={() => setScan(true)}><QrCode size={21} /></IconBtn>}<Bellish />{!front && <IconBtn label={t('more')} onClick={() => setMore(true)}><Menu size={21} /></IconBtn>}
      </div>
      {!online && <div role="alert" className="flex items-center gap-2 bg-warn-soft px-4 py-2 text-sm text-warn"><WifiOff size={17} className="flex-none" />{t('offline')}</div>}
      <main><Suspense fallback={<Spinner />}><Routes>
        {front ? <>
          <Route path="/" element={<Dashboard />} /><Route path="/orders" element={<Orders />} /><Route path="/orders/new" element={<NewOrder />} /><Route path="/orders/:id" element={<OrderPage />} /><Route path="/customers" element={<Customers />} /><Route path="/customers/:id" element={<CustomerPage />} />
          <Route path="/deliveries" element={<Deliveries />} /><Route path="/messages" element={<Messages />} /><Route path="/payments" element={<Payments />} /><Route path="/closing" element={<Closing />} />
          {mgmt && <><Route path="/expenses" element={<Expenses />} /><Route path="/services" element={<Services />} /><Route path="/inventory" element={<Inventory />} /><Route path="/reports" element={<Reports />} /><Route path="/activity" element={<Activity />} /></>}
          {role === 'owner' && <><Route path="/staff" element={<Staff />} /><Route path="/settings" element={<Settings />} /></>}
        </> : <Route path="/" element={role === 'laundry' ? <Tasks /> : <Runs />} />}
        <Route path="/notifications" element={<Notifications />} /><Route path="/o/:token" element={<OpenQr />} /><Route path="*" element={<Navigate to="/" replace />} />
      </Routes></Suspense></main>
    </div>
    {front && !loc.pathname.startsWith('/orders/new') && <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface lg:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      {[tabs[0], tabs[1], null, tabs[2]].map(x => x ? <NavLink key={x[0]} to={x[0]} end={x[0] === '/'} className={({ isActive }) => `flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-[12px] font-semibold ${isActive ? 'text-brand-text' : 'text-mute'}`}>{(() => { const I = x[2]; return <I size={22} /> })()}{t(x[1])}</NavLink> : <NavLink key="new" to="/orders/new" aria-label={t('new_order')} className="grid place-items-center"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand text-brand-ink"><Plus size={26} /></span></NavLink>)}
      <button onClick={() => setMore(true)} className="flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-[12px] font-semibold text-mute"><Menu size={22} />{t('more')}</button></nav>}
    {more && <Modal title={t('more')} onClose={() => setMore(false)}><nav className="mb-4 grid grid-cols-2 gap-1"><Side list={items.filter(i => !tabs.some(x => x[0] === i[0]))} /></nav>{foot}</Modal>}
    {scan && <Scanner onClose={() => setScan(false)} />}
  </div>
}
export function App() {
  useLang(); const { session, ready, role, failed } = useAuth()
  return <><Toasts />{!configured ? <Setup /> : !ready && (navigator.onLine || !session) ? <Spinner /> : !session ? <Login /> : failed || (!role && !navigator.onLine) ? <main className="grid min-h-dvh place-items-center p-6 text-center"><div role="alert" className="flex flex-col items-center gap-4"><WifiOff size={30} className="text-mute" /><p>{t(navigator.onLine ? 'err_network' : 'offline')}</p><Btn onClick={() => failed ? failed() : location.reload()}>{t('retry')}</Btn></div></main> : !role ? <main className="grid min-h-dvh place-items-center p-6 text-center"><div className="space-y-4"><p>{t('no_access')}</p><Btn kind="line" onClick={() => sb.auth.signOut()}>{t('logout')}</Btn></div></main> : <Shell />}</>
}
