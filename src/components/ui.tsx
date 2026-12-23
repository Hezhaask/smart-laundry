import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { AlertTriangle, Check, LoaderCircle, Search, X, type LucideIcon } from 'lucide-react'
import { t, type Key } from '../lib/i18n'
import { errText, type Row } from '../lib/db'
import { phoneE164 } from '../lib/format'

// ---------------------------------------------------------------- toasts
let toasts: { id: number; text: string; bad?: boolean }[] = []; const subs = new Set<() => void>(); let nextId = 1
const emit = () => subs.forEach(f => f())
export const toast = (text: string, bad = false) => { const id = nextId++; toasts = [...toasts.slice(-2), { id, text, bad }]; emit(); setTimeout(() => { toasts = toasts.filter(x => x.id !== id); emit() }, bad ? 6000 : 2600) }
export function Toasts() {
  const list = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => toasts)
  return createPortal(<div aria-live="polite" className="fixed inset-x-3 top-3 z-[90] flex flex-col items-center gap-2 pointer-events-none print:hidden" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
    {list.map(x => <div key={x.id} role={x.bad ? 'alert' : 'status'} className={`flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold max-w-md shadow-lg ${x.bad ? 'bg-bad text-page' : 'bg-ink text-page'}`}>{x.bad ? <AlertTriangle size={18} className="flex-none" /> : <Check size={18} className="flex-none" />}{x.text}</div>)}
  </div>, document.body)
}

// ---------------------------------------------------------------- layout
export const Page = ({ title, actions, back, children }: { title: ReactNode; actions?: ReactNode; back?: ReactNode; children: ReactNode }) => (
  <div className="mx-auto w-full max-w-6xl px-4 pt-4 pb-28 lg:px-8 lg:pt-7 lg:pb-12">
    <header className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">{back}<h1 className="text-xl font-bold lg:text-2xl me-auto">{title}</h1>{actions}</header>{children}
  </div>)
