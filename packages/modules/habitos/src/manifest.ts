import { ATTRIBUTES, defineModule, effectiveEvents, undoneId, type LifeEvent } from '@life-rpg/core'
import { z } from 'zod'
import { dayNumber, today } from './days.ts'
import { DifficultySchema, type Habit } from './habit.ts'

export const HABIT_CHECKED = 'habit.checked'
export const HABIT_UNCHECKED = 'habit.unchecked'

/** Dificuldade e atributo vão copiados: editar o hábito depois não muda o XP já ganho. */
export const HabitCheckedSchema = z.object({
  habitId: z.uuid(),
  day: z.iso.date(),
  difficulty: DifficultySchema,
  attribute: z.enum(ATTRIBUTES),
})
export type HabitChecked = z.infer<typeof HabitCheckedSchema>

/** `undoes` é o id da marcação desfeita; o núcleo passa a ignorá-la. */
const HabitUncheckedSchema = z.object({ habitId: z.uuid(), day: z.iso.date(), undoes: z.uuid() })

export const habitos = defineModule({
  id: 'habitos',
  version: '1.0.0',
  events: { [HABIT_CHECKED]: HabitCheckedSchema, [HABIT_UNCHECKED]: HabitUncheckedSchema },
  // Uma regra do núcleo pontua um atributo só; como o hábito escolhe o seu, há uma por atributo.
  xpRules: ATTRIBUTES.map((attribute) => ({
    id: `feito-${attribute}`,
    on: HABIT_CHECKED,
    attribute,
    dailyCap: 100,
    xp: (e: LifeEvent) => {
      const payload = e.payload as HabitChecked
      return payload.attribute === attribute ? 10 * payload.difficulty : 0
    },
  })),
})

/**
 * Id do evento derivado do hábito e do dia (UUID v8). Marcar duas vezes, ou em dois
 * aparelhos sem internet, gera o mesmo id, e o banco ignora a repetição.
 *
 * `attempt` conta quantas marcações do dia já foram desfeitas: marcar de novo precisa de id novo.
 * Nos últimos 32 bits, o dia ocupa os 20 de baixo, a tentativa os 11 seguintes e o último
 * distingue a marcação do evento que a desfaz.
 */
export function checkId(habitId: string, day: string, attempt = 0): string {
  return shiftId(habitId, dayNumber(day) + attempt * 2 ** 20)
}

/** O mesmo id de marcação sempre dá o mesmo id para o evento que a desfaz. */
const undoId = (check: string) => shiftId(check, 2 ** 31)

function shiftId(id: string, offset: number): string {
  const [a = '', b = '', c = '', d = '', e = ''] = id.toLowerCase().split('-')
  const mixed = (parseInt(e.slice(4), 16) ^ offset) >>> 0
  return [a, b, `8${c.slice(1)}`, d, e.slice(0, 4) + mixed.toString(16).padStart(8, '0')].join('-')
}

/** Primeira tentativa do dia que não foi desfeita, já marcada ou não. */
function currentAttempt(habitId: string, day: string, events: readonly LifeEvent[]): number {
  const undone = new Set(events.map(undoneId))
  let attempt = 0
  while (undone.has(checkId(habitId, day, attempt))) attempt++
  return attempt
}

/** Marca o hábito hoje. `events` é o histórico completo, com as marcações desfeitas. */
export function checkEvent(habit: Habit, now: Date, events: readonly LifeEvent[]): LifeEvent {
  const day = today(now)
  const payload: HabitChecked = {
    habitId: habit.id,
    day,
    difficulty: habit.difficulty,
    attribute: habit.attribute,
  }
  return {
    id: checkId(habit.id, day, currentAttempt(habit.id, day, events)),
    module: habitos.id,
    type: HABIT_CHECKED,
    occurredAt: now.toISOString(),
    payload,
    source: 'manual',
  }
}

/** Desfaz a marcação de hoje; nulo se não houver. `events` é o histórico completo, como em `checkEvent`. */
export function uncheckEvent(habit: Habit, now: Date, events: readonly LifeEvent[]): LifeEvent | null {
  const day = today(now)
  const check = effectiveEvents(events).find(
    (e) => e.type === HABIT_CHECKED && e.payload['habitId'] === habit.id && e.payload['day'] === day,
  )
  if (!check) return null
  return {
    id: undoId(check.id),
    module: habitos.id,
    type: HABIT_UNCHECKED,
    occurredAt: now.toISOString(),
    payload: { habitId: habit.id, day, undoes: check.id },
    source: 'manual',
  }
}

/** Dias marcados de cada hábito. Recebe só os eventos que valem (`effectiveEvents`). */
export function checksByHabit(events: readonly LifeEvent[]): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>()
  for (const e of events) {
    if (e.type !== HABIT_CHECKED) continue
    const { habitId, day } = e.payload as HabitChecked
    const days = result.get(habitId) ?? new Set<string>()
    days.add(day)
    result.set(habitId, days)
  }
  return result
}
