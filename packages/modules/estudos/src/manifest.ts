import { defineModule, type LifeEvent } from '@life-rpg/core'
import { z } from 'zod'
import type { LibraryItem } from './item.ts'

export const LIBRARY_ITEM_ADDED = 'library.item.added'
export const LIBRARY_ITEM_REMOVED = 'library.item.removed'

/**
 * Só o id do material. Eventos não podem ser editados nem apagados, então título, link e
 * arquivo ficam na tabela e no bucket. `strictObject` recusa qualquer campo a mais.
 */
const LibraryItemAddedSchema = z.strictObject({ itemId: z.uuid() })

/** `undoes` é o id da entrada desfeita; o núcleo passa a ignorá-la. */
const LibraryItemRemovedSchema = z.strictObject({ itemId: z.uuid(), undoes: z.uuid() })

/** Guardar material não rende XP: Mente vem de estudar (docs/sistema-rpg.md). */
export const estudos = defineModule({
  id: 'estudos',
  version: '1.0.0',
  events: { [LIBRARY_ITEM_ADDED]: LibraryItemAddedSchema, [LIBRARY_ITEM_REMOVED]: LibraryItemRemovedSchema },
  xpRules: [],
})

/** O evento tem o id e a data do próprio material: reenviar o arquivo dá sempre o mesmo evento. */
export const addedEvent = (item: LibraryItem): LifeEvent => ({
  id: item.id,
  module: estudos.id,
  type: LIBRARY_ITEM_ADDED,
  occurredAt: new Date(item.createdAt).toISOString(),
  payload: { itemId: item.id },
  source: 'manual',
})

export const removedEvent = (item: LibraryItem, now: Date): LifeEvent => ({
  id: undoId(item.id),
  module: estudos.id,
  type: LIBRARY_ITEM_REMOVED,
  occurredAt: now.toISOString(),
  payload: { itemId: item.id, undoes: item.id },
  source: 'manual',
})

/** Derivado do id do material (UUID v8): excluir nos dois aparelhos gera um evento só. */
function undoId(id: string): string {
  const flipped = (~parseInt(id.slice(-8), 16) >>> 0).toString(16).padStart(8, '0')
  return `${id.slice(0, 14)}8${id.slice(15, -8)}${flipped}`
}
