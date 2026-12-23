import { useEffect, useState } from 'react'
import { FileText, MessageCircle, MessageSquare, Phone, Send } from 'lucide-react'
import { invoke, qc, rpc, run, sb, useAct, useQ, useSettings, type Row } from '../lib/db'
import { phoneShow, smsLink, waLink } from '../lib/format'
import { t, tk, type Lang } from '../lib/i18n'
import { blobB64, saveBlob } from '../lib/output'
import { receiptPdf } from './Receipt'
import { Area, Badge, Btn, Chips, Field, Modal, Select, toast } from './ui'

export const ORDER_KEYS = ['order_received', 'order_ready', 'pickup_reminder', 'out_for_delivery', 'delivered', 'payment_received', 'receipt', 'balance_reminder']
const log = (a: Row) => rpc('log_chat_opened', { p_customer: a.customer, p_order: a.order ?? null, p_key: a.key || null, p_lang: a.lang ?? null, p_body: a.body ?? '', p_phone: a.phone, p_channel: a.channel ?? 'whatsapp' }).then(() => qc.invalidateQueries()).catch(() => {})

/** Number + call + one-tap WhatsApp chat. `customer` is needed to write the communication history. */
export const PhoneLine = ({ phone, customer, bare }: { phone?: string | null; customer?: string; bare?: boolean }) => !phone ? null : <span className="inline-flex items-center gap-1">
  {!bare && <bdi dir="ltr" className="num me-1">{phoneShow(phone)}</bdi>}
  <a className="icon-btn text-brand-text" href={`tel:${phone}`} aria-label={`${t('call')} ${phoneShow(phone)}`} title={t('call')} onClick={e => e.stopPropagation()}><Phone size={18} /></a>
  <a className="icon-btn text-brand-text" href={waLink(phone)} target="_blank" rel="noopener" aria-label={`${t('whatsapp')} ${phoneShow(phone)}`} title={t('whatsapp')} onClick={e => { e.stopPropagation(); if (customer) log({ customer, phone }) }}><MessageCircle size={19} /></a>
</span>

export const useWaApi = () => { const on = Boolean(useSettings()?.wa_api_enabled); return useQ(['wa-status'], () => invoke<{ configured: boolean }>('whatsapp-send', { action: 'status' }).catch(() => ({ configured: false })), { enabled: on, stale: 300_000 }).data?.configured && on }

export function MessageModal({ customer, order, initial, onClose }: { customer: string; order?: string; initial?: string; onClose: () => void }) {
  const c = useQ<Row>(['customer-contact', customer], () => run<Row>(sb.from('customers').select('id,name,phone,phone2,whatsapp,lang').eq('id', customer).single())).data
  const s = useSettings(), api = useWaApi()
  const [key, setKey] = useState(initial ?? (order ? 'order_ready' : '')), [lang, setLang] = useState<Lang | ''>(''), [phone, setPhone] = useState(''), [body, setBody] = useState(''), [pdf, setPdf] = useState<{ blob: Blob; name: string } | null>(null), [pdfBusy, setPdfBusy] = useState(false)
  const l = (lang || c?.lang || s?.default_lang || 'ku') as Lang, to = phone || c?.whatsapp || c?.phone || ''
  const msg = useQ<Row>(['render', customer, order, key, l], () => rpc('render_message', { p_key: key, p_customer: customer, p_order: order ?? null, p_lang: l }), { enabled: Boolean(key && c), stale: 0 })
  useEffect(() => { if (msg.data) setBody(msg.data.body) }, [msg.data])
  // Prepared ahead of the tap: iOS only opens the share sheet directly inside a tap.
  useEffect(() => { if (!order || !s) return; let on = true; setPdfBusy(true); receiptPdf(order, s.receipt?.paper === 'A4' ? 'A4' : '80mm', l).then(p => on && setPdf(p)).catch(() => {}).finally(() => on && setPdfBusy(false)); return () => { on = false } }, [order, l, Boolean(s)])
  const direct = useAct(async (withPdf: boolean) => invoke<Row>('whatsapp-send', { customer_id: customer, order_id: order ?? null, key: key || null, lang: l, phone: to, body, ...(withPdf && pdf ? { pdf: await blobB64(pdf.blob), filename: pdf.name } : {}) }), { ok: null, onOk: r => { r.status === 'accepted' ? toast(t('m_accepted')) : toast(`${t('m_failed')}: ${r.error}`, true); if (r.status === 'accepted') onClose() } })
  const sharePdf = async () => {
    if (!pdf) return
    const file = new File([pdf.blob], pdf.name, { type: 'application/pdf' })
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }) } catch (e) { if ((e as Error).name !== 'AbortError') saveBlob(pdf.blob, pdf.name) } } else saveBlob(pdf.blob, pdf.name)
  }
  const keys = order ? ORDER_KEYS : ['balance_reminder'], note = (channel: string) => log({ customer, order, key, lang: l, body, phone: to, channel })
  return <Modal title={<>{t('send_message')} {c && <span className="font-normal text-mute">{c.name}</span>}</>} onClose={onClose}>
    <div className="space-y-4">
      <Chips label={t('template')} value={key} onChange={k => { setKey(k); if (!k) setBody('') }} options={[...keys.map(k => [k, tk('t_', k)] as [string, string]), ['', t('free_text')]]} />
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('phone')}><Select dir="ltr" value={to} onChange={setPhone} options={[...new Set([c?.whatsapp, c?.phone, c?.phone2].filter(Boolean))].map(p => [p as string, phoneShow(p as string)])} /></Field>
        <Field label={t('language')}><Select value={l} onChange={v => setLang(v as Lang)} options={[['ku', 'کوردی'], ['ar', 'العربية'], ['en', 'English']]} /></Field>
      </div>
      <Area rows={6} value={body} onChange={setBody} dir="auto" aria-label={t('messages')} maxLength={1000} />
      {api && <><Btn className="w-full" busy={direct.isPending} disabled={!body.trim()} onClick={() => direct.mutate(false)}><Send size={18} />{t('send_api')}</Btn>{order && <Btn kind="line" className="w-full" busy={direct.isPending || pdfBusy} disabled={!pdf || !body.trim()} onClick={() => direct.mutate(true)}><FileText size={18} />{t('send_pdf_api')}</Btn>}<p className="text-[13px] text-mute">{t('wa_window')}</p></>}
      <a className={`btn btn-wa w-full ${!to || !body.trim() ? 'pointer-events-none opacity-50' : ''}`} href={to ? waLink(to, body) : undefined} target="_blank" rel="noopener" onClick={() => note('whatsapp')}><MessageCircle size={19} />{t('open_whatsapp')}</a>
      <p className="text-[13px] text-mute">{t('click_note')}</p>
      <div className="flex gap-2">{order && <Btn kind="line" className="flex-1" busy={pdfBusy} disabled={!pdf} onClick={sharePdf}><FileText size={18} />{t('share_pdf')}</Btn>}<a className="btn btn-line" href={to ? smsLink(to, body) : undefined} onClick={() => note('sms')}><MessageSquare size={18} />{t('sms')}</a></div>
      {order && <p className="text-[13px] text-mute">{t('pdf_note')}</p>}
    </div>
  </Modal>
}
export const MsgStatus = ({ m }: { m: Row }) => <Badge tone={m.status === 'failed' ? 'bad' : ['delivered', 'read'].includes(m.status) ? 'good' : m.status === 'received' ? 'gold' : 'mute'}>{tk('m_', m.status)}</Badge>
