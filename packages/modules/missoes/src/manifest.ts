import { ATTRIBUTES, defineModule, type LifeEvent, type QuestKind } from '@life-rpg/core'
import { z } from 'zod'
import { QUEST_KINDS, type QuestRecord } from './quest.ts'

export const QUEST_CREATED = 'quest.created'
export const QUEST_COMPLETED = 'quest.completed'

/** Tipo e atributo vão copiados no evento, então o XP não depende da tabela de missões. */
const QuestCompletedSchema = z.object({
  questId: z.uuid(),
  kind: z.enum(QUEST_KINDS),
  attribute: z.enum(ATTRIBUTES),
  /** Fração dos objetivos opcionais cumpridos; 0 quando não há opcionais. */
  bonus: z.number().min(0).max(1),
})
export type QuestCompleted = z.infer<typeof QuestCompletedSchema>

const BASE_XP: Record<QuestKind, number> = { principal: 150, secundaria: 50, diaria: 15, contato: 20 }

/** Cumprir todos os opcionais rende metade a mais. */
export const questXp = (kind: QuestKind, bonus: number) => Math.round(BASE_XP[kind] * (1 + bonus / 2))

export const missoes = defineModule({
  id: 'missoes',
  version: '1.0.0',
  events: {
    [QUEST_CREATED]: z.object({ questId: z.uuid() }),
    [QUEST_COMPLETED]: QuestCompletedSchema,
  },
  // Criar não rende XP. O teto cabe uma principal com bônus e mais uma secundária por dia.
  xpRules: ATTRIBUTES.map((attribute) => ({
    id: `missao-${attribute}`,
    on: QUEST_COMPLETED,
    attribute,
    dailyCap: 300,
    xp: (e: LifeEvent) => {
      const payload = e.payload as QuestCompleted
      return payload.attribute === attribute ? questXp(payload.kind, payload.bonus) : 0
    },
  })),
})

const event = (id: string, type: string, payload: Record<string, unknown>, now: Date): LifeEvent => ({
  id,
  module: missoes.id,
  type,
  occurredAt: now.toISOString(),
  payload,
  source: 'manual',
})

/** Mesmo id da missão com a versão trocada para 8, para não coincidir com o de conclusão. */
export const createdEvent = (questId: string, now: Date) =>
  event(`${questId.slice(0, 14)}8${questId.slice(15)}`, QUEST_CREATED, { questId }, now)

/** O id é o da própria missão: concluir em dois aparelhos sem internet não rende XP em dobro. */
export const completedEvent = (payload: QuestCompleted, now: Date) =>
  event(payload.questId, QUEST_COMPLETED, payload, now)

/** Texto do evento no histórico; nulo se não for do módulo. */
export function describeQuestEvent(e: LifeEvent, quests: readonly QuestRecord[]): string | null {
  if (e.type !== QUEST_COMPLETED) return null
  return `Missão concluída: ${quests.find((q) => q.id === e.payload['questId'])?.title ?? 'sem título'}`
}

/** Criar missão não aparece no histórico. */
export const isQuietQuestEvent = (e: LifeEvent) => e.type === QUEST_CREATED
