import { DEFAULT_TIME_ZONE, defineModule, localDay, undoneId, type LifeEvent } from '@life-rpg/core'
import { z } from 'zod'
import { INTERACTION_KINDS, type Interaction, type InteractionKind } from './interaction.ts'

export const PERSON_INTERACTION = 'person.interaction'
export const PERSON_INTERACTION_UNDONE = 'person.interaction-undone'
export const INTERACTION_XP = 10

/**
 * Só referências: eventos não podem ser apagados, então nome, notas e tipo da interação ficam
 * nas tabelas do módulo. `strictObject` recusa qualquer campo a mais.
 */
const PersonInteractionSchema = z.strictObject({ personId: z.uuid() })
/** `undoes` é o id da interação desfeita; o núcleo passa a ignorá-la. */
const PersonInteractionUndoneSchema = z.strictObject({ personId: z.uuid(), undoes: z.uuid() })

export const pessoas = defineModule({
  id: 'pessoas',
  version: '1.0.0',
  events: {
    [PERSON_INTERACTION]: PersonInteractionSchema,
    [PERSON_INTERACTION_UNDONE]: PersonInteractionUndoneSchema,
  },
  xpRules: [
    { id: 'interacao', on: PERSON_INTERACTION, attribute: 'vinculos', dailyCap: 50, xp: () => INTERACTION_XP },
  ],
})

export const dayOf = (iso: string) => localDay(iso, DEFAULT_TIME_ZONE)
export const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000

/**
 * Id derivado da pessoa, do tipo e do dia (UUID v8): repetir o toque, ou registrar em dois
 * aparelhos sem internet, gera o mesmo id, e o banco ignora a repetição.
 *
 * Nos últimos 32 bits, o dia ocupa os 17 de baixo, o tipo os 3 seguintes, a tentativa (quantas
 * vezes já foi desfeita no dia) mais 11, e o último distingue a interação do evento que a desfaz.
 */
export function interactionId(personId: string, kind: InteractionKind, day: string, attempt = 0): string {
  return shiftId(personId, dayNumber(day) + INTERACTION_KINDS.indexOf(kind) * 2 ** 17 + attempt * 2 ** 20)
}

function shiftId(id: string, offset: number): string {
  const [a = '', b = '', c = '', d = '', e = ''] = id.toLowerCase().split('-')
  const mixed = (parseInt(e.slice(4), 16) ^ offset) >>> 0
  return [a, b, `8${c.slice(1)}`, d, e.slice(0, 4) + mixed.toString(16).padStart(8, '0')].join('-')
}

/** Registra uma interação de agora. `events` é o histórico completo, com as desfeitas. */
export function interact(
  personId: string,
  kind: InteractionKind,
  now: Date,
  events: readonly LifeEvent[],
): { item: Interaction; events: LifeEvent[] } {
  const occurredAt = now.toISOString()
  const undone = new Set(events.map(undoneId))
  let attempt = 0
  while (undone.has(interactionId(personId, kind, dayOf(occurredAt), attempt))) attempt++
  const id = interactionId(personId, kind, dayOf(occurredAt), attempt)
  return {
    item: { id, personId, kind, occurredAt },
    events: [{ id, module: pessoas.id, type: PERSON_INTERACTION, occurredAt, payload: { personId }, source: 'manual' }],
  }
}

/** Desfaz uma interação registrada por engano. Refazer o pedido gera o mesmo id. */
export function undoInteraction(personId: string, id: string, now: Date): LifeEvent {
  return {
    id: shiftId(id, 2 ** 31),
    module: pessoas.id,
    type: PERSON_INTERACTION_UNDONE,
    occurredAt: now.toISOString(),
    payload: { personId, undoes: id },
    source: 'manual',
  }
}
