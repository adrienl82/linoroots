import { useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

/**
 * Liste déroulante affichée au-dessus de tout (portail), alignée sous son champ :
 * elle n'est pas coupée par une fenêtre modale ou une zone qui défile.
 */
export function FloatingList({ anchor, open, children, id, role }: {
  anchor: RefObject<HTMLElement | null>
  open: boolean
  children: ReactNode
  id?: string
  role?: string
}) {
  const [rect, setRect] = useState<DOMRect>()
  useLayoutEffect(() => {
    if (!open) return
    const update = () => setRect(anchor.current?.getBoundingClientRect())
    update()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [open, anchor])
  if (!open || !rect) return null
  // au-dessus du champ s'il n'y a pas la place en dessous
  const below = window.innerHeight - rect.bottom
  const up = below < 220 && rect.top > below
  const maxHeight = Math.min(320, (up ? rect.top : below) - 12)
  return createPortal(
    <div
      id={id}
      role={role}
      className="fixed z-[60] overflow-y-auto rounded-lg border border-stone-200 bg-surface py-1 shadow-lg"
      style={{ left: rect.left, width: rect.width, maxHeight, ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }) }}
    >
      {children}
    </div>,
    document.body,
  )
}
