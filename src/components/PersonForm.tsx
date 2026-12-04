import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ID, Person, Sex } from '../db/types'
import { addRelative, createPerson, linkRelative, NEW_UNION, updatePerson, type PersonInput, type RelativeKind } from '../db/repo'
import { useTree } from '../hooks/treeContext'
import { normalizeDateInput, type Translate } from '../lib/dates'
import { fullName, type TreeIndex } from '../lib/graph'
import { DateInput, dateToInput, PersonPicker, PlaceInput } from './inputs'
import { Button, Field, Input, Modal, Select, Tabs, Textarea } from './ui'

export type PersonFormMode =
  | { type: 'create' }
  | { type: 'edit'; person: Person }
  | { type: 'relative'; anchor: Person; kind: RelativeKind; familyId?: ID }

interface FormState {
  givenNames: string
  surname: string
  sex: Sex
  deceased: boolean
  marriedName: string
  nickname: string
  birthDate: string
  birthPlace: string
  deathDate: string
  deathPlace: string
  notes: string
}

/** Valeurs par défaut intelligentes : sexe selon le lien, nom de famille hérité */
function initialState(mode: PersonFormMode, idx: TreeIndex, t: Translate, lang: string): FormState {
  const blank: FormState = {
    givenNames: '', surname: '', sex: 'U', deceased: false, marriedName: '', nickname: '',
    birthDate: '', birthPlace: '', deathDate: '', deathPlace: '', notes: '',
  }
  if (mode.type === 'edit') {
    const p = mode.person
    const b = idx.birth(p.id), d = idx.firstEvent(p.id, ['DEAT'])
    return {
      givenNames: p.givenNames, surname: p.surname, sex: p.sex, deceased: p.deceased,
      marriedName: p.marriedName ?? '', nickname: p.nickname ?? '',
      birthDate: b?.type === 'BIRT' ? dateToInput(b.date, t, lang) : '',
      birthPlace: b?.type === 'BIRT' ? idx.placeName(b.placeId) : '',
      deathDate: dateToInput(d?.date, t, lang), deathPlace: idx.placeName(d?.placeId),
      notes: p.notes ?? '',
    }
  }
  if (mode.type === 'relative') {
    const a = mode.anchor
    switch (mode.kind) {
      case 'father': return { ...blank, sex: 'M', surname: a.surname, deceased: false }
      case 'mother': return { ...blank, sex: 'F' }
      case 'spouse': return { ...blank, sex: a.sex === 'M' ? 'F' : a.sex === 'F' ? 'M' : 'U' }
      case 'child': {
        // nom du père par défaut
        let surname = a.sex === 'M' ? a.surname : ''
        if (a.sex === 'F') {
          const fam = mode.familyId ? idx.families.get(mode.familyId) : idx.spouses(a.id)[0]?.family
          const other = idx.person(fam?.partner1Id === a.id ? fam?.partner2Id : fam?.partner1Id)
          surname = other?.sex === 'M' ? other.surname : a.surname
        }
        return { ...blank, surname }
      }
      case 'sibling': return { ...blank, surname: a.surname }
      default: return blank
    }
  }
  return blank
}

