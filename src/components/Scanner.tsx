import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { t } from '../lib/i18n'
import { Modal, Text, Btn } from './ui'
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
export function Scanner({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), nav = useNavigate(), [err, setErr] = useState(false), [no, setNo] = useState('')
  useEffect(() => {
    let stream: MediaStream | undefined, stop = false, raf = 0
    ;(async () => {
      try {
        const { default: jsQR } = await import('jsqr')
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); if (stop) { stream.getTracks().forEach(x => x.stop()); return }
        const v = video.current!, c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true })!; v.srcObject = stream; await v.play(); let last = 0
        const tick = (ts: number) => {
          if (stop) return
          if (ts - last > 140 && v.videoWidth) { last = ts; const k = Math.min(1, 640 / v.videoWidth); c.width = v.videoWidth * k; c.height = v.videoHeight * k; x.drawImage(v, 0, 0, c.width, c.height); const m = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data.match(UUID); if (m) { navigator.vibrate?.(60); onClose(); nav('/o/' + m[0]); return } }
          raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      } catch { if (!stop) setErr(true) }
    })()
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(x => x.stop()) }
  }, [])
  return <Modal title={t('find_order')} onClose={onClose}><div className="space-y-3">
    {err ? <p role="alert" className="rounded-lg bg-warn-soft p-4 text-warn">{t('camera_denied')}</p> : <><video ref={video} playsInline muted className="aspect-square w-full rounded-xl bg-black object-cover" /><p className="text-center text-mute">{t('scan_hint')}</p></>}
    <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (no.trim()) { onClose(); nav('/orders?q=' + encodeURIComponent(no.trim())) } }}><Text value={no} onChange={setNo} placeholder={t('order_no')} aria-label={t('order_no')} dir="ltr" /><Btn kind="line" type="submit">{t('search')}</Btn></form>
  </div></Modal>
}
