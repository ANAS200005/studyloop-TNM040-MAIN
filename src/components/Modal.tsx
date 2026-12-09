import { useEffect, useRef, type ReactNode } from 'react' // Gemensamt dialogfönster

export function Modal({ title, subtitle, onClose, children, className }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; className?: string }) { // Visar dialog med tangentbordsstöd
  const dialogRef = useRef<HTMLDivElement>(null)

  // Escape stänger dialogen. Tab och Shift+Tab håller fokus inne i dialogen.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { onClose(); return }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
      ).filter((el) => el.offsetParent !== null)
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      const outsideDialog = !active || !dialogRef.current.contains(active)
      if (event.shiftKey) {
        if (outsideDialog || active === first) { event.preventDefault(); last.focus() }
      } else {
        if (outsideDialog || active === last) { event.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  // Flyttar fokus till dialogen och återställer det när dialogen stängs.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    // Prioriterar formulärfält framför stängningsknappen.
    const firstField = dialogRef.current?.querySelector<HTMLElement>('input, select, textarea') ?? dialogRef.current?.querySelector<HTMLElement>('button')
    firstField?.focus()
    return () => previouslyFocused?.focus()
  }, [])

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={className ? `modal ${className}` : 'modal'} role="dialog" aria-modal="true" aria-label={title} ref={dialogRef}>
        <div className="modal-head">
          <div>
            <div className="modal-title">{title}</div>
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Stäng">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}
