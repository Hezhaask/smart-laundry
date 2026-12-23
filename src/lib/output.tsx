import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { ReactNode } from 'react'

export const saveBlob = (b: Blob, name: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30_000) }
const settle = async (el: HTMLElement) => { await document.fonts.ready; await Promise.all([...el.querySelectorAll('img')].map(i => i.decode().catch(() => {}))); await new Promise(r => setTimeout(r, 60)) }

/** Prints through the browser dialog. Thermal paper gets a page exactly as long as the receipt. */
export async function printNode(node: ReactNode, paper: '80mm' | 'A4') {
  const host = document.getElementById('print-root')!, root = createRoot(host), st = document.createElement('style')
  host.style.cssText = `display:block;position:absolute;left:-9999px;top:0;width:${paper === 'A4' ? '190mm' : '72mm'}`
  flushSync(() => root.render(node)); await settle(host)
  const h = Math.ceil(host.offsetHeight / 96 * 25.4) + 8
  st.textContent = paper === 'A4' ? '@page{size:A4;margin:10mm}' : `@page{size:80mm ${Math.max(h, 80)}mm;margin:3mm 4mm}`
  document.head.append(st); host.style.cssText = ''
  const clean = () => { window.removeEventListener('afterprint', clean); setTimeout(() => { root.unmount(); st.remove() }, 500) }
  window.addEventListener('afterprint', clean); window.print()
}

/**
 * PDF from real page layout. Arabic script needs shaping and right-to-left ordering that PDF text libraries get wrong,
 * so pages are drawn by the browser and embedded as sharp images.
 */
export async function pdfFrom(pages: ReactNode[], paper: '80mm' | 'A4', landscape = false): Promise<Blob> {
  const [{ jsPDF }, { default: h2c }] = await Promise.all([import('jspdf'), import('html2canvas-pro')])
  const mm = paper === '80mm' ? 72 : landscape ? 277 : 190
  let doc: InstanceType<typeof jsPDF> | null = null
  for (const node of pages) {
    const host = document.createElement('div'); host.style.cssText = `position:absolute;left:-9999px;top:0;width:${mm}mm;background:#fff`; document.body.append(host)
    const root = createRoot(host); flushSync(() => root.render(node)); await settle(host)
    const c = await h2c(host, { scale: paper === '80mm' ? 3 : 2, backgroundColor: '#ffffff', logging: false, onclone: d => d.documentElement.classList.remove('dark') })
    root.unmount(); host.remove()
    const img = c.toDataURL('image/jpeg', 0.92), hmm = c.height / c.width * mm
    if (paper === '80mm') { const size: [number, number] = [80, hmm + 8]; if (!doc) doc = new jsPDF({ unit: 'mm', format: size, orientation: size[1] >= size[0] ? 'p' : 'l' }); else doc.addPage(size); doc.addImage(img, 'JPEG', 4, 4, mm, hmm) }
    else {
      const pageH = landscape ? 190 : 277
      if (!doc) doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: landscape ? 'l' : 'p' }); else doc.addPage('a4', landscape ? 'l' : 'p')
      const k = Math.min(1, pageH / hmm); doc.addImage(img, 'JPEG', 10 + mm * (1 - k) / 2, 10, mm * k, hmm * k)
    }
  }
  return doc!.output('blob')
}
export const blobB64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(b) })

export type Table = { title: string; sub?: string; cols: string[]; rows: (string | number | null)[][] }
const PER_PAGE = 24
export const tablePages = (x: Table, business: string, rtl: boolean): ReactNode[] => {
  const n = Math.max(1, Math.ceil(x.rows.length / PER_PAGE))
  return Array.from({ length: n }, (_, i) => <div key={i} dir={rtl ? 'rtl' : 'ltr'} style={{ color: '#12241d', fontFamily: "'Noto Sans Arabic Variable',sans-serif", fontSize: 11.5, lineHeight: 1.5 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderBottom: '2px solid #0b5d45', paddingBottom: 6, marginBottom: 8 }}><div><b style={{ fontSize: 17 }}>{x.title}</b><div style={{ color: '#56695f' }}>{x.sub}</div></div><div style={{ textAlign: 'end' }}><b>{business}</b><div style={{ color: '#56695f' }} dir="ltr">{i + 1} / {n}</div></div></div>
    <table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr>{x.cols.map(c => <th key={c} style={{ textAlign: 'start', padding: '5px 6px', background: '#eaf1ed' }}>{c}</th>)}</tr></thead>
      <tbody>{x.rows.slice(i * PER_PAGE, (i + 1) * PER_PAGE).map((r, j) => <tr key={j}>{r.map((v, k) => <td key={k} style={{ padding: '4px 6px', borderBottom: '1px solid #d8e3dd' }}><bdi>{typeof v === 'number' ? v.toLocaleString('en-US') : v}</bdi></td>)}</tr>)}</tbody></table></div>)
}
export const toCsv = (x: Table) => {
  // A leading = + - @ would run as a formula when the file is opened in Excel.
  const c = (v: string | number | null) => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s }
  return new Blob(['\ufeff' + [x.cols, ...x.rows].map(r => r.map(c).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
}
export async function toXlsx(x: Table, rtl: boolean): Promise<Blob> {
  const { default: write } = await import('write-excel-file/browser')
  const data = [x.cols.map(v => ({ value: v, fontWeight: 'bold' as const, backgroundColor: '#dff0e8' })), ...x.rows.map(r => r.map(v => typeof v === 'number' ? { value: v, type: Number, format: '#,##0.##' } : { value: v ?? '', type: String }))]
  const columns = x.cols.map((c, i) => ({ width: Math.min(40, Math.max(12, c.length + 4, ...x.rows.slice(0, 200).map(r => String(r[i] ?? '').length + 3))) }))
  return write(data as never, { columns, sheet: x.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), rightToLeft: rtl } as never).toBlob()
}
