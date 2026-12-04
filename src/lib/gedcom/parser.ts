export interface GedNode {
  level: number
  xref?: string
  tag: string
  value: string
  children: GedNode[]
}

const LINE_RE = /^\s*(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?: (.*))?$/

/** Décode un fichier GEDCOM : BOM UTF-8/UTF-16, sinon UTF-8 strict, sinon Windows-1252 */
export function decodeGedcom(buf: ArrayBuffer): { text: string; encoding: string } {
  const bytes = new Uint8Array(buf)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'UTF-16LE' }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'UTF-16BE' }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' }
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'Windows-1252' }
  }
}

/** Analyse le texte GEDCOM en arbre de nœuds (enregistrements de niveau 0). CONC/CONT sont fusionnés. */
export function parseGedcom(text: string): { records: GedNode[]; errors: string[] } {
  const records: GedNode[] = []
  const errors: string[] = []
  const stack: GedNode[] = []
  const lines = text.replace(/^﻿/, '').split(/\r\n|\r|\n/)
  lines.forEach((line, i) => {
    if (!line.trim()) return
    const m = line.match(LINE_RE)
    if (!m) {
      errors.push(`Ligne ${i + 1} illisible : ${line.slice(0, 80)}`)
      return
    }
    const level = +m[1]
    const node: GedNode = { level, xref: m[2], tag: m[3].toUpperCase(), value: m[4] ?? '', children: [] }
    if (node.tag === 'CONC' || node.tag === 'CONT') {
      const parent = stack[level - 1]
      if (parent) parent.value += (node.tag === 'CONT' ? '\n' : '') + node.value
      return
    }
    while (stack.length > level) stack.pop()
    if (level === 0) records.push(node)
    else {
      const parent = stack[level - 1]
      if (!parent) {
        errors.push(`Ligne ${i + 1} : niveau ${level} sans parent`)
        return
      }
      parent.children.push(node)
    }
    stack[level] = node
    stack.length = level + 1
  })
  return { records, errors }
}

export function child(n: GedNode, tag: string): GedNode | undefined {
  return n.children.find((c) => c.tag === tag)
}

export function childValue(n: GedNode, tag: string): string | undefined {
  const v = child(n, tag)?.value.trim()
  return v || undefined
}

export function childrenOf(n: GedNode, tag: string): GedNode[] {
  return n.children.filter((c) => c.tag === tag)
}
