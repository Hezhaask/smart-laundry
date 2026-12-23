import QRCode from 'qrcode'
import { nj, tl, type Key, type Lang } from '../lib/i18n'
import { run, sb, type Row } from '../lib/db'
import { money, phoneShow, qtyf, stamp } from '../lib/format'
import { pdfFrom, printNode } from '../lib/output'

export const orderUrl = (o: Row) => `${location.origin}/o/${o.qr_token}`
const S = { row: { display: 'flex', justifyContent: 'space-between', gap: 10 }, mute: { color: '#444' } } as const

export function Receipt({ o, items, s, qr, paper, l }: { o: Row; items: Row[]; s: Row; qr: string; paper: '80mm' | 'A4'; l: Lang }) {
  const a4 = paper === 'A4', t = (k: Key) => tl(l, k), r = s.receipt ?? {}, line = `1px ${a4 ? 'solid #cfdad4' : 'dashed #000'}`
  const M = ({ k, v, big }: { k: Key; v: unknown; big?: boolean }) => <div style={{ ...S.row, fontWeight: big ? 700 : 400, fontSize: big ? '1.18em' : undefined, padding: '1.5px 0' }}><span>{t(k)}</span><span>{money(v, l)}</span></div>
  const totals = <div>
    <M k="subtotal" v={o.subtotal} />
    {+o.discount_amount > 0 && <M k="discount" v={-o.discount_amount} />}{+o.loyalty_discount > 0 && <M k="loyalty_disc" v={-o.loyalty_discount} />}
    {+o.express_fee > 0 && <M k="express_fee" v={o.express_fee} />}{+o.extra_charges > 0 && <M k="extra" v={o.extra_charges} />}{+o.delivery_fee > 0 && <M k="delivery_fee" v={o.delivery_fee} />}
    {+o.tax_amount > 0 && <div style={S.row}><span>{s.tax_name || t('tax')} {+o.tax_rate}%</span><span>{money(o.tax_amount, l)}</span></div>}{+o.adjustment > 0 && <M k="adjustment" v={-o.adjustment} />}
    <div style={{ borderTop: line, margin: '4px 0' }} /><M k="total" v={o.total} big /><M k="paid" v={o.paid} /><M k="balance" v={o.balance} big />
  </div>
  const code = r.show_qr !== false && qr && <div style={{ textAlign: 'center' }}><img src={qr} alt="" style={{ width: a4 ? 120 : 128, height: a4 ? 120 : 128, display: 'inline-block' }} /><div dir="ltr" style={{ fontWeight: 700 }}>{o.order_no}</div></div>
  return <div dir={l === 'en' ? 'ltr' : 'rtl'} style={{ fontFamily: "'Noto Sans Arabic Variable',sans-serif", color: '#000', background: '#fff', fontSize: a4 ? 13 : 12, lineHeight: 1.55 }}>
    <div style={a4 ? { ...S.row, alignItems: 'center', borderBottom: '3px solid #0b5d45', paddingBottom: 12, marginBottom: 14 } : { textAlign: 'center', marginBottom: 6 }}>
      {r.show_logo !== false && s.logo && <img src={s.logo} alt="" style={{ maxHeight: a4 ? 70 : 56, maxWidth: a4 ? 170 : 150, display: a4 ? 'block' : 'inline-block' }} />}
      <div style={{ flex: 1, textAlign: a4 ? 'start' : 'center' }}><div style={{ fontWeight: 800, fontSize: a4 ? 22 : 17 }}>{s.business_name || tl(l, 'app')}</div><div style={S.mute}>{s.address}</div><div style={S.mute}>{(s.phones ?? []).map((p: string) => <bdi key={p} dir="ltr" style={{ marginInlineEnd: 10 }}>{p}</bdi>)}</div></div>
      {a4 && <div style={{ textAlign: 'end' }}><div style={{ fontSize: 17, fontWeight: 700 }}>{t('receipt')}</div><bdi dir="ltr" style={{ fontWeight: 700 }}>{o.order_no}</bdi></div>}
    </div>
    <div style={a4 ? { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 28px', marginBottom: 12 } : { borderTop: line, borderBottom: line, padding: '5px 0', marginBottom: 5 }}>
      {!a4 && <div style={S.row}><span>{t('order_no')}</span><b dir="ltr">{o.order_no}</b></div>}
      <div style={S.row}><span>{t('customer')}</span><b>{o.customer_name}</b></div><div style={S.row}><span>{t('phone')}</span><bdi dir="ltr">{phoneShow(o.customer_phone)}</bdi></div>
      <div style={S.row}><span>{t('received_at')}</span><bdi dir="ltr">{stamp(o.received_at)}</bdi></div><div style={S.row}><span>{t('due_at')}</span><b dir="ltr">{stamp(o.due_at)}</b></div>
    </div>
    <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 6 }}><thead><tr style={{ borderBottom: line, background: a4 ? '#eaf1ed' : undefined }}>{(['items', 'qty', 'unit_price', 'total'] as Key[]).map((k, i) => <th key={k} style={{ textAlign: i ? 'end' : 'start', padding: a4 ? '7px 8px' : '3px 0 3px 3px', fontWeight: 700, whiteSpace: 'nowrap' }}>{t(k)}</th>)}</tr></thead>
      <tbody>{items.map(i => <tr key={i.id} style={{ borderBottom: a4 ? line : undefined, verticalAlign: 'top' }}><td style={{ padding: a4 ? '7px 8px' : '3px 0' }}><b>{nj(i.garment_name, l) || nj(i.service_name, l)}</b>{i.garment_name && <span style={S.mute}> {nj(i.service_name, l)}</span>}{i.note && <div style={{ ...S.mute, fontSize: '.92em' }}>{i.note}</div>}</td>
        {[qtyf(i.qty), Number(i.unit_price).toLocaleString('en-US'), Number(i.line_total).toLocaleString('en-US')].map((v, k) => <td key={k} dir="ltr" style={{ textAlign: l === 'en' ? 'right' : 'left', padding: a4 ? '7px 8px' : '3px 0 3px 3px', whiteSpace: 'nowrap' }}>{v}</td>)}</tr>)}</tbody></table>
    {a4 ? <div style={{ display: 'flex', gap: 40, alignItems: 'flex-start', marginTop: 14 }}><div style={{ flex: 1 }}>{code}</div><div style={{ flex: 1.3 }}>{totals}</div></div> : <div style={{ borderTop: line, paddingTop: 5 }}>{totals}<div style={{ height: 8 }} />{code}</div>}
    {o.instructions && <div style={{ marginTop: 8 }}><b>{t('instructions')}: </b>{o.instructions}</div>}
    {r.terms && <div style={{ marginTop: 10, borderTop: line, paddingTop: 6, whiteSpace: 'pre-wrap', fontSize: '.9em' }}><b>{t('terms')}</b><div>{r.terms}</div></div>}
    {r.footer && <div style={{ textAlign: 'center', marginTop: 8, fontWeight: 600 }}>{r.footer}</div>}
  </div>
}

export const loadReceipt = async (id: string) => {
  const [o, items, s] = await Promise.all([run<Row>(sb.from('order_list').select('*').eq('id', id).single()), run(sb.from('order_items').select('*').eq('order_id', id).order('sort')), run<Row>(sb.from('settings').select('*').eq('id', 1).single())])
  return { o, items, s, qr: await QRCode.toDataURL(orderUrl(o), { margin: 1, width: 360, errorCorrectionLevel: 'M' }) }
}
export const printReceipt = async (id: string, paper: '80mm' | 'A4', l: Lang) => printNode(<Receipt {...await loadReceipt(id)} paper={paper} l={l} />, paper)
export const receiptPdf = async (id: string, paper: '80mm' | 'A4', l: Lang) => { const d = await loadReceipt(id); return { blob: await pdfFrom([<Receipt {...d} paper={paper} l={l} />], paper), name: `${d.o.order_no}.pdf` } }
