import { BookPlus, Check, ExternalLink, Globe, Loader2, Search, UserCheck } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Person } from '../db/types'
import { useTree } from '../hooks/treeContext'
import { useStoredState } from '../hooks/useTreeData'
import { formatDate } from '../lib/dates'
import { applyChanges, citeRecord, proposeChanges } from '../lib/externalApply'
import {
  compatibility, criteriaFor, ProxyUnavailableError, SEARCH_SITES, searchMatchId, searchWikiTree,
  type ExternalRecord, type SearchCriteria,
} from '../lib/externalSearch'
import { Badge, Button, Card, Field, Input } from './ui'
import { askConfirm } from './ConfirmDialog'

type Provider = ExternalRecord['provider']
type ProviderState = { status: 'idle' | 'loading' | 'done' | 'error' | 'unavailable'; results: ExternalRecord[]; error?: string }

const PROVIDERS: { id: Provider; run: (c: SearchCriteria, s?: AbortSignal) => Promise<ExternalRecord[]> }[] = [
  { id: 'matchid', run: searchMatchId },
  { id: 'wikitree', run: searchWikiTree },
]

function Result({ person, criteria, r }: { person: Person; criteria: SearchCriteria; r: ExternalRecord }) {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const [cited, setCited] = useState(false)
  const [applied, setApplied] = useState(false)
  const comp = compatibility(criteria, r)
  const changes = proposeChanges(idx, person.id, r)
  const line = (sym: string, d: ExternalRecord['birth']) => {
    const txt = [formatDate(d.date, t, i18n.language), d.place].filter(Boolean).join(', ')
    return txt ? `${sym} ${txt}` : null
  }
  const pageText = [line('°', r.birth), line('†', r.death), r.reference].filter(Boolean).join(' — ')
  return (
    <li className="rounded-xl border border-stone-200 bg-surface p-3">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{[r.given, r.surname].filter(Boolean).join(' ')}</div>
          {[line('°', r.birth), line('†', r.death)].filter(Boolean).map((l) => <div key={l} className="text-sm text-stone-600">{l}</div>)}
          {r.reference && <div className="text-xs text-stone-400">{r.reference}</div>}
        </div>
        <Badge tone={comp.level === 'high' ? 'green' : comp.level === 'medium' ? 'amber' : 'stone'}>{t(`search.level.${comp.level}`)}</Badge>
      </div>
      {comp.conflicts.length > 0 && (
        <div className="mt-1 text-xs text-amber-700">{comp.conflicts.map((c) => t(`search.conflicts.${c}`)).join(' · ')}</div>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <a href={r.url} target="_blank" rel="noreferrer"><Button size="sm" icon={<ExternalLink size={14} />}>{t('search.view')}</Button></a>
        <Button size="sm" icon={cited ? <Check size={14} /> : <BookPlus size={14} />} disabled={cited}
          onClick={async () => { await citeRecord(idx.data.tree.id, person.id, r, pageText); setCited(true) }}>
          {cited ? t('search.cited') : t('search.cite')}
        </Button>
        {changes.length > 0 && !applied && (
          <Button size="sm" variant="primary" icon={<UserCheck size={14} />}
            onClick={async () => {
              const list = changes.map((c) => `• ${t(`events.${c.type}`)} — ${t(`search.field.${c.field}`)} : ${c.field === 'date' ? formatDate(c.value, t, i18n.language) : c.value}`).join('\n')
              if (!(await askConfirm({ title: t('confirm.completeProfile'), message: t('search.confirmApply', { list }), confirmLabel: t('confirm.complete') }))) return
              await applyChanges(idx, person.id, changes)
              await citeRecord(idx.data.tree.id, person.id, r, pageText)
              setApplied(true)
              setCited(true)
            }}>
            {t('search.apply', { count: changes.length })}
          </Button>
        )}
        {applied && <span className="self-center text-sm text-brand-700">✓ {t('search.applied')}</span>}
      </div>
    </li>
  )
}

/** Recherche de la personne dans d'autres bases de généalogie */
export function ExternalSearch({ person }: { person: Person }) {
  const { t } = useTranslation()
  const idx = useTree()
  const [c, setC] = useState<SearchCriteria>(() => criteriaFor(idx, person.id))
  const [state, setState] = useState<Record<Provider, ProviderState>>({
    matchid: { status: 'idle', results: [] }, wikitree: { status: 'idle', results: [] },
  })
  const abort = useRef<AbortController>(undefined)
  const [showAll, setShowAll] = useState<Partial<Record<Provider, boolean>>>({})
  // sites décochés (mémorisés) : exclus de « Rechercher partout »
  const [excluded, setExcluded] = useStoredState<string[]>('search.excludedSites', [])
  const [blocked, setBlocked] = useState(0)
  const chosenSites = SEARCH_SITES.filter((s) => !excluded.includes(s.id))

  /** Ouvre un onglet par site coché ; les onglets doivent être ouverts pendant le clic */
  const openSites = () => {
    let refused = 0
    for (const s of chosenSites) {
      // sans « noopener » pour savoir si l'onglet a été bloqué ; on coupe ensuite le lien avec la page
      const w = window.open(s.url(c), '_blank')
      if (w) w.opener = null
      else refused++
    }
    setBlocked(refused)
  }
  const set = <K extends keyof SearchCriteria>(k: K, v: SearchCriteria[K]) => setC((x) => ({ ...x, [k]: v }))
  const year = (v: string) => (/^\d{3,4}$/.test(v.trim()) ? +v.trim() : undefined)

  const run = () => {
    abort.current?.abort()
    abort.current = new AbortController()
    const signal = abort.current.signal
    for (const p of PROVIDERS) {
      setState((s) => ({ ...s, [p.id]: { status: 'loading', results: [] } }))
      p.run(c, signal)
        .then((results) => {
          results.sort((a, b) => compatibility(c, b).score - compatibility(c, a).score)
          setState((s) => ({ ...s, [p.id]: { status: 'done', results } }))
        })
        .catch((e) => {
          if ((e as Error).name === 'AbortError') return
          const unavailable = e instanceof ProxyUnavailableError
          setState((s) => ({ ...s, [p.id]: { status: unavailable ? 'unavailable' : 'error', results: [], error: (e as Error).message } }))
        })
    }
  }

  // le fichier INSEE ne couvre que les décès en France depuis 1970
  const inseeRelevant = !(c.deathYear && c.deathYear < 1970) && !(c.birthYear && c.birthYear < 1870)

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <h2 className="mb-1 font-semibold">{t('search.criteria')}</h2>
        <p className="mb-3 text-sm text-stone-500">{t('search.criteriaHint')}</p>
        <form className="grid grid-cols-2 gap-3 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); run() }}>
          <Field label={t('person.givenNames')}>{(id) => <Input id={id} value={c.given} onChange={(e) => set('given', e.target.value)} />}</Field>
          <Field label={t('person.surname')}>{(id) => <Input id={id} value={c.surname} onChange={(e) => set('surname', e.target.value)} />}</Field>
          <Field label={t('search.birthYear')}>{(id) => <Input id={id} inputMode="numeric" value={c.birthYear ?? ''} onChange={(e) => set('birthYear', year(e.target.value))} />}</Field>
          <Field label={t('search.deathYear')}>{(id) => <Input id={id} inputMode="numeric" value={c.deathYear ?? ''} onChange={(e) => set('deathYear', year(e.target.value))} />}</Field>
          <Field label={t('search.birthPlace')}>{(id) => <Input id={id} value={c.birthPlace ?? ''} onChange={(e) => set('birthPlace', e.target.value || undefined)} />}</Field>
          <div className="col-span-2 flex items-center gap-3 sm:col-span-5">
            <Button variant="primary" icon={<Globe size={16} />} disabled={!c.surname.trim()} onClick={() => { openSites(); run() }}>
              {t('search.runEverywhere', { count: chosenSites.length })}
            </Button>
            <Button type="submit" icon={<Search size={16} />} disabled={!c.surname.trim()}>{t('search.run')}</Button>
            <span className="text-xs text-stone-500">{t('search.privacy')}</span>
          </div>
          {blocked > 0 && (
            <div className="col-span-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 sm:col-span-5">
              {t('search.popupsBlocked', { count: blocked })}
            </div>
          )}
        </form>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        {PROVIDERS.map(({ id }) => {
          const s = state[id]
          return (
            <Card key={id} className="p-4">
              <h3 className="font-semibold">{t(`search.providers.${id}.name`)}</h3>
              <p className="mb-3 text-xs text-stone-500">{t(`search.providers.${id}.desc`)}</p>
              {id === 'matchid' && !inseeRelevant && <p className="mb-2 text-xs text-amber-700">{t('search.inseeOutOfRange')}</p>}
              {s.status === 'idle' && <p className="text-sm text-stone-400">{t('search.idle')}</p>}
              {s.status === 'loading' && <p className="flex items-center gap-2 text-sm text-stone-500"><Loader2 size={16} className="animate-spin" />{t('common.loading')}</p>}
              {s.status === 'unavailable' && <p className="text-sm text-amber-800">{t('search.unavailable')}</p>}
              {s.status === 'error' && <p className="text-sm text-red-700">{t('search.error', { message: s.error })}</p>}
              {s.status === 'done' && s.results.length === 0 && <p className="text-sm text-stone-500">{t('search.noResults')}</p>}
              {s.status === 'done' && s.results.length > 0 && (() => {
                // les résultats peu probables sont repliés pour ne pas noyer les bons
                const likely = s.results.filter((r) => compatibility(c, r).level !== 'low')
                const unlikely = s.results.length - likely.length
                const shown = showAll[id] ? s.results : likely
                return (
                  <>
                    {likely.length === 0 && !showAll[id] && <p className="mb-2 text-sm text-stone-500">{t('search.noLikely')}</p>}
                    <ul className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
                      {shown.map((r) => <Result key={r.provider + r.id} person={person} criteria={c} r={r} />)}
                    </ul>
                    {unlikely > 0 && (
                      <button type="button" className="mt-2 cursor-pointer text-sm text-brand-700 hover:underline" onClick={() => setShowAll((x) => ({ ...x, [id]: !x[id] }))}>
                        {showAll[id] ? t('search.hideUnlikely') : t('search.showUnlikely', { count: unlikely })}
                      </button>
                    )}
                  </>
                )
              })()}
            </Card>
          )
        })}
      </div>

      <Card className="p-5">
        <h2 className="mb-1 font-semibold">{t('search.otherSites')}</h2>
        <p className="mb-3 text-sm text-stone-500">{t('search.otherSitesHint')}</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {SEARCH_SITES.map((site) => (
            <div key={site.id} className="group flex items-start gap-2 rounded-xl border border-stone-200 bg-surface p-3 hover:border-brand-400">
              <input
                type="checkbox"
                checked={!excluded.includes(site.id)}
                onChange={(e) => setExcluded(e.target.checked ? excluded.filter((x) => x !== site.id) : [...excluded, site.id])}
                className="mt-1 accent-brand-600"
                aria-label={t('search.includeSite', { name: site.name })}
                title={t('search.includeSite', { name: site.name })}
              />
              <a href={site.url(c)} target="_blank" rel="noreferrer" className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-sm font-medium group-hover:text-brand-700">{site.name}<ExternalLink size={12} className="text-stone-400" /></span>
                <span className="block text-xs text-stone-500">{t(`search.sites.${site.id}`)}</span>
              </a>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}
