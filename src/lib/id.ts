import type { ID } from '../db/types'

export const newId = (): ID => crypto.randomUUID()
