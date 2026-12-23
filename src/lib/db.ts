import { createClient, FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js'
import { QueryClient, useMutation, useQuery } from '@tanstack/react-query'
import { has, t, type Key } from './i18n'
import { toast } from '../components/ui'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>
export type Role = 'owner' | 'manager' | 'receptionist' | 'laundry' | 'delivery'
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined, key = import.meta.env.VITE_SUPABASE_KEY as string | undefined
export const configured = Boolean(url && key)
export const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined
export const sb = createClient(url || 'http://localhost', key || 'missing')
export const qc = new QueryClient({ defaultOptions: { queries: { networkMode: 'always', staleTime: 10_000, retry: false /* supabase-js already retries failed reads */, refetchOnWindowFocus: true } } })

export class AppError extends Error { constructor(public code: string, public detail = '') { super(code) } }
export const toErr = (e: Row | null): AppError => {
  if (e instanceof AppError) return e
  const m = String(e?.message ?? ''), c = String(e?.code ?? '')
  if (/fetch|network|load failed/i.test(m)) return new AppError('network')
  if (has('err_' + m)) return new AppError(m, e?.details ?? '')
  if (m === 'possible_duplicate' || m === 'refund_required') return new AppError(m, e?.details ?? '')
  if (c === '42501' || c === 'PGRST301') return new AppError('forbidden')
  if (has('err_' + c)) return new AppError(c)
  if (c === '23514' || c.startsWith('22')) return new AppError('invalid_input')
  console.error(e); return new AppError('generic', m)
}
export const errText = (e: unknown) => { const x = e instanceof AppError ? e : toErr(e as Row); return t(has('err_' + x.code) ? ('err_' + x.code) as Key : 'err_generic') }

type Res = { data: unknown; error: unknown }
export const run = async <T = Row[]>(p: PromiseLike<Res>): Promise<T> => { const { data, error } = await p; if (error) throw toErr(error as Row); return data as T }
export const rpc = <T = Row>(fn: string, args: Row = {}) => run<T>(sb.rpc(fn, args))
export const invoke = async <T = Row>(fn: string, body: Row): Promise<T> => {
  const { data, error } = await sb.functions.invoke(fn, { body })
  if (error instanceof FunctionsHttpError) {
    if (error.context.status === 404 || error.context.status === 503) throw new AppError('function_missing')
    const j = await error.context.json().catch(() => ({})); throw toErr({ message: j.error ?? '' })
  }
  if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) throw new AppError('function_missing')
  if (error) throw toErr(error)
  return data
}

export const useQ = <T = Row[]>(k: unknown[], fn: () => Promise<T>, o: { enabled?: boolean; every?: number; stale?: number; keep?: boolean } = {}) =>
  useQuery({ queryKey: k, queryFn: fn, enabled: o.enabled, refetchInterval: o.every, staleTime: o.stale ?? 10_000, placeholderData: o.keep ? (p: T | undefined) => p as never : undefined })

/** Runs a change, refreshes what is on screen, and reports the result. */
export const useAct = <A, R>(fn: (a: A) => Promise<R>, o: { ok?: Key | null; onOk?: (r: R, a: A) => void; onErr?: (e: AppError) => boolean | void } = {}) =>
  useMutation({ mutationFn: fn, retry: false, networkMode: 'always',
    onSuccess: (r, a) => { qc.invalidateQueries(); wakeWorker(); if (o.ok !== null) toast(t(o.ok ?? 'saved')); o.onOk?.(r, a) },
    onError: e => { const x = toErr(e as Row); if (!o.onErr?.(x)) toast(errText(x), true) } })

let timer: ReturnType<typeof setTimeout> | undefined
/** Lets the background worker send queued messages and push right away instead of at the next scheduled run. */
const wakeWorker = () => {
  if (!VAPID && !(qc.getQueryData<Row>(['settings'])?.wa_api_enabled)) return
  clearTimeout(timer); timer = setTimeout(() => { sb.functions.invoke('dispatch', { body: {} }).catch(() => {}) }, 1500)
}

export const useSettings = () => useQ<Row>(['settings'], () => run<Row>(sb.from('settings').select('*').eq('id', 1).single()), { stale: 60_000 }).data
export const useStatuses = () => useQ(['statuses'], () => run(sb.from('order_statuses').select('*').order('sort')), { stale: 60_000 }).data ?? []
export const useStaff = (roles?: Role[]) => { const d = useQ(['staff'], () => run(sb.from('profiles').select('*').order('created_at')), { stale: 60_000 }).data ?? []; return roles ? d.filter(p => p.active && roles.includes(p.role)) : d }
export const useCatalogue = () => useQ<{ services: Row[]; garments: Row[]; prices: Row[] }>(['catalogue'], async () => {
  const [services, garments, prices] = await Promise.all([run(sb.from('services').select('*').order('sort')), run(sb.from('garments').select('*').order('sort')), run(sb.from('service_prices').select('*'))])
  return { services, garments, prices }
}, { stale: 60_000 })
export const LAUNDRY_ROLES: Role[] = ['laundry', 'manager', 'receptionist', 'owner'], DRIVER_ROLES: Role[] = ['delivery', 'laundry', 'receptionist', 'manager', 'owner']

const digits = (s: string) => s.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6f0))
/** PostgREST or-filter. Phones match with or without 0/+964; letters that Kurdish and Arabic keyboards type differently match each other. */
export const searchFilter = (raw: string, names: string[], phones: string[]) => {
  const s = digits(raw).replace(/[,()"\\%*]/g, ' ').trim(); if (!s) return null
  const out = names.map(c => `${c}.ilike."%${s.replace(/[يىی كکەهةۆوێ_]/g, '_')}%"`)
  if (/^[+\d\s-]{3,}$/.test(s)) { const d = s.replace(/\D/g, '').replace(/^(00964|964|0)0?/, ''); if (d.length >= 3) out.push(...phones.map(c => `${c}.ilike."%${d}%"`)) }
  return out.join(',')
}
export { digits }
