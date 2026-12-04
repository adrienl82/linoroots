export type ID = string

export type Sex = 'M' | 'F' | 'U'

export interface Tree {
  id: ID
  name: string
  description?: string
  /** Personne affichée par défaut au centre de l'arbre */
  homePersonId?: ID
  /** Identifiant du projet d'origine (ex. _PROJECT_GUID MyHeritage) pour reconnaître un réimport */
  sourceKey?: string
  createdAt: number
  updatedAt: number
}

export interface Person {
  id: ID
  treeId: ID
  givenNames: string
  surname: string
  marriedName?: string
  nickname?: string
  sex: Sex
  /** false = personne vivante (masquée à l'export si demandé) */
  deceased: boolean
  /** Média principal (photo de profil) */
  photoId?: ID
  notes?: string
  /** Identifiant d'origine lors d'un import GEDCOM (@I12@, _UID…) */
  externalId?: string
  createdAt: number
  updatedAt: number
}

export type RelType = 'married' | 'partners' | 'unknown'

export interface Family {
  id: ID
  treeId: ID
  partner1Id?: ID
  partner2Id?: ID
  childIds: ID[]
  relType: RelType
  externalId?: string
  createdAt: number
  updatedAt: number
}

/** Types d'événements = étiquettes GEDCOM, pour un aller-retour sans perte */
export const PERSON_EVENT_TYPES = [
  'BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'OCCU', 'RESI', 'EDUC', 'GRAD',
  'MILI', 'EMIG', 'IMMI', 'NATU', 'CENS', 'RELI', 'RETI', 'WILL', 'EVEN',
] as const
export const FAMILY_EVENT_TYPES = ['MARR', 'ENGA', 'MARC', 'DIV', 'EVEN'] as const
export type EventType = (typeof PERSON_EVENT_TYPES)[number] | (typeof FAMILY_EVENT_TYPES)[number]

export interface LifeEvent {
  id: ID
  treeId: ID
  ownerType: 'person' | 'family'
  ownerId: ID
  type: EventType
  /** Type libre pour EVEN (ex. « Première communion ») */
  customType?: string
  /** Date au format GEDCOM normalisé (ex. « ABT 1850 », « 12 MAR 1890 ») */
  date?: string
  placeId?: ID
  /** Valeur/description (profession pour OCCU, etc.) */
  description?: string
  notes?: string
  createdAt: number
  updatedAt: number
}

export interface Place {
  id: ID
  treeId: ID
  /** Nom hiérarchique complet : « Lyon, Rhône, Auvergne-Rhône-Alpes, France » */
  name: string
  lat?: number
  lng?: number
}

export interface Source {
  id: ID
  treeId: ID
  title: string
  author?: string
  publication?: string
  repository?: string
  url?: string
  notes?: string
  externalId?: string
  createdAt: number
  updatedAt: number
}

export interface Citation {
  id: ID
  treeId: ID
  sourceId: ID
  targetType: 'person' | 'event' | 'family'
  targetId: ID
  page?: string
  /** 0 = non fiable … 3 = preuve directe (QUAY GEDCOM) */
  quality?: 0 | 1 | 2 | 3
  notes?: string
}

export interface Media {
  id: ID
  treeId: ID
  blob: Blob
  thumb?: Blob
  mimeType: string
  fileName: string
  title?: string
  date?: string
  description?: string
  width?: number
  height?: number
  /** Identifiant d'origine (ex. _PHOTO_RIN MyHeritage) : évite de retélécharger au réimport */
  externalId?: string
  /** Adresse d'où le fichier a été téléchargé */
  sourceUrl?: string
  /** Chemin relatif de la copie dans le dossier de stockage choisi */
  localPath?: string
  /** Version améliorée : identifiant de la photo d'origine */
  parentMediaId?: ID
  /** Retouches appliquées (résumé lisible) */
  edit?: string
  /** Version au même cadrage que l'originale (zones de visage réutilisables) */
  sameFraming?: boolean
  createdAt: number
}

/** Identification d'une personne sur un média, avec zone optionnelle (fractions 0–1) */
export interface MediaTag {
  id: ID
  treeId: ID
  mediaId: ID
  personId: ID
  region?: { x: number; y: number; w: number; h: number }
  /** Visage recadré (miniature carrée), utilisé comme avatar */
  faceThumb?: Blob
}
