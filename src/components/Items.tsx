import { useState } from 'react'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useCatalogue, useSettings, type Row } from '../lib/db'
import { money, parseNum, qtyf } from '../lib/format'
import { nj, nm, t } from '../lib/i18n'
import { Badge, Chips, IconBtn, NumIn, Text } from './ui'

export type Item = { key: string; id?: string; service_id: string; garment_id: string | null; qty: number; note: string; price: number; quoted?: boolean; override?: string; svc?: Row; gar?: Row | null }
export const priceOf = (cat: { services: Row[]; prices: Row[] }, s: string, g: string | null) => Number(cat.prices.find(p => p.service_id === s && p.garment_id === g)?.price ?? cat.services.find(x => x.id === s)?.price ?? 0)
export const unit = (i: Item) => { const o = i.override === undefined ? NaN : parseNum(i.override); return Number.isNaN(o) ? i.price : o }
export const subtotal = (l: Item[]) => l.reduce((a, i) => a + unit(i) * i.qty, 0)
export const payload = (l: Item[]) => l.map(i => ({ ...(i.id ? { id: i.id } : {}), service_id: i.service_id, garment_id: i.garment_id, qty: i.qty, note: i.note, ...(unit(i) !== i.price ? { unit_price: unit(i) } : {}) }))

export function ItemsEditor({ list, set }: { list: Item[]; set: (l: Item[]) => void }) {
  const cat = useCatalogue().data, s = useSettings(), { role } = useAuth(), may = role !== 'receptionist' || s?.allow_price_override
  const services = cat?.services.filter(x => x.active) ?? [], [sid, setSid] = useState('')
  const cur = services.find(x => x.id === sid) ?? services[0]
  if (!cat || !cur) return null
  const add = (g: Row | null) => {
    const same = list.find(i => i.service_id === cur.id && i.garment_id === (g?.id ?? null) && !i.note && i.override === undefined)
    set(same ? list.map(i => i === same ? { ...i, qty: i.qty + 1 } : i) : [...list, { key: crypto.randomUUID(), service_id: cur.id, garment_id: g?.id ?? null, qty: 1, note: '', price: priceOf(cat, cur.id, g?.id ?? null) }])
  }
  const up = (k: string, p: Partial<Item>) => set(list.map(i => i.key === k ? { ...i, ...p } : i))
  const count = (g: string | null) => list.filter(i => i.service_id === cur.id && i.garment_id === g).reduce((a, i) => a + i.qty, 0)
  return <div className="space-y-3">
    <p className="text-sm text-mute">{t('choose_service')}</p>
    <Chips label={t('service')} value={cur.id} onChange={setSid} options={services.map(x => [x.id, nm(x)])} />
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
      {[null, ...cat.garments.filter(g => g.active)].map(g => { const n = count(g?.id ?? null), p = priceOf(cat, cur.id, g?.id ?? null); return <button type="button" key={g?.id ?? 'x'} onClick={() => add(g)} className={`relative min-h-[62px] rounded-lg border px-2 py-2 text-center leading-snug ${n ? 'border-brand bg-brand-soft' : 'border-line bg-surface'}`}>
        <span className="block text-[14px] font-semibold">{g ? nm(g) : t('general_item')}</span><span className={`text-[12.5px] ${p ? 'text-mute' : 'text-warn'}`}>{p ? money(p) : t('not_priced')}</span>
        {n > 0 && <b className="num absolute -top-2 end-1 grid h-6 min-w-6 place-items-center rounded-full bg-brand px-1.5 text-[13px] text-brand-ink">{qtyf(n)}</b>}</button> })}
    </div>
    {!list.length ? <p className="rounded-lg bg-sunk px-4 py-5 text-center text-mute">{t('cart_empty')}</p> : <ul className="divide-y divide-line rounded-xl border border-line">
      {list.map(i => { const sv = cat.services.find(x => x.id === i.service_id) ?? i.svc, g = cat.garments.find(x => x.id === i.garment_id) ?? i.gar; return <li key={i.key} className="p-3">
        <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><b>{g ? (g.name_ku ? nm(g) : nj(g as never)) : t('general_item')}</b> <span className="text-mute">{sv?.name_ku ? nm(sv) : nj(sv as never)}</span>{!unit(i) && <> <Badge tone="warn">{t('not_priced')}</Badge></>}</div><b className="whitespace-nowrap">{money(unit(i) * i.qty)}</b><IconBtn label={t('delete')} className="-my-2 text-bad" onClick={() => set(list.filter(x => x.key !== i.key))}><Trash2 size={18} /></IconBtn></div>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <div className="flex flex-none items-center rounded-lg border border-line" dir="ltr"><IconBtn label="-" onClick={() => i.qty > 1 && up(i.key, { qty: i.qty - 1 })}><Minus size={17} /></IconBtn><input className="num w-11 bg-transparent text-center font-bold" inputMode="decimal" aria-label={t('qty')} defaultValue={qtyf(i.qty)} key={i.qty} onBlur={e => { const q = parseNum(e.target.value); if (q > 0 && q <= 10000) up(i.key, { qty: q }); else e.target.value = qtyf(i.qty) }} /><IconBtn label="+" onClick={() => up(i.key, { qty: i.qty + 1 })}><Plus size={17} /></IconBtn></div>
          <Text value={i.note} onChange={v => up(i.key, { note: v })} placeholder={t('item_note')} aria-label={t('note')} maxLength={500} className="max-sm:order-last max-sm:basis-full sm:flex-1" />
          {may && <NumIn className="!w-28 flex-none max-sm:ms-auto" value={i.override ?? String(i.price)} onChange={v => up(i.key, { override: v })} aria-label={t('unit_price')} />}
        </div></li> })}
    </ul>}
  </div>
}
