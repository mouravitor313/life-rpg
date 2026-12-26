import { z } from 'zod'

/** A ordem entra no id da interação: acrescente no fim, sem reordenar. Cabem 8. */
export const INTERACTION_KINDS = ['encontro', 'ligacao', 'mensagem'] as const
export type InteractionKind = (typeof INTERACTION_KINDS)[number]

export const KIND_LABELS: Record<InteractionKind, string> = {
  encontro: 'Encontro',
  ligacao: 'Ligação',
  mensagem: 'Mensagem',
}

/**
 * Detalhe de uma interação, com o mesmo id do evento `person.interaction`. O tipo fica aqui,
 * e não no evento, porque o payload só leva referências.
 */
export const InteractionSchema = z.object({
  id: z.uuid(),
  personId: z.uuid(),
  kind: z.enum(INTERACTION_KINDS),
  occurredAt: z.iso.datetime({ offset: true }),
})
export type Interaction = z.infer<typeof InteractionSchema>

interface InteractionRow {
  id: string
  person_id: string
  kind: InteractionKind
  occurred_at: string
}

export const interactionsTable = {
  table: 'pessoas_interactions',
  columns: 'id, person_id, kind, occurred_at',
  toRow: (i: Interaction): InteractionRow => ({
    id: i.id,
    person_id: i.personId,
    kind: i.kind,
    occurred_at: i.occurredAt,
  }),
  fromRow: (r: InteractionRow): Interaction =>
    InteractionSchema.parse({ id: r.id, personId: r.person_id, kind: r.kind, occurredAt: r.occurred_at }),
}
