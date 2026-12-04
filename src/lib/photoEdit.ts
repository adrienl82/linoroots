/**
 * Retouche locale (dans le navigateur, rien n'est envoyé) : recadrage, rotation,
 * niveaux automatiques, luminosité/contraste/saturation, tons, réduction du bruit, netteté.
 */

export type Tone = 'color' | 'bw' | 'sepia'
export interface Crop { x: number; y: number; w: number; h: number } // fractions 0–1, après rotation

export interface Adjustments {
  autoLevels: boolean
  brightness: number // -100 … 100
  contrast: number // -100 … 100
  saturation: number // -100 … 100
  sharpen: number // 0 … 100
  denoise: number // 0 … 100
  tone: Tone
  rotate: 0 | 90 | 180 | 270
  flipH: boolean
  crop?: Crop
}

export const DEFAULT_ADJUSTMENTS: Adjustments = {
  autoLevels: false, brightness: 0, contrast: 0, saturation: 0, sharpen: 0, denoise: 0,
  tone: 'color', rotate: 0, flipH: false,
}

export function isNeutral(a: Adjustments): boolean {
  return JSON.stringify({ ...a, crop: a.crop ?? null }) === JSON.stringify({ ...DEFAULT_ADJUSTMENTS, crop: null })
}

// ---------------------------------------------------------------- calculs sur les pixels (purs)

/** Étire chaque canal entre ses percentiles bas/haut (corrige les photos ternies ou voilées) */
export function autoLevelsData(data: Uint8ClampedArray, clip = 0.005): void {
  const n = data.length / 4
  const lo = [0, 0, 0], hi = [255, 255, 255]
  for (let c = 0; c < 3; c++) {
    const hist = new Uint32Array(256)
    for (let i = c; i < data.length; i += 4) hist[data[i]]++
    let acc = 0
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * clip) { lo[c] = v; break } }
    acc = 0
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * clip) { hi[c] = v; break } }
  }
  // même étirement pour les trois canaux si l'image est quasi monochrome (évite une dominante colorée)
  const spread = Math.max(...lo) - Math.min(...lo) + Math.max(...hi) - Math.min(...hi)
  if (spread < 24) {
    const l = Math.min(...lo), h = Math.max(...hi)
    lo.fill(l)
    hi.fill(h)
  }
  const lut = [0, 1, 2].map((c) => {
    const t = new Uint8ClampedArray(256)
    const range = Math.max(1, hi[c] - lo[c])
    for (let v = 0; v < 256; v++) t[v] = ((v - lo[c]) * 255) / range
    return t
  })
  for (let i = 0; i < data.length; i += 4) {
    data[i] = lut[0][data[i]]
    data[i + 1] = lut[1][data[i + 1]]
    data[i + 2] = lut[2][data[i + 2]]
  }
}

/** Masque flou (unsharp mask) : out = orig + amount × (orig − flou) */
export function sharpenData(data: Uint8ClampedArray, blurred: Uint8ClampedArray, amount: number): void {
  for (let i = 0; i < data.length; i++) {
    if ((i & 3) === 3) continue
    data[i] = data[i] + amount * (data[i] - blurred[i])
  }
}

// ---------------------------------------------------------------- rendu canvas

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

/**
 * Applique les réglages à une image. `maxSize` limite la taille (aperçu rapide) ;
 * `ignoreCrop` montre l'image entière (pour tracer le cadre).
 */
export function renderAdjusted(src: CanvasImageSource & { width: number; height: number }, a: Adjustments, opts: { maxSize?: number; ignoreCrop?: boolean } = {}): HTMLCanvasElement {
  // 1. rotation / miroir
  const turned = a.rotate === 90 || a.rotate === 270
  const rw = turned ? src.height : src.width
  const rh = turned ? src.width : src.height
  // 2. recadrage (dans l'espace tourné)
  const crop = !opts.ignoreCrop && a.crop ? a.crop : { x: 0, y: 0, w: 1, h: 1 }
  const cw = rw * crop.w, ch = rh * crop.h
  const scale = opts.maxSize ? Math.min(1, opts.maxSize / Math.max(cw, ch)) : 1
  const base = canvas(cw * scale, ch * scale)
  const bctx = base.getContext('2d', { willReadFrequently: true })!
  bctx.imageSmoothingQuality = 'high'
  // fond blanc : une image transparente (PNG) ne doit pas devenir noire en JPEG
  bctx.fillStyle = '#ffffff'
  bctx.fillRect(0, 0, base.width, base.height)
  bctx.scale(scale, scale)
  bctx.translate(-crop.x * rw, -crop.y * rh)
  bctx.translate(rw / 2, rh / 2)
  bctx.rotate((a.rotate * Math.PI) / 180)
  if (a.flipH) bctx.scale(-1, 1)
  bctx.drawImage(src, -src.width / 2, -src.height / 2)

  // 3. niveaux automatiques
  if (a.autoLevels) {
    const img = bctx.getImageData(0, 0, base.width, base.height)
    autoLevelsData(img.data)
    bctx.putImageData(img, 0, 0)
  }

  // 4. filtres de couleur et réduction du bruit
  const out = canvas(base.width, base.height)
  const octx = out.getContext('2d', { willReadFrequently: true })!
  const f: string[] = []
  if (a.brightness) f.push(`brightness(${100 + a.brightness}%)`)
  if (a.contrast) f.push(`contrast(${100 + a.contrast}%)`)
  if (a.saturation) f.push(`saturate(${100 + a.saturation}%)`)
  if (a.tone === 'bw') f.push('grayscale(100%)')
  if (a.tone === 'sepia') f.push('sepia(85%)')
  // flou proportionnel à la taille : même rendu en aperçu et en pleine résolution
  const unit = Math.max(out.width, out.height) / 1000
  if (a.denoise) f.push(`blur(${((a.denoise / 100) * 1.6 * unit).toFixed(2)}px)`)
  octx.filter = f.join(' ') || 'none'
  octx.drawImage(base, 0, 0)
  octx.filter = 'none'

  // 5. netteté
  if (a.sharpen) {
    const blurred = canvas(out.width, out.height)
    const blctx = blurred.getContext('2d', { willReadFrequently: true })!
    blctx.filter = `blur(${Math.max(0.6, 1.2 * unit).toFixed(2)}px)`
    blctx.drawImage(out, 0, 0)
    const img = octx.getImageData(0, 0, out.width, out.height)
    sharpenData(img.data, blctx.getImageData(0, 0, out.width, out.height).data, (a.sharpen / 100) * 1.5)
    octx.putImageData(img, 0, 0)
  }
  return out
}

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/jpeg', quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), type, quality))
}

/** Redimensionne une image (pour limiter ce qui est envoyé au service en ligne) */
export async function downscaleBlob(blob: Blob, maxSize: number): Promise<Blob> {
  const bmp = await createImageBitmap(blob)
  if (Math.max(bmp.width, bmp.height) <= maxSize) {
    bmp.close()
    return blob
  }
  const s = maxSize / Math.max(bmp.width, bmp.height)
  const c = canvas(bmp.width * s, bmp.height * s)
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return canvasToBlob(c, 'image/jpeg', 0.95)
}
