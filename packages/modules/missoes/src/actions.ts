import type { LifeEvent } from '@life-rpg/core'
import { dayEnd, dayOf, dayStart, isDay, lastDay } from './days.ts'
import { completedEvent, createdEvent, missoes } from './manifest.ts'
import { QuestSchema, type QuestObjective, type QuestRecord } from './quest.ts'
import type { QuestView } from './view.ts'

/** Resultado de uma ação: a missão a gravar e os eventos que ela gerou. Quem grava é o app. */
export interface QuestChange {
  quest: QuestRecord
  events: LifeEvent[]
}

export type ObjectiveDraft = Omit<QuestObjective, 'doneAt'>

/** O que o formulário edita. Dias são AAAA-MM-DD e os dois contam por inteiro. */
export interface QuestDraft extends Pick<QuestRecord, 'title' | 'kind' | 'attribute' | 'parentId'> {
  startDay: string
  endDay: string | null
  objectives: ObjectiveDraft[]
}

export const emptyObjective = (id: string): ObjectiveDraft => ({
  id,
  title: '',
  optional: false,
  eventType: null,
  target: 1,
  match: null,
})

export const emptyQuest = (objectiveId: string, now: Date): QuestDraft => ({
  title: '',
  kind: 'secundaria',
  attribute: 'disciplina',
  parentId: null,
  startDay: dayOf(now.toISOString()),
  endDay: null,
  objectives: [emptyObjective(objectiveId)],
})

export const draftOfQuest = (q: QuestRecord): QuestDraft => ({
  title: q.title,
  kind: q.kind,
  attribute: q.attribute,
  parentId: q.parentId,
  startDay: dayOf(q.startsAt),
  endDay: q.endsAt === null ? null : lastDay(q.endsAt),
  objectives: q.objectives.map(({ doneAt: _, ...o }) => o),
})

/** Principais em aberto que podem receber `quest` como etapa. */
export function parentOptions(quests: readonly QuestRecord[], questId: string | null, now: Date): QuestRecord[] {
  return quests.filter(
    (q) =>
      q.kind === 'principal' &&
      q.id !== questId &&
      q.completedAt === null &&
      (q.endsAt === null || Date.parse(q.endsAt) > now.getTime()),
  )
}

/** Cria ou edita. Editar o prazo de uma missão encerrada a reabre. */
export function saveQuest(
  draft: QuestDraft,
  base: QuestRecord | { id: string },
  quests: readonly QuestRecord[],
  now: Date,
): QuestChange {
  const before = 'kind' in base ? base : null
  if (before?.completedAt) throw new Error('Missão concluída não pode ser editada.')
  if (draft.kind !== 'principal' && quests.some((q) => q.parentId === base.id)) {
    throw new Error('Esta missão tem etapas, então precisa continuar sendo principal.')
  }
  if (!isDay(draft.startDay)) throw new Error('Escolha o dia em que a missão começa.')
  if (draft.endDay !== null) {
    if (!isDay(draft.endDay)) throw new Error('Prazo inválido.')
    if (draft.endDay < draft.startDay) throw new Error('O prazo não pode ser antes do começo.')
  }
  if (!draft.objectives.some((o) => !o.optional)) {
    throw new Error('A missão precisa de pelo menos um objetivo obrigatório.')
  }

  const iso = now.toISOString()
  const parsed = QuestSchema.safeParse({
    id: base.id,
    module: before?.module ?? missoes.id,
    title: draft.title,
    kind: draft.kind,
    attribute: draft.attribute,
    parentId: draft.kind === 'principal' ? null : draft.parentId,
    startsAt: dayStart(draft.startDay),
    endsAt: draft.endDay === null ? null : dayEnd(draft.endDay),
    completedAt: null,
    createdAt: before?.createdAt ?? iso,
    updatedAt: iso,
    objectives: draft.objectives.map((o) => ({
      ...o,
      // Objetivo manual é feito ou não feito: não tem contagem nem filtro.
      ...(o.eventType === null ? { target: 1, match: null } : {}),
      doneAt: o.eventType === null ? (before?.objectives.find((b) => b.id === o.id)?.doneAt ?? null) : null,
    })),
  })
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Missão inválida.')
  return { quest: parsed.data, events: before ? [] : [createdEvent(base.id, now)] }
}

/** Marca ou desmarca um objetivo manual. Os outros só avançam com eventos. */
export function toggleObjective({ quest, status }: QuestView, objectiveId: string, now: Date): QuestChange {
  if (status === 'done' || status === 'ended') throw new Error('Esta missão já foi encerrada.')
  const iso = now.toISOString()
  const objectives = quest.objectives.map((o) =>
    o.id === objectiveId && o.eventType === null ? { ...o, doneAt: o.doneAt === null ? iso : null } : o,
  )
  return { quest: { ...quest, objectives, updatedAt: iso }, events: [] }
}

export function completeQuest({ quest, status, bonus }: QuestView, now: Date): QuestChange {
  if (status !== 'ready') throw new Error('Ainda faltam objetivos ou etapas desta missão.')
  const iso = now.toISOString()
  return {
    quest: { ...quest, completedAt: iso, updatedAt: iso },
    events: [completedEvent({ questId: quest.id, kind: quest.kind, attribute: quest.attribute, bonus }, now)],
  }
}

/** Encerra agora, sem XP e sem punição. Para retomar, basta editar o prazo. */
export function abandonQuest({ quest, status }: QuestView, now: Date): QuestChange {
  if (status !== 'active') throw new Error('Só dá para abandonar uma missão em andamento.')
  const iso = now.toISOString()
  return { quest: { ...quest, endsAt: iso, updatedAt: iso }, events: [] }
}
