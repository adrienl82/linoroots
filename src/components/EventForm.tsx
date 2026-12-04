import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FAMILY_EVENT_TYPES, PERSON_EVENT_TYPES, type EventType, type ID, type LifeEvent } from '../db/types'
import { deleteEvent, saveEvent } from '../db/repo'
import { useTree } from '../hooks/treeContext'
import { normalizeDateInput } from '../lib/dates'
import { CitationList } from './CitationList'
import { DateInput, dateToInput, PlaceInput } from './inputs'
import { Button, Field, Input, Modal, Select, Textarea } from './ui'
import { askConfirm } from './ConfirmDialog'

export function EventForm({
  ownerType, ownerId, event, defaultType, onClose,
}: { ownerType: LifeEvent['ownerType']; ownerId: ID; event?: LifeEvent; defaultType?: EventType; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const types = ownerType === 'person' ? PERSON_EVENT_TYPES : FAMILY_EVENT_TYPES
  const [type, setType] = useState<EventType>(event?.type ?? defaultType ?? types[0])
  const [customType, setCustomType] = useState(event?.customType ?? '')
  const [date, setDate] = useState(dateToInput(event?.date, t, i18n.language))
  const [place, setPlace] = useState(idx.placeName(event?.placeId))
  const [description, setDescription] = useState(event?.description ?? '')
  const [notes, setNotes] = useState(event?.notes ?? '')

  const save = async () => {
    await saveEvent(idx.data.tree.id, ownerType, ownerId, {
      type, customType, date: normalizeDateInput(date), placeName: place, description, notes,
    }, event?.id)
    onClose()
  }
  const remove = async () => {
    if (event && (await askConfirm({ title: t('confirm.deleteEvent'), message: t('event.confirmDelete'), confirmLabel: t('common.delete'), tone: 'danger' }))) {
      await deleteEvent(event)
      onClose()
    }
  }

  const descLabel = type === 'OCCU' ? t('event.occupation') : type === 'RELI' ? t('event.religion') : t('event.description')

  return (
    <Modal
      open
      onClose={onClose}
      title={event ? t('event.editTitle') : t('event.addTitle')}
      footer={
        <>
          {event && <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}>{t('common.delete')}</Button>}
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Field label={t('event.type')} className={type === 'EVEN' ? '' : 'col-span-2'}>
          {(id) => (
            <Select id={id} value={type} onChange={(e) => setType(e.target.value as EventType)}>
              {types.map((x) => <option key={x} value={x}>{t(`events.${x}`)}</option>)}
            </Select>
          )}
        </Field>
        {type === 'EVEN' && (
          <Field label={t('event.customType')}>{(id) => <Input id={id} value={customType} onChange={(e) => setCustomType(e.target.value)} placeholder={t('event.customTypePlaceholder')} />}</Field>
        )}
        <Field label={t('event.date')}>{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
        <Field label={t('event.place')}>{(id) => <PlaceInput id={id} value={place} onChange={setPlace} />}</Field>
        <Field label={descLabel} className="col-span-2">{(id) => <Input id={id} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
        <Field label={t('person.notes')} className="col-span-2">{(id) => <Textarea id={id} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
        {event && (
          <div className="col-span-2">
            <div className="mb-1 text-sm font-medium text-stone-700">{t('sources.title')}</div>
            <CitationList targetType="event" targetId={event.id} compact />
          </div>
        )}
      </div>
    </Modal>
  )
}
