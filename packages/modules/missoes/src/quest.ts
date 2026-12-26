import { ATTRIBUTES, type Attribute, type QuestKind } from '@life-rpg/core'
import { z } from 'zod'

export const QUEST_KINDS = ['principal', 'secundaria', 'diaria', 'contato'] as const satisfies readonly QuestKind[]
export const KIND_LABELS: Record<QuestKind, string> = {
  principal: 'Principal',
  secundaria: 'Secundária',
  diaria: 'Diária',
  contato: 'Contato',
}
/** O que se cria à mão. Diárias e de contato serão geradas por outros módulos. */
export const MANUAL_KINDS = ['principal', 'secundaria'] as const satisfies readonly QuestKind[]

export const TITLE_MAX = 200
export const TARGET_MAX = 999

const instant = z.iso.datetime({ offset: true })
const title = (empty: string) =>
  z.string().trim().min(1, empty).max(TITLE_MAX, `O título pode ter até ${TITLE_MAX} caracteres.`)

export const ObjectiveSchema = z.object({
  id: z.uuid(),
  title: title('Todo objetivo precisa de um título.'),
  optional: z.boolean(),
  /** Tipo de evento que conta. Nulo = marcado à mão. */
  eventType: z.string().nullable(),
  target: z.number().int('Use um número inteiro de vezes.').min(1, 'O objetivo precisa de pelo menos 1 vez.')
    .max(TARGET_MAX, `O objetivo pode pedir até ${TARGET_MAX} vezes.`),
  /** Campos do payload que o evento precisa ter, por exemplo `{ habitId }`. */
  match: z.record(z.string(), z.unknown()).nullable(),
  /** Quando foi marcado; só em objetivo manual. */
  doneAt: instant.nullable(),
})
export type QuestObjective = z.infer<typeof ObjectiveSchema>

export const QuestSchema = z.object({
  id: z.uuid(),
  /** Módulo que criou a missão. */
  module: z.string().min(1),
  title: title('Dê um título à missão.'),
  kind: z.enum(QUEST_KINDS),
  attribute: z.enum(ATTRIBUTES),
  /** Missão principal da qual esta é uma etapa. */
  parentId: z.uuid().nullable(),
  startsAt: instant,
  /** Fim da janela, exclusivo. */
  endsAt: instant.nullable(),
  completedAt: instant.nullable(),
  createdAt: instant,
  updatedAt: instant,
  objectives: z.array(ObjectiveSchema),
})
export type QuestRecord = z.infer<typeof QuestSchema>

interface ObjectiveRow {
  id: string
  quest_id: string
  position: number
  title: string
  optional: boolean
  event_type: string | null
  target: number
  match: Record<string, unknown> | null
  done_at: string | null
}

interface QuestRow {
  id: string
  module: string
  title: string
  kind: QuestKind
  attribute: Attribute | null
  parent_id: string | null
  starts_at: string
  ends_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

/** Tabelas do núcleo. Os objetivos vão e voltam junto com a missão, para ela nunca aparecer pela metade. */
export const questsTable = {
  table: 'quests',
  columns:
    'id, module, title, kind, attribute, parent_id, starts_at, ends_at, completed_at, created_at, updated_at, ' +
    'quest_objectives(id, quest_id, position, title, optional, event_type, target, match, done_at)',
  toRow: (q: QuestRecord): QuestRow => ({
    id: q.id,
    module: q.module,
    title: q.title,
    kind: q.kind,
    attribute: q.attribute,
    parent_id: q.parentId,
    starts_at: q.startsAt,
    ends_at: q.endsAt,
    completed_at: q.completedAt,
    created_at: q.createdAt,
    updated_at: q.updatedAt,
  }),
  children: {
    table: 'quest_objectives',
    parentKey: 'quest_id',
    toRows: (q: QuestRecord): ObjectiveRow[] =>
      q.objectives.map((o, position) => ({
        id: o.id,
        quest_id: q.id,
        position,
        title: o.title,
        optional: o.optional,
        event_type: o.eventType,
        target: o.target,
        match: o.match,
        done_at: o.doneAt,
      })),
  },
  fromRow: (r: QuestRow & { quest_objectives: ObjectiveRow[] }): QuestRecord =>
    QuestSchema.parse({
      id: r.id,
      module: r.module,
      title: r.title,
      kind: r.kind,
      attribute: r.attribute ?? 'disciplina',
      parentId: r.parent_id,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      completedAt: r.completed_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      objectives: [...r.quest_objectives]
        .sort((a, b) => a.position - b.position)
        .map((o) => ({
          id: o.id,
          title: o.title,
          optional: o.optional,
          eventType: o.event_type,
          target: o.target,
          match: o.match,
          doneAt: o.done_at,
        })),
    }),
}
