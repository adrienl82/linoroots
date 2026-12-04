import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { db } from '../db/db'
import type { ID } from '../db/types'
import { TreeIndex } from '../lib/graph'

/** Charge un arbre complet (hors médias) et le maintient à jour en temps réel */
export function useTreeIndex(treeId: ID | undefined): TreeIndex | null | undefined {
  const data = useLiveQuery(async () => {
    if (!treeId) return null
    const tree = await db.trees.get(treeId)
    if (!tree) return null
    const [persons, families, events, places] = await Promise.all([
      db.persons.where('treeId').equals(treeId).toArray(),
      db.families.where('treeId').equals(treeId).toArray(),
      db.events.where('treeId').equals(treeId).toArray(),
      db.places.where('treeId').equals(treeId).toArray(),
    ])
    return { tree, persons, families, events, places }
  }, [treeId])
  return useMemo(() => (data === undefined ? undefined : data === null ? null : new TreeIndex(data)), [data])
}

/** URL objet d'un média (miniature par défaut), libérée automatiquement */
export function useMediaUrl(mediaId: ID | undefined, full = false): string | undefined {
  const blob = useLiveQuery(async () => {
    if (!mediaId) return null
    const m = await db.media.get(mediaId)
    if (!m) return null
    return full ? m.blob : (m.thumb ?? m.blob)
  }, [mediaId, full])
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) {
      setUrl(undefined)
      return
    }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

/** Photo de profil : visage recadré si la personne est identifiée avec une zone, sinon la miniature */
export function useAvatarUrl(personId: ID, photoId: ID | undefined): string | undefined {
  const blob = useLiveQuery(async () => {
    if (!photoId) return null
    const tag = await db.mediaTags.where('personId').equals(personId).filter((t) => t.mediaId === photoId && !!t.faceThumb).first()
    if (tag?.faceThumb) return tag.faceThumb
    const m = await db.media.get(photoId)
    return m ? (m.thumb ?? m.blob) : null
  }, [personId, photoId])
  return useObjectUrl(blob ?? undefined)
}

function useObjectUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) {
      setUrl(undefined)
      return
    }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

/** Valeur persistée dans localStorage (préférences d'affichage) */
export function useStoredState<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw ? (JSON.parse(raw) as T) : initial
    } catch {
      return initial
    }
  })
  const set = (nv: T) => {
    setV(nv)
    localStorage.setItem(key, JSON.stringify(nv))
  }
  return [v, set]
}
