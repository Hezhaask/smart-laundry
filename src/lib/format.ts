import { digits, qc, type Row } from './db'
import { getLang } from './i18n'
const S = () => qc.getQueryData<Row>(['settings'])
export const numf = (v: unknown, d = 0) => Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
/** Amount with the configured currency. LTR marks keep "25,000 د.ع" stable inside RTL text. */
export const money = (v: unknown, l = getLang()) => { const s = S(); return `\u2066${numf(v, s?.currency_decimals ?? 0)}\u2069 ${l === 'en' ? s?.currency_code ?? 'IQD' : s?.currency_symbol ?? 'د.ع'}` }
export const compact = (v: number) => Math.abs(v) >= 1e6 ? +(v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e4 ? +(v / 1e3).toFixed(1) + 'K' : numf(v)
export const qtyf = (v: unknown) => String(+Number(v ?? 0).toFixed(3))
const p2 = (n: number) => String(n).padStart(2, '0')
export const day = (v?: string | null) => { if (!v) return ''; const d = v.length === 10 ? new Date(v + 'T12:00') : new Date(v); return `${d.getFullYear()}/${p2(d.getMonth() + 1)}/${p2(d.getDate())}` }
export const stamp = (v?: string | null) => { if (!v) return ''; const d = new Date(v); return `${day(v)} ${p2(d.getHours())}:${p2(d.getMinutes())}` }
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
export const toInput = (v: string | Date) => { const d = new Date(v); return `${isoDay(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}` }
export const fromInput = (v: string) => v ? new Date(v).toISOString() : ''
export const parseNum = (v: string) => { const n = Number(digits(v).replace(/[,٬\s]/g, '').replace('٫', '.')); return v.trim() === '' || Number.isNaN(n) ? NaN : n }

/** Same rules as normalize_phone() in the database, so mistakes show while typing. */
export const phoneE164 = (raw: string): string | null => {
  let d = digits(raw).replace(/[^\d+]/g, ''); if (!d) return null
  if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '964' + d.slice(1); else if (/^7\d{9}$/.test(d)) d = '964' + d
  if (d.startsWith('9640')) d = '964' + d.slice(4)
  if (d.startsWith('9647')) return /^9647[3-9]\d{8}$/.test(d) ? '+' + d : null
  if (d.startsWith('964')) return /^964[1-9]\d{7,9}$/.test(d) ? '+' + d : null
  return /^[1-9]\d{7,14}$/.test(d) ? '+' + d : null
}
/** +9647501234567 -> 0750 123 4567 */
export const phoneShow = (p?: string | null) => { if (!p) return ''; const m = /^\+964(7\d{2})(\d{3})(\d{4})$/.exec(p); return m ? `0${m[1]} ${m[2]} ${m[3]}` : p }
export const waLink = (p: string, text = '') => `https://wa.me/${p.replace(/\D/g, '')}${text ? '?text=' + encodeURIComponent(text) : ''}`
export const smsLink = (p: string, text = '') => `sms:${p}${text ? (/iPhone|iPad|Mac/.test(navigator.userAgent) ? '&' : '?') + 'body=' + encodeURIComponent(text) : ''}`
