import { Maximize, Minus, Plus } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { ID, Person } from '../../db/types'
import { useTree } from '../../hooks/treeContext'
import { useSvgPanZoom } from '../../hooks/useSvgPanZoom'
import { IconButton } from '../ui'
import { formatYear } from '../../lib/dates'
import type { LayoutNode } from '../../lib/layout'

const SPAN = 240 // degrés couverts par l'éventail
const START = 90 + SPAN / 2 // angle de départ (bas gauche), sens horaire vers la droite
const R0 = 78 // rayon du disque central

/** Épaisseur de l'anneau d'une génération (les plus lointaines sont plus fines) */
const ringWidth = (g: number) => (g <= 4 ? 96 : g <= 6 ? 120 : 140)

interface Slot {
  n: number // numéro Sosa relatif au centre
  g: number // génération (2 = parents)
  person?: Person
  a0: number
  a1: number
  r0: number
  r1: number
}

const rad = (deg: number) => (deg * Math.PI) / 180
const pt = (r: number, deg: number) => [r * Math.cos(rad(deg)), -r * Math.sin(rad(deg))] as const

function wedgePath(s: Slot): string {
  const [x0, y0] = pt(s.r1, s.a0), [x1, y1] = pt(s.r1, s.a1)
  const [x2, y2] = pt(s.r0, s.a1), [x3, y3] = pt(s.r0, s.a0)
  const large = Math.abs(s.a0 - s.a1) > 180 ? 1 : 0
  return `M${x0},${y0}A${s.r1},${s.r1} 0 ${large} 1 ${x1},${y1}L${x2},${y2}A${s.r0},${s.r0} 0 ${large} 0 ${x3},${y3}Z`
}

