import { Focus, Maximize, Minus, Plus } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ID } from '../../db/types'
import type { RelativeKind } from '../../db/repo'
import { useTree } from '../../hooks/treeContext'
import { CARD_H, CARD_W, type LayoutNode, type TreeLayout } from '../../lib/layout'
import { IconButton } from '../ui'
import { PersonCard } from './PersonCard'

interface View { x: number; y: number; k: number }
const MIN_K = 0.15, MAX_K = 2.5
export const DETAIL_ZOOM = 1.3

export function TreeCanvas({
  layout, focusId, selectedId, onSelect, onRecenter, onGhost, onQuickAdd, onBackgroundClick,
}: {
  layout: TreeLayout
  focusId: ID
  selectedId?: ID
  onSelect: (id: ID) => void
  onRecenter: (id: ID) => void
  onGhost: (g: NonNullable<LayoutNode['ghost']>) => void
  onQuickAdd: (personId: ID, kind: RelativeKind, familyId?: ID) => void
  /** Clic dans le vide (sans déplacement) : ferme le panneau de la personne */
  onBackgroundClick?: () => void
}) {
  const { t } = useTranslation()
  const idx = useTree()
  const ref = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 })
  const viewRef = useRef(view)
  viewRef.current = view
  const drag = useRef<{ moved: boolean; pointers: Map<number, { x: number; y: number }>; pinchDist?: number }>({ moved: false, pointers: new Map() })

  const centerOn = useCallback((nodeKey = 'root', k = viewRef.current.k) => {
    const el = ref.current
    const n = layout.nodes.find((x) => x.key === nodeKey)
    if (!el || !n) return
    const r = el.getBoundingClientRect()
    setView({ k, x: r.width / 2 - (n.x + CARD_W / 2) * k, y: r.height / 2 - (n.y + CARD_H / 2) * k })
  }, [layout])

  const fit = useCallback(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const { minX, minY, maxX, maxY } = layout.bounds
    const pad = 40
    const k = Math.min(MAX_K, Math.max(MIN_K, Math.min((r.width - pad * 2) / (maxX - minX), (r.height - pad * 2) / (maxY - minY))))
    setView({ k, x: (r.width - (maxX - minX) * k) / 2 - minX * k, y: (r.height - (maxY - minY) * k) / 2 - minY * k })
  }, [layout])

  // recentre quand la personne centrale change (pas à chaque modification des données)
  const centeredFor = useRef<ID>(undefined)
  useLayoutEffect(() => {
    if (centeredFor.current === focusId) return
    centeredFor.current = focusId
    centerOn('root')
  }, [focusId, centerOn])

  const zoomAt = (cx: number, cy: number, factor: number) => {
    setView((v) => {
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor))
      const f = k / v.k
      return { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f }
    })
  }

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))
      } else {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    drag.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (drag.current.pointers.size === 1) drag.current.moved = false
  }
  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current
    const prev = d.pointers.get(e.pointerId)
    if (!prev) return
    const cur = { x: e.clientX, y: e.clientY }
    if (d.pointers.size === 1) {
      const dx = cur.x - prev.x, dy = cur.y - prev.y
      if (!d.moved && Math.hypot(dx, dy) < 4) return
      if (!d.moved) {
        d.moved = true
        ref.current?.setPointerCapture(e.pointerId)
      }
      d.pointers.set(e.pointerId, cur)
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
    } else if (d.pointers.size === 2) {
      d.pointers.set(e.pointerId, cur)
      const [a, b] = [...d.pointers.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      if (d.pinchDist) {
        const r = ref.current!.getBoundingClientRect()
        zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, dist / d.pinchDist)
      }
      d.pinchDist = dist
      d.moved = true
    }
  }
  const onPointerUp = (e: ReactPointerEvent) => {
    drag.current.pointers.delete(e.pointerId)
    if (drag.current.pointers.size < 2) drag.current.pinchDist = undefined
  }

  // clic simple différé : un double-clic (centrer) ne doit pas ouvrir le panneau
  const clickTimer = useRef<number>(undefined)
  const selectLater = (id: ID) => {
    window.clearTimeout(clickTimer.current)
    clickTimer.current = window.setTimeout(() => onSelect(id), 250)
  }
  const recenterNow = (id: ID) => {
    window.clearTimeout(clickTimer.current)
    onRecenter(id)
  }

  const guard = (fn: () => void) => () => {
    if (drag.current.moved) return
    fn()
  }

  const { minX, minY, maxX, maxY } = layout.bounds
  // au-delà de ce zoom, les cartes affichent les dates complètes
  const detailed = view.k >= DETAIL_ZOOM
  return (
    <div className="relative h-full w-full overflow-hidden">
      <div
        ref={ref}
        className="tree-canvas h-full w-full cursor-grab select-none active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={(e) => {
          if (drag.current.moved) return
          if (!(e.target as HTMLElement).closest('button')) onBackgroundClick?.()
        }}
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
        >
          <svg
            className="pointer-events-none absolute overflow-visible"
            style={{ left: minX, top: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }}
            viewBox={`${minX} ${minY} ${Math.max(1, maxX - minX)} ${Math.max(1, maxY - minY)}`}
          >
            {layout.edges.map((e) => (
              <path key={e.key} d={e.d} fill="none" style={{ stroke: e.dashed ? 'var(--color-stone-300)' : 'var(--color-stone-400)' }} strokeWidth={1.6} strokeDasharray={e.dashed ? '5 4' : undefined} />
            ))}
          </svg>
          {layout.nodes.map((n) => (
            <PersonCard
              key={n.key}
              node={n}
              person={idx.person(n.personId)}
              selected={!!n.personId && n.personId === selectedId}
              detailed={detailed}
              onClick={guard(() => (n.ghost ? onGhost(n.ghost) : n.personId && selectLater(n.personId)))}
              onQuickAdd={onQuickAdd}
              onDoubleClick={() => n.personId && recenterNow(n.personId)}
            />
          ))}
        </div>
      </div>
      <div className="absolute bottom-4 left-4 flex flex-col gap-1 rounded-xl border border-stone-200 bg-surface/95 p-1 shadow-md">
        <IconButton label={t('tree.zoomIn')} onClick={() => { const r = ref.current!.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1.25) }}><Plus size={18} /></IconButton>
        <IconButton label={t('tree.zoomOut')} onClick={() => { const r = ref.current!.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 0.8) }}><Minus size={18} /></IconButton>
        <IconButton label={t('tree.fit')} onClick={fit}><Maximize size={18} /></IconButton>
        <IconButton label={t('tree.centerFocus')} onClick={() => centerOn('root', 1)}><Focus size={18} /></IconButton>
      </div>
    </div>
  )
}
