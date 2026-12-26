import { draftOfQuest, emptyObjective, emptyQuest, saveQuest, type QuestChange } from './actions.ts'
import { dayOf } from './days.ts'
import type { QuestRecord } from './quest.ts'
import { sourceKey, type ObjectiveSource } from './sources.ts'

const DAY_MS = 86_400_000

const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

/**
 * Id derivado da segunda-feira da semana: escolher em dois aparelhos sem internet cai na mesma missão.
 * É um UUID v4 na forma; a versão 8 fica para o evento de criação.
 */
export function weeklyQuestId(now: Date): string {
  const today = dayOf(now.toISOString())
  const sinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
  return `${addDays(today, -sinceMonday).replaceAll('-', '')}-0000-4000-8000-7072696f7269`
}

/** A missão da semana, a menos que tenha sido encerrada sem concluir. */
export function weeklyQuest(quests: readonly QuestRecord[], now: Date): QuestRecord | null {
  const quest = quests.find((q) => q.id === weeklyQuestId(now))
  if (!quest) return null
  const ended = quest.completedAt === null && quest.endsAt !== null && Date.parse(quest.endsAt) <= now.getTime()
  return ended ? null : quest
}

/**
 * Põe ou tira uma prioridade da missão da semana. A primeira cria a missão, com 7 dias de prazo;
 * tirar a última a encerra.
 */
export function toggleWeekly(
  source: ObjectiveSource,
  objectiveId: string,
  quests: readonly QuestRecord[],
  now: Date,
): QuestChange {
  const current = weeklyQuest(quests, now)
  if (current?.completedAt) throw new Error('A missão desta semana já foi concluída.')
  const key = sourceKey(source)
  const added = { ...emptyObjective(objectiveId), title: source.label, eventType: source.eventType, match: source.match }

  if (current) {
    const draft = draftOfQuest(current)
    const rest = draft.objectives.filter((o) => sourceKey(o) !== key)
    if (rest.length === 0) {
      const iso = now.toISOString()
      return { quest: { ...current, endsAt: iso, updatedAt: iso }, events: [] }
    }
    const objectives = rest.length < draft.objectives.length ? rest : [...rest, added]
    return saveQuest({ ...draft, objectives }, current, quests, now)
  }

  const fresh = emptyQuest(objectiveId, now)
  const id = weeklyQuestId(now)
  return saveQuest(
    { ...fresh, title: 'Prioridades da semana', endDay: addDays(fresh.startDay, 6), objectives: [added] },
    quests.find((q) => q.id === id) ?? { id },
    quests,
    now,
  )
}
