import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Crop as CropIcon, FlipHorizontal, Loader2, Palette, RotateCcw, RotateCw, Sparkles, Undo2, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { db } from '../db/db'
import { saveMediaVersion } from '../db/repo'
import { Button, Card, EmptyState, Input, Modal } from '../components/ui'
import {
  canvasToBlob, DEFAULT_ADJUSTMENTS, isNeutral, renderAdjusted, type Adjustments, type Crop, type Tone,
} from '../lib/photoEdit'
import { colorizePhoto, COLORIZE_SPACE_URL, getHfToken, HF_JOIN_URL, HF_TOKENS_URL, restoreFaces, RestoreError, RESTORE_SPACE_URL, setHfToken, type RestoreOptions } from '../lib/restore'

const PREVIEW_MAX = 1400
const CONSENT_KEY = 'enhance.consent'

function useCanvasUrl(canvas: HTMLCanvasElement | null): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!canvas) return
    let u: string | undefined
    let cancelled = false
    canvasToBlob(canvas, 'image/jpeg', 0.9).then((b) => {
      if (cancelled) return
      u = URL.createObjectURL(b)
      setUrl(u)
    })
    return () => {
      cancelled = true
      if (u) URL.revokeObjectURL(u)
    }
  }, [canvas])
  return url
}

/** Curseur avant / après */
function Compare({ before, after }: { before?: string; after?: string }) {
  const { t } = useTranslation()
  const [pos, setPos] = useState(50)
  const box = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const move = (e: ReactPointerEvent) => {
    if (!dragging.current || !box.current) return
    const r = box.current.getBoundingClientRect()
    setPos(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))
  }
  if (!after) return <div className="flex h-64 items-center justify-center text-stone-400"><Loader2 className="animate-spin" /></div>
  return (
    <div
      ref={box}
      className="relative mx-auto w-fit cursor-ew-resize touch-none select-none overflow-hidden rounded-lg shadow"
      onPointerDown={(e) => { dragging.current = true; box.current?.setPointerCapture(e.pointerId); move(e) }}
      onPointerMove={move}
      onPointerUp={() => { dragging.current = false }}
    >
      <img src={after} alt="" className="block max-h-[calc(100vh-180px)] max-w-full" draggable={false} />
      {before && (
        <img src={before} alt="" className="absolute inset-0 h-full w-full" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} draggable={false} />
      )}
      <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.3)]" style={{ left: `${pos}%` }}>
        <div className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-xs text-stone-800 shadow">⇆</div>
      </div>
      <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">{t('enhance.before')}</span>
      <span className="pointer-events-none absolute right-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">{t('enhance.after')}</span>
    </div>
  )
}

/** Tracé du cadre de recadrage sur l'image entière */
function CropEditor({ url, value, onChange }: { url?: string; value?: Crop; onChange: (c: Crop | undefined) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const rel = (e: ReactPointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }
  }
  const c = value ?? { x: 0, y: 0, w: 1, h: 1 }
  return (
    <div
      ref={box}
      className="relative mx-auto w-fit cursor-crosshair touch-none select-none"
      onPointerDown={(e) => { box.current?.setPointerCapture(e.pointerId); start.current = rel(e) }}
      onPointerMove={(e) => {
        if (!start.current) return
        const p = rel(e), s = start.current
        onChange({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) })
      }}
      onPointerUp={() => {
        start.current = null
        if (value && (value.w < 0.05 || value.h < 0.05)) onChange(undefined)
      }}
    >
      {url && <img src={url} alt="" className="block max-h-[calc(100vh-180px)] max-w-full rounded-lg" draggable={false} />}
      {/* zone conservée en clair, le reste assombri */}
      <div
        className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
        style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }}
      />
    </div>
  )
}

function Slider({ label, value, min = -100, max = 100, onChange }: { label: string; value: number; min?: number; max?: number; onChange: (v: number) => void }) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between text-stone-600">
        <span>{label}</span>
        <span className="tabular-nums text-stone-400">{value > 0 && min < 0 ? `+${value}` : value}</span>
      </span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(+e.target.value)} onDoubleClick={() => onChange(0)} className="w-full accent-brand-600" />
    </label>
  )
}