export function PersonForm({ mode, onClose, onSaved }: { mode: PersonFormMode; onClose: () => void; onSaved?: (p: Person) => void }) {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const [s, setS] = useState<FormState>(() => initialState(mode, idx, t, i18n.language))
  const [tab, setTab] = useState<'new' | 'existing'>('new')
  const [existingId, setExistingId] = useState<ID>()
  const [saving, setSaving] = useState(false)
  // ajout d'un enfant : choix de l'union (l'autre parent)
  const unions = mode.type === 'relative' && mode.kind === 'child' ? idx.spouses(mode.anchor.id) : []
  const [familyId, setFamilyId] = useState<string | undefined>(
    mode.type === 'relative' ? mode.familyId ?? unions.find((u) => u.spouse)?.family.id ?? unions[0]?.family.id : undefined,
  )
  const hasUnknownUnion = unions.some((u) => !u.spouse)
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setS((x) => ({ ...x, [k]: v }))

  const title = mode.type === 'edit'
    ? t('person.editTitle', { name: fullName(mode.person) })
    : mode.type === 'relative'
      ? t(`relative.add.${mode.kind}`, { name: fullName(mode.anchor) })
      : t('person.addTitle')

  const save = async () => {
    setSaving(true)
    try {
      if (mode.type === 'relative' && tab === 'existing') {
        const other = idx.person(existingId)
        if (!other) return
        await linkRelative(mode.anchor, mode.kind, other, familyId)
        onSaved?.(other)
        onClose()
        return
      }
      const input: PersonInput = {
        givenNames: s.givenNames, surname: s.surname, sex: s.sex,
        deceased: s.deceased || !!s.deathDate.trim() || !!s.deathPlace.trim(),
        marriedName: s.marriedName, nickname: s.nickname, notes: s.notes.trim() || undefined,
        birthDate: normalizeDateInput(s.birthDate), birthPlace: s.birthPlace,
        deathDate: normalizeDateInput(s.deathDate), deathPlace: s.deathPlace,
      }
      let p: Person
      if (mode.type === 'edit') {
        await updatePerson(mode.person, input)
        p = mode.person
      } else if (mode.type === 'relative') {
        p = await addRelative(mode.anchor, mode.kind, input, familyId)
      } else {
        p = await createPerson(idx.data.tree.id, input)
      }
      onSaved?.(p)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const canSave = tab === 'existing' ? !!existingId : !!(s.givenNames.trim() || s.surname.trim())
  const exclude = mode.type === 'relative' ? [mode.anchor.id] : []

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save} disabled={!canSave || saving}>{t('common.save')}</Button>
        </>
      }
    >
      {unions.length > 0 && (
        <Field label={t('relative.otherParent')} className="mb-4">
          {(id) => (
            <Select id={id} value={familyId ?? NEW_UNION} onChange={(e) => setFamilyId(e.target.value)}>
              {unions.map((u) => (
                <option key={u.family.id} value={u.family.id}>
                  {u.spouse ? fullName(u.spouse) || t('person.unnamed') : t('relative.unknownOtherParent')}
                </option>
              ))}
              {!hasUnknownUnion && <option value={NEW_UNION}>{t('relative.unknownOtherParent')}</option>}
            </Select>
          )}
        </Field>
      )}
      {mode.type === 'relative' && (
        <div className="mb-4">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[{ id: 'new', label: t('relative.newPerson') }, { id: 'existing', label: t('relative.existingPerson') }]}
          />
        </div>
      )}
      {tab === 'existing' ? (
        <div className="space-y-2">
          <p className="text-sm text-stone-600">{t('relative.existingHint')}</p>
          <PersonPicker value={existingId} onChange={setExistingId} exclude={exclude} autoFocus />
        </div>
      ) : (
        <form className="grid grid-cols-2 gap-x-4 gap-y-3" onSubmit={(e) => { e.preventDefault(); if (canSave) save() }}>
          <Field label={t('person.givenNames')}>{(id) => <Input id={id} value={s.givenNames} onChange={(e) => set('givenNames', e.target.value)} autoFocus />}</Field>
          <Field label={t('person.surname')}>{(id) => <Input id={id} value={s.surname} onChange={(e) => set('surname', e.target.value)} />}</Field>
          <div className="col-span-2 flex flex-wrap items-center gap-4">
            <div className="flex overflow-hidden rounded-lg border border-stone-300" role="radiogroup" aria-label={t('person.sex')}>
              {(['M', 'F', 'U'] as Sex[]).map((x) => (
                <button
                  key={x}
                  type="button"
                  role="radio"
                  aria-checked={s.sex === x}
                  onClick={() => set('sex', x)}
                  className={`cursor-pointer px-3 py-1.5 text-sm ${s.sex === x ? (x === 'M' ? 'bg-male-500 text-white' : x === 'F' ? 'bg-female-500 text-white' : 'bg-stone-600 text-stone-50') : 'bg-surface text-stone-600 hover:bg-stone-50'}`}
                >
                  {t(`sex.${x}`)}
                </button>
              ))}
            </div>
            <div className="flex overflow-hidden rounded-lg border border-stone-300" role="radiogroup">
              {[false, true].map((dead) => (
                <button
                  key={String(dead)}
                  type="button"
                  role="radio"
                  aria-checked={s.deceased === dead}
                  onClick={() => set('deceased', dead)}
                  className={`cursor-pointer px-3 py-1.5 text-sm ${s.deceased === dead ? 'bg-stone-700 text-stone-50' : 'bg-surface text-stone-600 hover:bg-stone-50'}`}
                >
                  {dead ? t('person.deceased') : t('person.living')}
                </button>
              ))}
            </div>
          </div>
          {(mode.type !== 'edit' || idx.birth(mode.person.id)?.type !== 'CHR') && (
            <>
              <Field label={t('person.birthDate')}>{(id) => <DateInput id={id} value={s.birthDate} onChange={(v) => set('birthDate', v)} />}</Field>
              <Field label={t('person.birthPlace')}>{(id) => <PlaceInput id={id} value={s.birthPlace} onChange={(v) => set('birthPlace', v)} />}</Field>
            </>
          )}
          {s.deceased && (
            <>
              <Field label={t('person.deathDate')}>{(id) => <DateInput id={id} value={s.deathDate} onChange={(v) => set('deathDate', v)} />}</Field>
              <Field label={t('person.deathPlace')}>{(id) => <PlaceInput id={id} value={s.deathPlace} onChange={(v) => set('deathPlace', v)} />}</Field>
            </>
          )}
          <details className="col-span-2" open={!!(s.marriedName || s.nickname || s.notes)}>
            <summary className="cursor-pointer text-sm font-medium text-brand-700">{t('person.moreFields')}</summary>
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
              <Field label={t('person.marriedName')}>{(id) => <Input id={id} value={s.marriedName} onChange={(e) => set('marriedName', e.target.value)} />}</Field>
              <Field label={t('person.nickname')}>{(id) => <Input id={id} value={s.nickname} onChange={(e) => set('nickname', e.target.value)} />}</Field>
              <Field label={t('person.notes')} className="col-span-2">{(id) => <Textarea id={id} value={s.notes} onChange={(e) => set('notes', e.target.value)} />}</Field>
            </div>
          </details>
          <button type="submit" className="hidden" />
        </form>
      )}
    </Modal>
  )
}
