import { questProgress, type LifeEvent, type ObjectiveProgress, type Quest } from '@life-rpg/core'
import { questXp } from './manifest.ts'
import type { QuestRecord } from './quest.ts'

/** `ready`: tudo cumprido, falta concluir. `ended`: o prazo passou, ou a missão foi abandonada. */
export type QuestStatus = 'active' | 'ready' | 'ended' | 'done'

export interface QuestView {
  quest: QuestRecord
  status: QuestStatus
  /** Na mesma ordem de `quest.objectives`. */
  objectives: ObjectiveProgress[]
  /** Etapas: missões que apontam para esta. */
  steps: { done: number; open: number }
  /** Fração dos opcionais cumpridos; 0 quando não há opcionais. */
  bonus: number
  /** XP que a conclusão rende agora. */
  reward: number
}

function toCore(quest: QuestRecord): Quest {
  return {
    id: quest.id,
    title: quest.title,
    kind: quest.kind,
    startsAt: quest.startsAt,
    ...(quest.endsAt === null ? {} : { endsAt: quest.endsAt }),
    objectives: quest.objectives.map((o) => ({
      id: o.id,
      title: o.title,
      optional: o.optional,
      count: o.target,
      ...(o.eventType === null ? {} : { eventType: o.eventType }),
      match: (e) => Object.entries(o.match ?? {}).every(([key, value]) => e.payload[key] === value),
    })),
    manuallyDone: quest.objectives.filter((o) => o.doneAt !== null).map((o) => o.id),
  }
}

const hasEnded = (q: QuestRecord, now: Date) => q.endsAt !== null && Date.parse(q.endsAt) <= now.getTime()

export function viewQuest(
  quest: QuestRecord,
  quests: readonly QuestRecord[],
  events: readonly LifeEvent[],
  now: Date,
): QuestView {
  const progress = questProgress(toCore(quest), events)
  const children = quests.filter((q) => q.parentId === quest.id)
  const steps = {
    done: children.filter((q) => q.completedAt !== null).length,
    // Etapa cumprida dentro do prazo ainda pode ser concluída, então continua contando como aberta.
    open: children.filter(
      (q) => q.completedAt === null && (!hasEnded(q, now) || questProgress(toCore(q), events).completed),
    ).length,
  }
  const status: QuestStatus =
    quest.completedAt !== null ? 'done'
    : progress.completed && steps.open === 0 ? 'ready'
    : hasEnded(quest, now) && !progress.completed ? 'ended'
    : 'active'
  const bonus = quest.objectives.some((o) => o.optional) ? progress.bonus : 0
  return { quest, status, objectives: progress.objectives, steps, bonus, reward: questXp(quest.kind, bonus) }
}

const time = (iso: string | null) => (iso === null ? Number.POSITIVE_INFINITY : Date.parse(iso))

/** Em andamento: prontas primeiro, depois principais, depois pelo prazo mais próximo. */
export function openQuests(views: readonly QuestView[]): QuestView[] {
  return views
    .filter((v) => v.status === 'active' || v.status === 'ready')
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'ready' ? -1 : 1
      if ((a.quest.kind === 'principal') !== (b.quest.kind === 'principal')) return a.quest.kind === 'principal' ? -1 : 1
      const [x, y] = [time(a.quest.endsAt), time(b.quest.endsAt)]
      return x === y ? time(a.quest.createdAt) - time(b.quest.createdAt) : x - y
    })
}

/** Concluídas e encerradas, da mais recente para a mais antiga. */
export function closedQuests(views: readonly QuestView[]): QuestView[] {
  const closedAt = ({ quest }: QuestView) => time(quest.completedAt ?? quest.endsAt)
  return views
    .filter((v) => v.status === 'done' || v.status === 'ended')
    .sort((a, b) => closedAt(b) - closedAt(a))
}