function Section({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Card className="space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold">{icon}{title}</h2>
      {children}
    </Card>
  )
}

export function EnhancePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { mediaId } = useParams()
  const [params] = useSearchParams()
  const sourceId = params.get('from') ?? mediaId
  const media = useLiveQuery(() => (sourceId ? db.media.get(sourceId) : undefined), [sourceId])
  const root = useLiveQuery(() => (mediaId ? db.media.get(mediaId) : undefined), [mediaId])

  const [original, setOriginal] = useState<ImageBitmap | null>(null)
  const [restored, setRestored] = useState<{ bmp: ImageBitmap; blob: Blob; opts: RestoreOptions } | null>(null)
  // colorisation : appliquée à la photo (restaurée ou non)
  const [colorized, setColorized] = useState<{ bmp: ImageBitmap } | null>(null)
  const [colorizing, setColorizing] = useState(false)
  const [colorError, setColorError] = useState<string>()
  const [consentFor, setConsentFor] = useState<'restore' | 'colorize' | null>(null)
  const [adj, setAdj] = useState<Adjustments>(DEFAULT_ADJUSTMENTS)
  const [cropping, setCropping] = useState(false)
  const [draftCrop, setDraftCrop] = useState<Crop | undefined>()
  const [restoreOpts, setRestoreOpts] = useState<RestoreOptions>({ fidelity: 0.7, background: false, upscale: 2 })
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState<{ kind: 'quota' | 'unavailable' | 'other'; text: string }>()
  const [rememberConsent, setRememberConsent] = useState(false)
  const [saving, setSaving] = useState(false)
  const [token, setToken] = useState('')
  const abort = useRef<AbortController>(undefined)

  useEffect(() => { getHfToken().then((v) => setToken(v ?? '')) }, [])
  useEffect(() => {
    if (!media) return
    let bmp: ImageBitmap | undefined
    createImageBitmap(media.blob).then((b) => { bmp = b; setOriginal(b) })
    return () => bmp?.close()
  }, [media])

  const set = <K extends keyof Adjustments>(k: K, v: Adjustments[K]) => setAdj((a) => ({ ...a, [k]: v }))
  const base = colorized?.bmp ?? restored?.bmp ?? original

  // aperçus (taille réduite), recalculés à chaque réglage
  const geometry = useMemo<Adjustments>(() => ({ ...DEFAULT_ADJUSTMENTS, rotate: adj.rotate, flipH: adj.flipH, crop: adj.crop }), [adj.rotate, adj.flipH, adj.crop])
  const [afterCanvas, setAfterCanvas] = useState<HTMLCanvasElement | null>(null)
  const [beforeCanvas, setBeforeCanvas] = useState<HTMLCanvasElement | null>(null)
  const [cropCanvas, setCropCanvas] = useState<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (!base) return
    const h = setTimeout(() => setAfterCanvas(renderAdjusted(base, adj, { maxSize: PREVIEW_MAX })), 80)
    return () => clearTimeout(h)
  }, [base, adj])
  useEffect(() => {
    if (original) setBeforeCanvas(renderAdjusted(original, geometry, { maxSize: PREVIEW_MAX }))
  }, [original, geometry])
  useEffect(() => {
    if (cropping && base) setCropCanvas(renderAdjusted(base, { ...adj, crop: undefined }, { maxSize: PREVIEW_MAX }))
  }, [cropping, base, adj])
  const afterUrl = useCanvasUrl(afterCanvas)
  const beforeUrl = useCanvasUrl(beforeCanvas)
  const cropUrl = useCanvasUrl(cropCanvas)

  if (media === undefined || root === undefined) return <div className="p-10 text-stone-500">{t('common.loading')}</div>
  if (!media || !root || !media.mimeType.startsWith('image/')) return <div className="p-10"><EmptyState title={t('enhance.notFound')} /></div>

  const acceptConsent = () => {
    if (rememberConsent) localStorage.setItem(CONSENT_KEY, '1')
    const what = consentFor
    setConsentFor(null)
    if (what === 'restore') void startRestore()
    if (what === 'colorize') void startColorize()
  }

  const startColorize = async () => {
    setColorizing(true)
    setColorError(undefined)
    abort.current = new AbortController()
    try {
      const blob = await colorizePhoto(restored?.blob ?? media.blob, abort.current.signal)
      setColorized({ bmp: await createImageBitmap(blob) })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      const kind = e instanceof RestoreError ? e.kind : 'other'
      setColorError(t(`enhance.errors.${kind === 'quota' ? 'other' : kind}`, { message: (e as Error).message }))
    } finally {
      setColorizing(false)
    }
  }
  const requestColorize = () => (localStorage.getItem(CONSENT_KEY) === '1' ? startColorize() : setConsentFor('colorize'))

  const startRestore = async () => {
    setRestoring(true)
    setRestoreError(undefined)
    abort.current = new AbortController()
    try {
      const blob = await restoreFaces(media.blob, restoreOpts, abort.current.signal)
      setRestored({ bmp: await createImageBitmap(blob), blob, opts: restoreOpts })
      // la colorisation portait sur l'ancienne image : à refaire
      setColorized(null)
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      const kind = e instanceof RestoreError ? e.kind : 'other'
      const retry = e instanceof RestoreError && e.retryIn ? t('enhance.errors.retryIn', { delay: e.retryIn }) : ''
      setRestoreError({ kind, text: t(token ? `enhance.errors.${kind}WithToken` : `enhance.errors.${kind}`, { message: (e as Error).message, defaultValue: t(`enhance.errors.${kind}`, { message: (e as Error).message }) }) + retry })
    } finally {
      setRestoring(false)
    }
  }
  const requestRestore = () => (localStorage.getItem(CONSENT_KEY) === '1' ? startRestore() : setConsentFor('restore'))

  const summary = (): string => {
    const parts: string[] = []
    if (restored) parts.push(t('enhance.summary.restored', { fidelity: restored.opts.fidelity.toLocaleString('fr'), upscale: restored.opts.upscale }))
    if (colorized) parts.push(t('enhance.summary.colorized'))
    if (adj.autoLevels) parts.push(t('enhance.summary.autoLevels'))
    const sl: [keyof Adjustments, string][] = [['brightness', 'brightness'], ['contrast', 'contrast'], ['saturation', 'saturation'], ['sharpen', 'sharpen'], ['denoise', 'denoise']]
    for (const [k, label] of sl) if (adj[k]) parts.push(`${t(`enhance.${label}`).toLowerCase()} ${(adj[k] as number) > 0 ? '+' : ''}${adj[k]}`)
    if (adj.tone !== 'color') parts.push(t(`enhance.tone.${adj.tone}`).toLowerCase())
    if (adj.rotate) parts.push(t('enhance.summary.rotation', { deg: adj.rotate }))
    if (adj.flipH) parts.push(t('enhance.summary.mirror'))
    if (adj.crop) parts.push(t('enhance.summary.crop'))
    const s = parts.join(', ')
    return s.charAt(0).toUpperCase() + s.slice(1)
  }

  const save = async () => {
    if (!base) return
    setSaving(true)
    try {
      const full = renderAdjusted(base, adj)
      const blob = await canvasToBlob(full, 'image/jpeg', 0.93)
      await saveMediaVersion(root.id, blob, summary(), { geometryChanged: !!(adj.rotate || adj.flipH || adj.crop) })
      navigate(-1)
    } finally {
      setSaving(false)
    }
  }

  const unchanged = !restored && !colorized && isNeutral(adj)
  const tones: Tone[] = ['color', 'bw', 'sepia']

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      <div className="min-w-0 flex-1 overflow-auto p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Button size="sm" variant="ghost" icon={<ArrowLeft size={16} />} onClick={() => navigate(-1)}>{t('enhance.back')}</Button>
          <h1 className="truncate text-lg font-semibold">{t('enhance.title', { name: root.title || root.fileName })}</h1>
          {media.id !== root.id && <span className="text-xs text-stone-500">{t('enhance.fromVersion')}</span>}
        </div>
        {cropping
          ? <CropEditor url={cropUrl} value={draftCrop} onChange={setDraftCrop} />
          : <Compare before={beforeUrl} after={afterUrl} />}
        {!cropping && <p className="mt-2 text-center text-xs text-stone-500">{t('enhance.compareHint')}</p>}
      </div>

      <aside className="w-full shrink-0 space-y-4 overflow-y-auto border-l border-stone-200 bg-stone-50 p-4 lg:w-96">
        {cropping ? (
          <Section title={t('enhance.crop')} icon={<CropIcon size={18} />}>
            <p className="text-sm text-stone-500">{t('enhance.cropHint')}</p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setCropping(false)}>{t('common.cancel')}</Button>
              <Button size="sm" variant="primary" onClick={() => { set('crop', draftCrop); setCropping(false) }}>{t('enhance.applyCrop')}</Button>
            </div>
          </Section>
        ) : (
          <>
            <Section title={t('enhance.aiTitle')} icon={<Sparkles size={18} className="text-brand-600" />}>
              <p className="text-sm text-stone-600">{t('enhance.aiText')}</p>
              <label className="block text-sm">
                <span className="flex justify-between text-stone-600">
                  <span>{t('enhance.fidelityQuality')}</span><span>{t('enhance.fidelityIdentity')}</span>
                </span>
                <input type="range" min={0} max={1} step={0.1} value={restoreOpts.fidelity} onChange={(e) => setRestoreOpts({ ...restoreOpts, fidelity: +e.target.value })} className="w-full accent-brand-600" />
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={restoreOpts.background} onChange={(e) => setRestoreOpts({ ...restoreOpts, background: e.target.checked })} className="accent-brand-600" />
                {t('enhance.background')}
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={restoreOpts.upscale === 2} onChange={(e) => setRestoreOpts({ ...restoreOpts, upscale: e.target.checked ? 2 : 1 })} className="accent-brand-600" />
                {t('enhance.upscale')}
              </label>
              {restoring ? (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
                  <span className="flex items-center gap-2"><Loader2 size={16} className="animate-spin" />{t('enhance.restoring')}</span>
                  <button type="button" className="cursor-pointer underline" onClick={() => { abort.current?.abort(); setRestoring(false) }}>{t('common.cancel')}</button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" icon={<Wand2 size={16} />} onClick={requestRestore}>{restored ? t('enhance.restoreAgain') : t('enhance.restore')}</Button>
                  {restored && <Button icon={<Undo2 size={16} />} onClick={() => { setRestored(null); setColorized(null) }}>{t('enhance.removeRestore')}</Button>}
                </div>
              )}
              {restored && !restoring && <p className="text-sm text-brand-700">✓ {t('enhance.restoredOk')}</p>}
              {restoreError && (
                <div className="space-y-1.5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <p>{restoreError.text}</p>
                  {restoreError.kind === 'quota' && !token && (
                    <ol className="list-decimal space-y-0.5 pl-5">
                      <li><a href={HF_JOIN_URL} target="_blank" rel="noreferrer" className="underline">{t('enhance.tokenStep1')}</a></li>
                      <li><a href={HF_TOKENS_URL} target="_blank" rel="noreferrer" className="underline">{t('enhance.tokenStep2')}</a></li>
                      <li>{t('enhance.tokenStep3')}</li>
                    </ol>
                  )}
                </div>
              )}
              <details className="text-xs text-stone-500" open={restoreError?.kind === 'quota' || undefined}>
                <summary className="cursor-pointer">{t('enhance.tokenTitle')}</summary>
                <p className="my-1.5">{t('enhance.tokenText')}</p>
                <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} onBlur={() => setHfToken(token)} placeholder="hf_…" autoComplete="off" />
              </details>
            </Section>

            <Section title={t('enhance.colorTitle')} icon={<Palette size={18} className="text-brand-600" />}>
              <p className="text-sm text-stone-600">{t('enhance.colorText')}</p>
              {colorizing ? (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
                  <span className="flex items-center gap-2"><Loader2 size={16} className="animate-spin" />{t('enhance.colorizing')}</span>
                  <button type="button" className="cursor-pointer underline" onClick={() => { abort.current?.abort(); setColorizing(false) }}>{t('common.cancel')}</button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" icon={<Palette size={16} />} onClick={requestColorize} disabled={restoring}>{colorized ? t('enhance.colorizeAgain') : t('enhance.colorize')}</Button>
                  {colorized && <Button icon={<Undo2 size={16} />} onClick={() => setColorized(null)}>{t('enhance.removeColor')}</Button>}
                </div>
              )}
              {colorized && !colorizing && <p className="text-sm text-brand-700">✓ {t('enhance.colorizedOk')}</p>}
              {colorError && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{colorError}</p>}
            </Section>

            <Section title={t('enhance.localTitle')} icon={<Wand2 size={18} />}>
              <p className="text-xs text-stone-500">{t('enhance.localText')}</p>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={adj.autoLevels} onChange={(e) => set('autoLevels', e.target.checked)} className="accent-brand-600" />
                {t('enhance.autoLevels')}
              </label>
              <Slider label={t('enhance.brightness')} value={adj.brightness} onChange={(v) => set('brightness', v)} />
              <Slider label={t('enhance.contrast')} value={adj.contrast} onChange={(v) => set('contrast', v)} />
              <Slider label={t('enhance.saturation')} value={adj.saturation} onChange={(v) => set('saturation', v)} />
              <Slider label={t('enhance.sharpen')} value={adj.sharpen} min={0} onChange={(v) => set('sharpen', v)} />
              <Slider label={t('enhance.denoise')} value={adj.denoise} min={0} onChange={(v) => set('denoise', v)} />
              <div className="flex overflow-hidden rounded-lg border border-stone-300" role="radiogroup" aria-label={t('enhance.toneLabel')}>
                {tones.map((x) => (
                  <button key={x} type="button" role="radio" aria-checked={adj.tone === x} onClick={() => set('tone', x)}
                    className={`flex-1 cursor-pointer px-2 py-1.5 text-sm ${adj.tone === x ? 'bg-brand-600 text-white' : 'bg-surface text-stone-600 hover:bg-stone-100'}`}>
                    {t(`enhance.tone.${x}`)}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" icon={<RotateCcw size={14} />} onClick={() => set('rotate', (((adj.rotate + 270) % 360) as Adjustments['rotate']))}>{t('enhance.rotateLeft')}</Button>
                <Button size="sm" icon={<RotateCw size={14} />} onClick={() => set('rotate', (((adj.rotate + 90) % 360) as Adjustments['rotate']))}>{t('enhance.rotateRight')}</Button>
                <Button size="sm" icon={<FlipHorizontal size={14} />} onClick={() => set('flipH', !adj.flipH)}>{t('enhance.mirror')}</Button>
                <Button size="sm" icon={<CropIcon size={14} />} onClick={() => { setDraftCrop(adj.crop); setCropping(true) }}>{adj.crop ? t('enhance.editCrop') : t('enhance.crop')}</Button>
                {adj.crop && <Button size="sm" variant="ghost" onClick={() => set('crop', undefined)}>{t('enhance.removeCrop')}</Button>}
              </div>
            </Section>

            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => { setAdj(DEFAULT_ADJUSTMENTS); setRestored(null); setColorized(null) }} disabled={unchanged}>{t('enhance.reset')}</Button>
              <Button variant="primary" className="flex-1" onClick={save} disabled={unchanged || saving || restoring}>
                {saving ? t('common.loading') : t('enhance.save')}
              </Button>
            </div>
            <p className="text-xs text-stone-500">{t('enhance.saveHint')}</p>
          </>
        )}
      </aside>

      <Modal
        open={consentFor !== null}
        onClose={() => setConsentFor(null)}
        title={t('enhance.consentTitle')}
        footer={<><Button variant="ghost" onClick={() => setConsentFor(null)}>{t('common.cancel')}</Button><Button variant="primary" onClick={acceptConsent}>{t('enhance.consentAccept')}</Button></>}
      >
        <div className="space-y-3 text-sm text-stone-700">
          <p>{t('enhance.consentText', { service: consentFor === 'colorize' ? t('enhance.colorService') : t('enhance.restoreService') })}</p>
          <p>
            <a href={consentFor === 'colorize' ? COLORIZE_SPACE_URL : RESTORE_SPACE_URL} target="_blank" rel="noreferrer" className="text-brand-700 underline">{t('enhance.consentLink')}</a>
          </p>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={rememberConsent} onChange={(e) => setRememberConsent(e.target.checked)} className="accent-brand-600" />
            {t('enhance.consentRemember')}
          </label>
        </div>
      </Modal>
    </div>
  )
}
