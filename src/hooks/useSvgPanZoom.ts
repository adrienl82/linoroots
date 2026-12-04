import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

interface View { x: number; y: number; k: number }
const IDENTITY: View = { x: 0, y: 0, k: 1 }
const MIN_K = 0.3, MAX_K = 8

/**
 * Déplacement (glisser), zoom (molette, pincement) d'un dessin SVG, exprimés dans les unités
 * du viewBox. `transform` s'applique à un <g> enfant du <svg>. `resetKey` recentre la vue.
 */
export function useSvgPanZoom(svgRef: RefObject<SVGSVGElement | null>, resetKey: unknown, enabled = true) {
  const [view, setView] = useState<View>(IDENTITY)
  const viewRef = useRef(view)
  viewRef.current = view
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const moved = useRef(false)
  const pinch = useRef<number | undefined>(undefined)

  useEffect(() => setView(IDENTITY), [resetKey])

  /** point écran → coordonnées du viewBox (hors transformation du <g>) */
  const toSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current
    const m = svg?.getScreenCTM()
    if (!svg || !m) return { x: 0, y: 0 }
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }

  const zoomAt = (p: { x: number; y: number }, factor: number) => {
    setView((v) => {
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor))
      const f = k / v.k
      return { k, x: p.x - (p.x - v.x) * f, y: p.y - (p.y - v.y) * f }
    })
  }

  // molette : écouteur non passif pour empêcher le défilement de la page
  useEffect(() => {
    const svg = svgRef.current
    if (!svg || !enabled) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      zoomAt(toSvg(e.clientX, e.clientY), Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  })

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) moved.current = false
  }
  const onPointerMove = (e: ReactPointerEvent) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    const cur = { x: e.clientX, y: e.clientY }
    if (pointers.current.size === 1) {
      if (!moved.current && Math.hypot(cur.x - prev.x, cur.y - prev.y) < 4) return
      if (!moved.current) {
        moved.current = true
        svgRef.current?.setPointerCapture(e.pointerId)
      }
      const a = toSvg(prev.x, prev.y), b = toSvg(cur.x, cur.y)
      pointers.current.set(e.pointerId, cur)
      setView((v) => ({ ...v, x: v.x + (b.x - a.x), y: v.y + (b.y - a.y) }))
    } else if (pointers.current.size === 2) {
      pointers.current.set(e.pointerId, cur)
      const [p1, p2] = [...pointers.current.values()]
      const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y)
      if (pinch.current) zoomAt(toSvg((p1.x + p2.x) / 2, (p1.y + p2.y) / 2), dist / pinch.current)
      pinch.current = dist
      moved.current = true
    }
  }
  const onPointerUp = (e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = undefined
  }

  const zoomCenter = (factor: number) => {
    const r = svgRef.current?.getBoundingClientRect()
    if (r) zoomAt(toSvg(r.left + r.width / 2, r.top + r.height / 2), factor)
  }

  return {
    transform: `translate(${view.x} ${view.y}) scale(${view.k})`,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
    /** vrai si le dernier geste était un déplacement (le clic qui suit doit être ignoré) */
    wasDragged: () => moved.current,
    zoomIn: () => zoomCenter(1.25),
    zoomOut: () => zoomCenter(0.8),
    reset: () => setView(IDENTITY),
  }
}
