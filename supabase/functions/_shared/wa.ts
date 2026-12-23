import { env } from './base.ts'
const base = () => `${env('WHATSAPP_API_URL') || 'https://graph.facebook.com'}/${env('WHATSAPP_API_VERSION') || 'v24.0'}/${env('WHATSAPP_PHONE_NUMBER_ID')}`
export const waConfigured = () => Boolean(env('WHATSAPP_TOKEN') && env('WHATSAPP_PHONE_NUMBER_ID'))
const auth = () => ({ Authorization: `Bearer ${env('WHATSAPP_TOKEN')}` })
export type WaResult = { id?: string; error?: string }

async function call(path: string, init: RequestInit): Promise<{ data?: any; error?: string }> {
  try {
    const r = await fetch(base() + path, { ...init, signal: AbortSignal.timeout(20000) })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) return { error: `${data?.error?.code ?? r.status}: ${data?.error?.error_data?.details ?? data?.error?.message ?? 'WhatsApp API error'}`.slice(0, 500) }
    return { data }
  } catch (e) { return { error: `network: ${(e as Error).message}`.slice(0, 300) } }
}
async function send(to: string, body: Record<string, unknown>): Promise<WaResult> {
  const r = await call('/messages', { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: to.replace(/^\+/, ''), ...body }) })
  if (r.error) return { error: r.error }
  const id = r.data?.messages?.[0]?.id
  return id ? { id } : { error: 'no message id returned' }
}
export const sendText = (to: string, text: string) => send(to, { type: 'text', text: { body: text, preview_url: false } })
/** Meta delivers messages outside the 24-hour customer window only when they use an approved template. */
export const sendTemplate = (to: string, name: string, lang: string, params: string[]) =>
  send(to, { type: 'template', template: { name, language: { code: lang }, components: params.length ? [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: text || '-' })) }] : [] } })
export async function sendPdf(to: string, pdf: Uint8Array, filename: string, caption: string): Promise<WaResult> {
  const f = new FormData()
  f.append('messaging_product', 'whatsapp'); f.append('type', 'application/pdf')
  f.append('file', new Blob([pdf as BlobPart], { type: 'application/pdf' }), filename)
  const up = await call('/media', { method: 'POST', headers: auth(), body: f })
  if (up.error || !up.data?.id) return { error: up.error ?? 'upload failed' }
  return send(to, { type: 'document', document: { id: up.data.id, filename, caption } })
}
export const resultRow = (r: WaResult) => r.id
  ? { status: 'accepted', provider_message_id: r.id, error: null }   // accepted by Meta, not yet sent or delivered
  : { status: 'failed', error: r.error ?? 'unknown' }
