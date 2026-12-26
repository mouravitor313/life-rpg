import { ATTRIBUTES, type Attribute } from '@life-rpg/core'
import { z } from 'zod'

export const DIFFICULTIES = [
  { value: 1, label: 'Fácil' },
  { value: 2, label: 'Média' },
  { value: 3, label: 'Difícil' },
  { value: 5, label: 'Épica' },
] as const

export const DifficultySchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(5)])
export type Difficulty = z.infer<typeof DifficultySchema>

export const FrequencySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('daily') }),
  /** Dias fixos: 0 = domingo … 6 = sábado. */
  z.object({
    kind: z.literal('weekdays'),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1, 'Escolha ao menos um dia da semana.'),
  }),
  /** N vezes por semana, em qualquer dia. A semana começa na segunda. */
  z.object({ kind: z.literal('weekly'), times: z.number().int().min(1).max(7) }),
])
export type Frequency = z.infer<typeof FrequencySchema>

/** Mesmas restrições da tabela `habitos_habits`: o que passa aqui não é recusado pelo banco. */
export const HabitSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, 'Dê um nome ao hábito.').max(80, 'O nome pode ter até 80 caracteres.'),
  frequency: FrequencySchema,
  /** HH:MM no horário do aparelho, ou nulo quando não há lembrete. */
  reminderTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o horário no formato HH:MM.').nullable(),
  difficulty: DifficultySchema,
  attribute: z.enum(ATTRIBUTES),
  archivedAt: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
})
export type Habit = z.infer<typeof HabitSchema>

/** O que o formulário edita; o resto é preenchido por `saveDraft`. */
export type HabitDraft = Pick<Habit, 'name' | 'frequency' | 'reminderTime' | 'difficulty' | 'attribute'>

export const EMPTY_DRAFT: HabitDraft = {
  name: '',
  frequency: { kind: 'daily' },
  reminderTime: null,
  difficulty: 1,
  attribute: 'disciplina',
}

/** Cria ou edita um hábito. Lança erro com mensagem para a tela se algo estiver inválido. */
export function saveDraft(draft: HabitDraft, base: Habit | { id: string }, now: Date): Habit {
  const iso = now.toISOString()
  const parsed = HabitSchema.safeParse({
    archivedAt: null,
    createdAt: iso,
    ...base,
    ...draft,
    updatedAt: iso,
  })
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Hábito inválido.')
  return parsed.data
}

export function setArchived(habit: Habit, archived: boolean, now: Date): Habit {
  const iso = now.toISOString()
  return { ...habit, archivedAt: archived ? iso : null, updatedAt: iso }
}

export const WEEKDAY_LABELS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const

export function describeFrequency(frequency: Frequency): string {
  switch (frequency.kind) {
    case 'daily':
      return 'todos os dias'
    case 'weekdays':
      return [...frequency.weekdays].sort((a, b) => a - b).map((d) => WEEKDAY_LABELS[d]).join(', ')
    case 'weekly':
      return `${frequency.times}× por semana`
  }
}

export interface HabitRow {
  id: string
  name: string
  frequency: Frequency['kind']
  weekdays: number[] | null
  times_per_week: number | null
  reminder_time: string | null
  difficulty: number
  attribute: Attribute
  archived_at: string | null
  created_at: string
  updated_at: string
}

/** Descrição da tabela do módulo. O módulo não conhece o Supabase; quem conecta é o app. */
export const habitsTable = {
  table: 'habitos_habits',
  columns:
    'id, name, frequency, weekdays, times_per_week, reminder_time, difficulty, attribute, archived_at, created_at, updated_at',
  toRow: (h: Habit): HabitRow => ({
    id: h.id,
    name: h.name,
    frequency: h.frequency.kind,
    weekdays: h.frequency.kind === 'weekdays' ? h.frequency.weekdays : null,
    times_per_week: h.frequency.kind === 'weekly' ? h.frequency.times : null,
    reminder_time: h.reminderTime,
    difficulty: h.difficulty,
    attribute: h.attribute,
    archived_at: h.archivedAt,
    created_at: h.createdAt,
    updated_at: h.updatedAt,
  }),
  fromRow: (r: HabitRow): Habit =>
    HabitSchema.parse({
      id: r.id,
      name: r.name,
      frequency:
        r.frequency === 'weekdays'
          ? { kind: 'weekdays', weekdays: r.weekdays }
          : r.frequency === 'weekly'
            ? { kind: 'weekly', times: r.times_per_week }
            : { kind: r.frequency },
      // O Postgres devolve `time` como HH:MM:SS.
      reminderTime: r.reminder_time?.slice(0, 5) ?? null,
      difficulty: r.difficulty,
      attribute: r.attribute,
      archivedAt: r.archived_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
}
