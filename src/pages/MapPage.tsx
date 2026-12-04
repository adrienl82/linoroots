import 'leaflet/dist/leaflet.css'
import { LocateFixed, MapPin } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet'
import { Link } from 'react-router'
import { updatePlace } from '../db/repo'
import { guessCommune, loadCommunes } from '../lib/communes'
import type { ID, LifeEvent, Place } from '../db/types'
import { Button, Card, Input } from '../components/ui'
import { useTree } from '../hooks/treeContext'
import { formatDate } from '../lib/dates'
import { eventLabel } from '../lib/format'
import { fullName, type TreeIndex } from '../lib/graph'
import { askConfirm } from '../components/ConfirmDialog'

/** Géocodage via Nominatim (OpenStreetMap) — uniquement à la demande de l'utilisateur */
async function geocode(name: string): Promise<{ lat: number; lng: number } | undefined> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(name)}`
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = (await res.json()) as { lat: string; lon: string }[]
  return data[0] ? { lat: +data[0].lat, lng: +data[0].lon } : undefined
}

function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap()
  const key = points.map((p) => p.join(',')).join(';')
  const fitted = useRef<string>(undefined)
  useEffect(() => {
    // ne recadre qu'au premier affichage (ou si la liste de lieux change)
    if (fitted.current === key) return
    fitted.current = key
    if (points.length === 1) map.setView(points[0], 9)
    else if (points.length > 1) map.fitBounds(points, { padding: [40, 40] })
  }, [key, map, points])
  return null
}

function ownerName(idx: TreeIndex, e: LifeEvent): string {
  if (e.ownerType === 'person') return fullName(idx.person(e.ownerId))
  const f = idx.families.get(e.ownerId)
  return [idx.person(f?.partner1Id), idx.person(f?.partner2Id)].filter(Boolean).map((p) => fullName(p)).join(' & ')
}

function ownerPersonId(idx: TreeIndex, e: LifeEvent): ID | undefined {
  if (e.ownerType === 'person') return e.ownerId
  const f = idx.families.get(e.ownerId)
  return f?.partner1Id ?? f?.partner2Id
}

function PlaceRow({ place }: { place: Place }) {
  const { t } = useTranslation()
  const [lat, setLat] = useState(place.lat?.toString() ?? '')
  const [lng, setLng] = useState(place.lng?.toString() ?? '')
  const save = () => {
    const la = parseFloat(lat.replace(',', '.')), lo = parseFloat(lng.replace(',', '.'))
    updatePlace(place.id, { lat: Number.isFinite(la) ? la : undefined, lng: Number.isFinite(lo) ? lo : undefined })
  }
  return (
    <li className="flex items-center gap-2 py-1.5 text-sm">
      <span className="min-w-0 flex-1 truncate" title={place.name}>{place.name}</span>
      <Input value={lat} onChange={(e) => setLat(e.target.value)} onBlur={save} placeholder={t('map.lat')} className="w-20! px-2! py-1!" />
      <Input value={lng} onChange={(e) => setLng(e.target.value)} onBlur={save} placeholder={t('map.lng')} className="w-20! px-2! py-1!" />
    </li>
  )
}

export function MapPage() {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const [busy, setBusy] = useState<string | null>(null)

  const eventsByPlace = useMemo(() => {
    const m = new Map<ID, LifeEvent[]>()
    for (const e of idx.data.events) {
      if (!e.placeId) continue
      const l = m.get(e.placeId) ?? []
      l.push(e)
      m.set(e.placeId, l)
    }
    return m
  }, [idx])
  const places = [...idx.places.values()].sort((a, b) => a.name.localeCompare(b.name))
  const located = places.filter((p) => p.lat !== undefined && p.lng !== undefined)
  const missing = places.filter((p) => p.lat === undefined || p.lng === undefined)
  const maxCount = Math.max(1, ...located.map((p) => eventsByPlace.get(p.id)?.length ?? 0))

  /** Hors ligne : coordonnées des communes de France reconnues dans les noms de lieux */
  const [localResult, setLocalResult] = useState<{ found: number; total: number } | null>(null)
  const geocodeLocal = async () => {
    setBusy(t('map.localBusy'))
    try {
      const list = await loadCommunes()
      let found = 0
      for (const p of missing) {
        const c = guessCommune(list, p.name)
        if (c) {
          await updatePlace(p.id, { lat: c.lat, lng: c.lng })
          found++
        }
      }
      setLocalResult({ found, total: missing.length })
    } finally {
      setBusy(null)
    }
  }

  const geocodeAll = async () => {
    if (!(await askConfirm({ title: t('confirm.geocode'), message: t('map.geocodeConfirm', { count: missing.length }), confirmLabel: t('confirm.geocodeAction') }))) return
    for (const p of missing) {
      setBusy(p.name)
      try {
        const r = await geocode(p.name)
        if (r) await updatePlace(p.id, r)
      } catch {
        // on continue avec le lieu suivant
      }
      await new Promise((res) => setTimeout(res, 1100)) // limite d'usage Nominatim : 1 requête/s
    }
    setBusy(null)
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="relative min-w-0 flex-1">
        <MapContainer center={[46.6, 2.4]} zoom={5} className="h-full w-full" scrollWheelZoom>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <FitBounds points={located.map((p) => [p.lat!, p.lng!])} />
          {located.map((p) => {
            const evs = eventsByPlace.get(p.id) ?? []
            return (
              <CircleMarker
                key={p.id}
                center={[p.lat!, p.lng!]}
                radius={6 + 10 * Math.sqrt(evs.length / maxCount)}
                pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#1f7d53', fillOpacity: 0.85 }}
              >
                <Popup>
                  <div className="max-h-60 min-w-56 overflow-y-auto">
                    <div className="mb-1 font-semibold">{p.name}</div>
                    <ul className="space-y-0.5">
                      {evs.map((e) => {
                        const pid = ownerPersonId(idx, e)
                        return (
                          <li key={e.id}>
                            {pid ? <Link to={`/tree/${idx.data.tree.id}/person/${pid}`}>{ownerName(idx, e)}</Link> : ownerName(idx, e)}
                            {' — '}{eventLabel(e, t)} {formatDate(e.date, t, i18n.language)}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                </Popup>
              </CircleMarker>
            )
          })}
        </MapContainer>
      </div>
      <aside className="flex w-96 shrink-0 flex-col border-l border-stone-200 bg-surface">
        <div className="border-b border-stone-200 p-4">
          <h1 className="flex items-center gap-2 text-lg font-bold"><MapPin size={18} /> {t('map.title')}</h1>
          <p className="mt-1 text-sm text-stone-500">{t('map.summary', { located: located.length, total: places.length })}</p>
          {missing.length > 0 && (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="primary" icon={<MapPin size={14} />} onClick={geocodeLocal} disabled={!!busy}>{t('map.geocodeLocal')}</Button>
                <Button size="sm" icon={<LocateFixed size={14} />} onClick={geocodeAll} disabled={!!busy}>
                  {busy ? t('map.geocoding', { name: busy }) : t('map.geocodeAll')}
                </Button>
              </div>
              {localResult && <p className="mt-2 text-xs text-brand-700">{t('map.localResult', { found: localResult.found, total: localResult.total })}</p>}
              <p className="mt-2 text-xs text-stone-400">{t('map.geocodeNotice')}</p>
            </>
          )}
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {missing.length > 0 && (
            <Card className="mb-4 p-3">
              <h2 className="mb-1 text-sm font-semibold">{t('map.missing')}</h2>
              <ul className="divide-y divide-stone-100">{missing.map((p) => <PlaceRow key={p.id} place={p} />)}</ul>
            </Card>
          )}
          <h2 className="mb-1 text-sm font-semibold">{t('map.located')}</h2>
          <ul className="divide-y divide-stone-100">{located.map((p) => <PlaceRow key={p.id} place={p} />)}</ul>
        </div>
      </aside>
    </div>
  )
}