/** Vue en éventail des ascendants de la personne centrale */
export function FanChart({
  focusId, generations, selectedId, onSelect, onRecenter, onGhost, onBackgroundClick, interactive = true,
}: {
  focusId: ID
  generations: number
  selectedId?: ID
  onSelect: (id: ID) => void
  onRecenter: (id: ID) => void
  onGhost: (g: NonNullable<LayoutNode['ghost']>) => void
  /** clic dans le vide (sans déplacement) : ferme le panneau de la personne */
  onBackgroundClick?: () => void
  /** déplacement et zoom (désactivés pour l'impression) */
  interactive?: boolean
}) {
  const { t } = useTranslation()
  const idx = useTree()
  const clickTimer = useRef<number>(undefined)
  const maxGen = Math.max(2, Math.min(9, generations + 1))

  const { slots, radius } = useMemo(() => {
    const out: Slot[] = []
    const byN = new Map<number, Person | undefined>([[1, idx.person(focusId)]])
    let r = R0
    for (let g = 2; g <= maxGen; g++) {
      const count = 2 ** (g - 1)
      const w = ringWidth(g)
      for (let k = 0; k < count; k++) {
        const n = count + k
        const child = byN.get(Math.floor(n / 2))
        let person: Person | undefined
        if (child) {
          const { father, mother } = idx.parents(child.id)
          person = n % 2 === 0 ? father : mother
        }
        byN.set(n, person)
        // on ne dessine une case vide que si l'enfant existe (pour proposer l'ajout)
        if (!person && !child) continue
        const a0 = START - (SPAN * k) / count
        const a1 = START - (SPAN * (k + 1)) / count
        out.push({ n, g, person, a0, a1, r0: r, r1: r + w })
      }
      r += w
    }
    return { slots: out, radius: r }
  }, [idx, focusId, maxGen])

  const svgRef = useRef<SVGSVGElement>(null)
  const pz = useSvgPanZoom(svgRef, focusId, interactive)
  const focus = idx.person(focusId)
  const click = (fn: () => void) => {
    window.clearTimeout(clickTimer.current)
    // un glisser se termine par un « clic » : on l'ignore
    if (pz.wasDragged()) return
    clickTimer.current = window.setTimeout(fn, 250)
  }
  const dbl = (id: ID) => {
    window.clearTimeout(clickTimer.current)
    onRecenter(id)
  }
  const fill = (p?: Person) => (p ? (p.sex === 'M' ? 'var(--color-male-50)' : p.sex === 'F' ? 'var(--color-female-50)' : 'var(--color-surface)') : 'transparent')

  // libellé : tangentiel près du centre, radial au-delà
  const label = (s: Slot) => {
    if (!s.person) return null
    const mid = (s.a0 + s.a1) / 2
    const rm = (s.r0 + s.r1) / 2
    const [x, y] = pt(rm, mid)
    const radial = s.g >= 5
    let rot = radial ? -mid : 90 - mid
    if (radial && (mid > 90 || mid < -90)) rot += 180
    if (!radial && Math.cos(rad(mid)) === 0) rot = 0
    if (!radial && (rot > 90 || rot < -90)) rot += 180
    const size = s.g <= 3 ? 13 : s.g === 4 ? 11 : s.g <= 6 ? 10 : 8.5
    const maxChars = radial ? Math.floor((s.r1 - s.r0) / (size * 0.55)) : Math.floor((rad(Math.abs(s.a0 - s.a1)) * rm) / (size * 0.58))
    const cut = (txt: string) => (txt.length > maxChars ? txt.slice(0, Math.max(3, maxChars - 1)) + '…' : txt)
    const years = [formatYear(idx.birth(s.person.id)?.date, t), formatYear(idx.death(s.person.id)?.date, t)].filter(Boolean).join('–')
    return (
      <text transform={`translate(${x},${y}) rotate(${rot})`} textAnchor="middle" fontSize={size} className="pointer-events-none fill-stone-800">
        {s.g <= 4 ? (
          <>
            <tspan x={0} dy={-size * 0.35} fontWeight={600}>{cut(s.person.givenNames.split(' ')[0] ?? '')}</tspan>
            <tspan x={0} dy={size * 1.15}>{cut(s.person.surname)}</tspan>
            {years && <tspan x={0} dy={size * 1.15} className="fill-stone-500" fontSize={size * 0.85}>{years}</tspan>}
          </>
        ) : (
          <tspan dy={size * 0.35}>{cut(`${s.person.givenNames.split(' ')[0] ?? ''} ${s.person.surname}`)}</tspan>
        )}
      </text>
    )
  }

  const pad = 12
  const top = radius + pad
  const bottom = Math.max(R0, radius * Math.sin(rad(SPAN / 2 - 90))) + pad
  return (
    <div className={`relative h-full w-full overflow-hidden ${interactive ? 'tree-canvas' : ''}`}>
      <svg
        ref={svgRef}
        viewBox={`${-top} ${-top} ${top * 2} ${top + bottom}`}
        className={`h-full w-full p-4 ${interactive ? 'cursor-grab touch-none select-none active:cursor-grabbing' : ''}`}
        role="img"
        aria-label={t('tree.views.fan')}
        {...(interactive ? pz.handlers : {})}
        onClick={(e) => {
          // clic dans le vide : uniquement si l'on n'a pas fait glisser le dessin
          if (e.target === e.currentTarget && !pz.wasDragged()) onBackgroundClick?.()
        }}
      >
        <g transform={interactive ? pz.transform : undefined}>
        {slots.map((s) => (
          <path
            key={s.n}
            d={wedgePath(s)}
            fill={fill(s.person)}
            stroke="var(--color-stone-300)"
            strokeWidth={s.person && s.person.id === selectedId ? 3 : 1}
            strokeDasharray={s.person ? undefined : '4 3'}
            className={`cursor-pointer transition-opacity hover:opacity-80 ${s.person && s.person.id === selectedId ? 'stroke-brand-500!' : ''}`}
            onClick={() => {
              if (pz.wasDragged()) return
              if (s.person) click(() => onSelect(s.person!.id))
              else {
                const child = idx.person(slots.find((x) => x.n === Math.floor(s.n / 2))?.person?.id ?? (Math.floor(s.n / 2) === 1 ? focusId : undefined))
                if (child) onGhost({ childId: child.id, kind: s.n % 2 === 0 ? 'father' : 'mother' })
              }
            }}
            onDoubleClick={() => s.person && dbl(s.person.id)}
          >
            <title>{s.person ? `${s.person.givenNames} ${s.person.surname} (Sosa ${s.n})` : t(s.n % 2 === 0 ? 'relative.ghost.father' : 'relative.ghost.mother')}</title>
          </path>
        ))}
        {slots.map((s) => <g key={`l${s.n}`}>{label(s)}</g>)}
        {slots.filter((s) => !s.person).map((s) => {
          const [x, y] = pt((s.r0 + s.r1) / 2, (s.a0 + s.a1) / 2)
          return <text key={`p${s.n}`} x={x} y={y + 5} textAnchor="middle" fontSize={16} className="pointer-events-none fill-stone-400">+</text>
        })}
        {focus && (
          <g className="cursor-pointer" onClick={() => click(() => onSelect(focus.id))}>
            <circle r={R0 - 4} fill={fill(focus)} stroke={focus.id === selectedId ? 'var(--color-brand-500)' : 'var(--color-stone-400)'} strokeWidth={focus.id === selectedId ? 3 : 1.5} />
            <text textAnchor="middle" fontSize={14} fontWeight={700} className="pointer-events-none fill-stone-800">
              <tspan x={0} dy={-4}>{focus.givenNames.split(' ')[0]}</tspan>
              <tspan x={0} dy={17}>{focus.surname}</tspan>
            </text>
          </g>
        )}
        </g>
      </svg>
      {interactive && (
        <div className="absolute bottom-4 left-4 flex flex-col gap-1 rounded-xl border border-stone-200 bg-surface/95 p-1 shadow-md">
          <IconButton label={t('tree.zoomIn')} onClick={pz.zoomIn}><Plus size={18} /></IconButton>
          <IconButton label={t('tree.zoomOut')} onClick={pz.zoomOut}><Minus size={18} /></IconButton>
          <IconButton label={t('tree.fit')} onClick={pz.reset}><Maximize size={18} /></IconButton>
        </div>
      )}
    </div>
  )
}