export const Panel = ({ title, action, children, className = '', pad = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) => (
  <section className={`panel min-w-0 ${className}`}>{title && <div className="flex items-center gap-2 px-4 pt-3.5 pb-1"><h2 className="me-auto font-bold">{title}</h2>{action}</div>}<div className={pad ? 'p-4' : ''}>{children}</div></section>)
export const Spinner = () => <div className="grid place-items-center py-16 text-mute" role="status"><LoaderCircle className="animate-spin" aria-label={t('loading')} /></div>
export const Empty = ({ icon: I, text, action }: { icon?: LucideIcon; text: string; action?: ReactNode }) => <div className="flex flex-col items-center gap-3 px-6 py-12 text-center text-mute">{I && <I size={30} strokeWidth={1.5} />}<p className="max-w-sm">{text}</p>{action}</div>
type Q = { isPending: boolean; error: unknown; refetch: () => void }
export const State = ({ q, children }: { q: Q; children: ReactNode }) => q.error ? <div className="flex flex-col items-center gap-3 px-6 py-12 text-center" role="alert"><AlertTriangle className="text-bad" /><p>{errText(q.error)}</p><button className="btn btn-line" onClick={() => q.refetch()}>{t('retry')}</button></div> : q.isPending ? <Spinner /> : <>{children}</>
export const Btn = ({ busy, kind = 'main', small, className = '', children, ...p }: { busy?: boolean; kind?: 'main' | 'line' | 'bad' | 'wa'; small?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" {...p} disabled={p.disabled || busy} className={`btn btn-${kind} ${small ? 'btn-sm' : ''} ${className}`}>{busy && <LoaderCircle size={17} className="animate-spin" />}{children}</button>
export const IconBtn = ({ label, children, className = '', ...p }: { label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" {...p} aria-label={label} title={label} className={`icon-btn ${className}`}>{children}</button>
export const Badge = ({ tone = 'mute', children }: { tone?: 'mute' | 'good' | 'warn' | 'bad' | 'gold'; children: ReactNode }) => <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[13px] font-semibold ${{ mute: 'bg-sunk text-mute', good: 'bg-brand-soft text-brand-text', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', gold: 'bg-gold-soft text-gold' }[tone]}`}>{children}</span>
export const Tag = ({ no, to }: { no: string; to?: string }) => to ? <Link to={to} className="tag">{no}</Link> : <span className="tag">{no}</span>
export const StatusPill = ({ s, label }: { s?: Row; label: string }) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-sunk px-2 py-0.5 text-[13px] font-semibold"><i className="h-2.5 w-2.5 rounded-full" style={{ background: s?.color ?? '#64748b' }} />{label}</span>
export const Num = ({ children, className = '' }: { children: ReactNode; className?: string }) => <bdi className={`num ${className}`} dir="ltr">{children}</bdi>
export const KV = ({ k, children }: { k: string; children: ReactNode }) => <div className="flex justify-between gap-4 py-1.5"><dt className="text-mute">{k}</dt><dd className="text-end font-semibold">{children}</dd></div>

// ---------------------------------------------------------------- form
export const Field = ({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }) => <label className="block"><span className="mb-1 block text-sm font-semibold">{label}</span>{children}{error ? <span role="alert" className="mt-1 block text-sm text-bad">{error}</span> : hint && <span className="mt-1 block text-[13px] text-mute">{hint}</span>}</label>
/** Same look as Field for a group of buttons, which must not sit inside a label element. */
export const Group = ({ label, children }: { label: string; children: ReactNode }) => <div><span className="mb-1 block text-sm font-semibold" aria-hidden>{label}</span>{children}</div>
export const Text = ({ value, onChange, ...p }: { value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) => <input {...p} className={`field ${p.className ?? ''}`} value={value} onChange={e => onChange(e.target.value)} />
export const NumIn = (p: { value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) => <Text inputMode="decimal" dir="ltr" autoComplete="off" {...p} className={`text-start num ${p.className ?? ''}`} />
export const PhoneIn = (p: { value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) => <Text type="tel" dir="ltr" placeholder="0750 123 4567" autoComplete="off" {...p} aria-invalid={Boolean(p.value) && !phoneE164(p.value)} className="num" />
export const Area = ({ value, onChange, ...p }: { value: string; onChange: (v: string) => void } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'>) => <textarea rows={3} {...p} className="field" value={value} onChange={e => onChange(e.target.value)} />
export const Select = ({ value, onChange, options, ...p }: { value: string; onChange: (v: string) => void; options: [string, string][] } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'>) => <select {...p} className={`field ${p.className ?? ''}`} value={value} onChange={e => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
export const Chips = <T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, ReactNode][]; label: string }) => <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">{options.map(([v, l]) => <button type="button" key={v} className="chip" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>
export const Toggle = ({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) => <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center gap-3 py-2 text-start"><span className="flex-1"><span className="block font-semibold">{label}</span>{hint && <span className="block text-[13px] text-mute">{hint}</span>}</span><span className={`relative h-7 w-12 flex-none rounded-full transition-colors ${on ? 'bg-brand' : 'bg-line'}`}><i className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${on ? 'start-6' : 'start-1'}`} /></span></button>
export const SearchBox = ({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; autoFocus?: boolean }) => <div className="relative min-w-0 flex-1"><Search size={18} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-mute" /><input type="search" className="field !ps-10" value={value} autoFocus={autoFocus} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} /></div>
export const useDebounced = <T,>(v: T, ms = 250) => { const [d, set] = useState(v); useEffect(() => { const i = setTimeout(() => set(v), ms); return () => clearTimeout(i) }, [v, ms]); return d }
export const METHODS = ['cash', 'card', 'bank', 'other'] as const
export const MethodChips = ({ value, onChange, credit }: { value: string; onChange: (v: string) => void; credit?: boolean }) => <Chips label={t('method')} value={value} onChange={onChange} options={[...METHODS, ...(credit ? ['credit' as const] : [])].map(m => [m as string, t(m as Key)])} />

// ---------------------------------------------------------------- modal
export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), id = useId(), close = useRef(onClose); close.current = onClose
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus()
    const k = (e: KeyboardEvent) => {
      const all = document.querySelectorAll('[role=dialog]'); if (all[all.length - 1] !== ref.current) return
      if (e.key === 'Escape') close.current()
      if (e.key === 'Tab') { const f = [...ref.current!.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select,textarea')]; if (!f.length) return; const a = document.activeElement; if (e.shiftKey && (a === f[0] || a === ref.current)) { e.preventDefault(); f[f.length - 1].focus() } else if (!e.shiftKey && a === f[f.length - 1]) { e.preventDefault(); f[0].focus() } }
    }
    document.addEventListener('keydown', k); document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', k); if (document.querySelectorAll('[role=dialog]').length <= 1) document.body.style.overflow = ''; before?.focus?.() }
  }, [])
  return createPortal(<div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-6" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} className={`flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-surface outline-none sm:rounded-2xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}>
      <div className="flex items-center gap-2 border-b border-line py-2 pe-2 ps-4"><h2 id={id} className="me-auto text-lg font-bold">{title}</h2><IconBtn label={t('close')} onClick={onClose}><X size={20} /></IconBtn></div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      {footer && <div className="flex gap-2 border-t border-line p-3" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>{footer}</div>}
    </div></div>, document.body)
}
export const FormModal = ({ title, onClose, onSave, busy, children, saveLabel, disabled, bad, wide }: { title: ReactNode; onClose: () => void; onSave: () => void; busy?: boolean; children: ReactNode; saveLabel?: string; disabled?: boolean; bad?: boolean; wide?: boolean }) =>
  <Modal title={title} onClose={onClose} wide={wide} footer={<><Btn className="flex-1" kind={bad ? 'bad' : 'main'} busy={busy} disabled={disabled} onClick={onSave}>{saveLabel ?? t('save')}</Btn><Btn kind="line" onClick={onClose}>{t('cancel')}</Btn></>}>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (!disabled && !busy) onSave() }}>{children}<button type="submit" hidden /></form>
  </Modal>
/** Asks for a written reason before a reversal or another sensitive step. */
export function ReasonModal({ title, hint, onClose, onSave, busy, label }: { title: string; hint?: string; label?: string; onClose: () => void; onSave: (r: string) => void; busy?: boolean }) {
  const [r, set] = useState('')
  return <FormModal title={title} onClose={onClose} onSave={() => onSave(r.trim())} busy={busy} disabled={!r.trim()} bad saveLabel={label ?? t('confirm')}>{hint && <p className="text-mute">{hint}</p>}<Field label={t('reason')}><Text value={r} onChange={set} autoFocus /></Field></FormModal>
}
export const ConfirmModal = ({ title, text, onClose, onYes, busy, bad, yes }: { title: string; text?: string; onClose: () => void; onYes: () => void; busy?: boolean; bad?: boolean; yes?: string }) => <FormModal title={title} onClose={onClose} onSave={onYes} busy={busy} bad={bad} saveLabel={yes ?? t('confirm')}>{text && <p>{text}</p>}</FormModal>
