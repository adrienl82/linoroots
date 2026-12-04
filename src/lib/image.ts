/** Génère une miniature JPEG (max 320 px) et renvoie les dimensions d'origine */
export async function makeThumbnail(file: Blob, max = 320): Promise<{ thumb: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * scale))
  const h = Math.max(1, Math.round(bmp.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bmp, 0, 0, w, h)
  const thumb = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', 0.85),
  )
  const out = { thumb, width: bmp.width, height: bmp.height }
  bmp.close()
  return out
}

/** Recadre une zone d'image (fractions 0–1) en miniature carrée, pour les visages identifiés */
export async function cropRegion(
  file: Blob, region: { x: number; y: number; w: number; h: number }, size = 200,
): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const sx = region.x * bmp.width, sy = region.y * bmp.height
  const sw = region.w * bmp.width, sh = region.h * bmp.height
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const side = Math.max(sw, sh)
  ctx.drawImage(bmp, sx + sw / 2 - side / 2, sy + sh / 2 - side / 2, side, side, 0, 0, size, size)
  bmp.close()
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', 0.9),
  )
}
