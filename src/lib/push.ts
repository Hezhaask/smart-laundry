import { run, sb, VAPID } from './db'
import { getLang } from './i18n'
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const reg = () => navigator.serviceWorker.getRegistration()
export const pushState = async () => { if (!pushSupported()) return false; const s = await (await reg())?.pushManager.getSubscription(); return Boolean(s) && Notification.permission === 'granted' }
export async function pushOn(user: string) {
  if (await Notification.requestPermission() !== 'granted') return false
  const r = await navigator.serviceWorker.ready, b = atob(VAPID!.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(VAPID!.length / 4) * 4, '='))
  const s = (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(b, c => c.charCodeAt(0)) })).toJSON()
  await run(sb.from('push_subscriptions').upsert({ endpoint: s.endpoint, user_id: user, p256dh: s.keys!.p256dh, auth: s.keys!.auth, lang: getLang() })); return true
}
export async function pushOff() { const s = await (await reg())?.pushManager.getSubscription(); if (s) { await run(sb.from('push_subscriptions').delete().eq('endpoint', s.endpoint)); await s.unsubscribe() } }
