import { getSetting, setSetting } from '../db/db'
import { downscaleBlob } from './photoEdit'

/**
 * Restauration de visages par CodeFormer (S-Lab, NTU), via son espace public gratuit
 * sur Hugging Face. La photo est envoyée au service : à n'utiliser qu'avec l'accord de l'utilisateur.
 */
export const RESTORE_SPACE = 'sczhou/CodeFormer'
export const RESTORE_SPACE_URL = 'https://huggingface.co/spaces/sczhou/CodeFormer'

export interface RestoreOptions {
  /** 0 = qualité maximale, 1 = ressemblance maximale */
  fidelity: number
  /** Améliore aussi l'arrière-plan (plus lent) */
  background: boolean
  /** Facteur d'agrandissement (1 ou 2) */
  upscale: 1 | 2
}

/** Taille maximale envoyée : limite le temps de calcul et le quota gratuit */
const MAX_SEND = 1600
const TOKEN_KEY = 'hfToken'

export const getHfToken = () => getSetting<string>(TOKEN_KEY)
export const setHfToken = (t: string | undefined) => setSetting(TOKEN_KEY, t?.trim() || undefined)

export class RestoreError extends Error {
  readonly kind: 'quota' | 'unavailable' | 'other'
  /** Délai annoncé par le service avant nouvel essai (« 1:23:45 »), s'il est connu */
  readonly retryIn?: string
  constructor(kind: 'quota' | 'unavailable' | 'other', message: string) {
    super(message)
    this.kind = kind
    const m = message.match(/try again in (\d+:\d{2}:\d{2})/i)
    if (m && m[1] !== '0:00:00') this.retryIn = m[1]
  }
}

/** Pages Hugging Face utiles pour obtenir un jeton gratuit */
export const HF_JOIN_URL = 'https://huggingface.co/join'
export const HF_TOKENS_URL = 'https://huggingface.co/settings/tokens'

export async function restoreFaces(image: Blob, opts: RestoreOptions, signal?: AbortSignal): Promise<Blob> {
  // client chargé à la demande : il n'alourdit pas le reste de l'application
  const { Client, handle_file } = await import('@gradio/client')
  const token = await getHfToken()
  const toSend = await downscaleBlob(image, MAX_SEND)
  let client
  try {
    client = await Client.connect(RESTORE_SPACE, token ? { token: token as `hf_${string}` } : {})
  } catch (e) {
    throw new RestoreError('unavailable', describe(e))
  }
  if (signal?.aborted) throw new DOMException('Annulé', 'AbortError')
  try {
    const r = await client.predict('/inference', {
      image: handle_file(toSend),
      face_align: true,
      background_enhance: opts.background,
      face_upsample: opts.background,
      upscale: opts.upscale,
      codeformer_fidelity: opts.fidelity,
    })
    const out = (r.data as { url?: string }[])[0]
    if (!out?.url) throw new Error('réponse vide')
    const res = await fetch(out.url, { signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.blob()
  } catch (e) {
    const msg = describe(e)
    if (/quota|exceeded|ZeroGPU|too many/i.test(msg)) throw new RestoreError('quota', msg)
    if (/sleeping|paused|runtime error|not found|503|502/i.test(msg)) throw new RestoreError('unavailable', msg)
    throw new RestoreError('other', msg)
  }
}

function describe(e: unknown): string {
  if (e instanceof Error) return e.message
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  return String(e)
}

/**
 * Colorisation d'une photo noir et blanc, via un espace gratuit sur Hugging Face qui tourne
 * sur processeur (pas de quota GPU journalier). La photo est envoyée au service.
 */
export const COLORIZE_SPACE = 'viveknarayan/Image_Colorization'
export const COLORIZE_SPACE_URL = 'https://huggingface.co/spaces/viveknarayan/Image_Colorization'

export async function colorizePhoto(image: Blob, signal?: AbortSignal): Promise<Blob> {
  const { Client, handle_file } = await import('@gradio/client')
  const toSend = await downscaleBlob(image, MAX_SEND)
  let client
  try {
    client = await Client.connect(COLORIZE_SPACE)
  } catch (e) {
    throw new RestoreError('unavailable', describe(e))
  }
  if (signal?.aborted) throw new DOMException('Annulé', 'AbortError')
  try {
    const r = await client.predict('/predict', { original_image: handle_file(toSend) })
    const out = (r.data as { url?: string }[])[0]
    if (!out?.url) throw new Error('réponse vide')
    const res = await fetch(out.url, { signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.blob()
  } catch (e) {
    const msg = describe(e)
    if (/sleeping|paused|runtime error|not found|503|502/i.test(msg)) throw new RestoreError('unavailable', msg)
    throw new RestoreError('other', msg)
  }
}
