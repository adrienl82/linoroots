/**
 * Détection de visages dans le navigateur (MediaPipe, modèles BlazeFace embarqués dans l'application) :
 * aucune photo n'est envoyée. Sert à proposer des cadres à identifier sur les photos.
 */
export interface FaceBox { x: number; y: number; w: number; h: number; score: number } // fractions 0–1

type Detector = { detect: (img: ImageBitmap | HTMLCanvasElement) => { detections: { boundingBox?: { originX: number; originY: number; width: number; height: number }; categories: { score: number }[] }[] } }

const base = () => new URL('./', document.baseURI).href
let detectors: Promise<{ full?: Detector; short: Detector }> | undefined

async function loadDetectors() {
  const { FilesetResolver, FaceDetector } = await import('@mediapipe/tasks-vision')
  const fileset = await FilesetResolver.forVisionTasks(base() + 'mediapipe')
  const make = (model: string) => FaceDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: `${base()}models/${model}.tflite`, delegate: 'CPU' },
    runningMode: 'IMAGE',
    minDetectionConfidence: 0.45,
  }) as Promise<unknown> as Promise<Detector>
  const short = await make('blaze_face_short_range')
  // le modèle longue portée n'est pas pris en charge par toutes les versions : facultatif
  const full = await make('blaze_face_full_range').catch(() => undefined)
  return { full, short }
}

function iou(a: FaceBox, b: FaceBox): number {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
  return inter / (a.w * a.h + b.w * b.h - inter || 1)
}

/** Fusionne les détections qui se recouvrent (garde la plus sûre) */
export function mergeBoxes(boxes: FaceBox[], threshold = 0.3): FaceBox[] {
  const out: FaceBox[] = []
  for (const b of [...boxes].sort((p, q) => q.score - p.score)) {
    if (!out.some((o) => iou(o, b) > threshold)) out.push(b)
  }
  return out
}

/** Élargit un cadre de visage (BlazeFace est serré) pour un recadrage plus naturel */
function widen(b: FaceBox, k = 0.35): FaceBox {
  const dx = b.w * k / 2, dy = b.h * k / 2
  const x = Math.max(0, b.x - dx), y = Math.max(0, b.y - dy * 1.4)
  return { x, y, w: Math.min(1 - x, b.w + 2 * dx), h: Math.min(1 - y, b.h + dy * 2.4), score: b.score }
}

function run(det: Detector, img: ImageBitmap | HTMLCanvasElement, W: number, H: number, offX = 0, offY = 0, sw = W, sh = H): FaceBox[] {
  const r = det.detect(img)
  return r.detections.filter((d) => d.boundingBox).map((d) => {
    const bb = d.boundingBox!
    // coordonnées dans l'image découpée → fractions de l'image entière
    const sx = sw / img.width, sy = sh / img.height
    return { x: (offX + bb.originX * sx) / W, y: (offY + bb.originY * sy) / H, w: (bb.width * sx) / W, h: (bb.height * sy) / H, score: d.categories[0]?.score ?? 0 }
  })
}

/** Découpe une zone de l'image dans un canvas (limité à 1024 px de côté) */
function tile(bmp: ImageBitmap, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  const s = Math.min(1, 1024 / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * s)
  c.height = Math.round(h * s)
  c.getContext('2d')!.drawImage(bmp, x, y, w, h, 0, 0, c.width, c.height)
  return c
}

/** Détecte les visages d'une photo ; renvoie des cadres en fractions de l'image */
export async function detectFaces(blob: Blob): Promise<FaceBox[]> {
  detectors ??= loadDetectors()
  const { full, short } = await detectors
  const bmp = await createImageBitmap(blob)
  try {
    const W = bmp.width, H = bmp.height
    const boxes: FaceBox[] = []
    const whole = tile(bmp, 0, 0, W, H)
    if (full) boxes.push(...run(full, whole, W, H, 0, 0, W, H))
    boxes.push(...run(short, whole, W, H, 0, 0, W, H))
    // petits visages (photos de groupe) : le modèle courte portée sur 3×3 tuiles qui se chevauchent
    const n = 3, tw = W / 2, th = H / 2
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const x = (i * (W - tw)) / (n - 1), y = (j * (H - th)) / (n - 1)
        boxes.push(...run(short, tile(bmp, x, y, tw, th), W, H, x, y, tw, th))
      }
    }
    return mergeBoxes(boxes).filter((b) => b.w > 0.01 && b.h > 0.01).map((b) => widen(b))
  } finally {
    bmp.close()
  }
}
