import { t } from '../i18n.ts'

/** The line between the two halves. It can be moved with the mouse and the arrow keys. */
export function Divider({ share, onShare }: { share: number; onShare: (share: number) => void }) {
  const set = (n: number) => onShare(Math.round(Math.max(20, Math.min(80, n))))
  return (
    <div className="divider" role="separator" aria-orientation="vertical" aria-label={t`Width of the halves`} aria-valuenow={share} aria-valuemin={20} aria-valuemax={80} tabIndex={0}
      onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); set(share + (e.key === 'ArrowLeft' ? -5 : 5)) } }}
      onDoubleClick={() => set(50)}
      onPointerDown={e => {
        const el = e.currentTarget
        el.setPointerCapture(e.pointerId)
        const box = el.parentElement!.getBoundingClientRect()
        const move = (m: PointerEvent) => set(((m.clientX - box.left) / box.width) * 100)
        el.addEventListener('pointermove', move)
        el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), { once: true })
      }} />
  )
}
