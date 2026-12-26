import type { LifeEvent } from './events.ts'

export type QuestKind = 'principal' | 'secundaria' | 'diaria' | 'contato'

export interface Objective {
  id: string
  title: string
  optional?: boolean
  /** Tipo de evento que conta para o objetivo. Sem isso, o objetivo é marcado à mão. */
  eventType?: string
  /** Quantos eventos são necessários (padrão 1). */
  count?: number
  /** Filtro extra sobre o evento, por exemplo um hábito específico. */
  match?: (event: LifeEvent) => boolean
}

export interface Quest {
  id: string
  title: string
  kind: QuestKind
  /** Só contam eventos dentro de [startsAt, endsAt). */
  startsAt: string
  endsAt?: string
  objectives: Objective[]
  /** Objetivos sem `eventType` concluídos manualmente. */
  manuallyDone?: readonly string[]
}

export interface ObjectiveProgress {
  id: string
  current: number
  target: number
  done: boolean
  optional: boolean
}

export interface QuestProgress {
  objectives: ObjectiveProgress[]
  /** Todos os obrigatórios concluídos. */
  completed: boolean
  /** Fração dos opcionais concluídos, de 0 a 1 (1 quando não há opcionais). */
  bonus: number
  /** Medalha para atividades repetíveis, conforme os opcionais. */
  medal: 'bronze' | 'prata' | 'ouro' | null
}

export function questProgress(quest: Quest, events: readonly LifeEvent[]): QuestProgress {
  const start = Date.parse(quest.startsAt)
  const end = quest.endsAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(quest.endsAt)
  const inWindow = events.filter((e) => {
    const t = Date.parse(e.occurredAt)
    return t >= start && t < end
  })
  const manual = new Set(quest.manuallyDone ?? [])

  const objectives = quest.objectives.map((o): ObjectiveProgress => {
    const target = o.count ?? 1
    const current =
      o.eventType === undefined
        ? manual.has(o.id) ? target : 0
        : Math.min(
            target,
            inWindow.filter((e) => e.type === o.eventType && (o.match?.(e) ?? true)).length,
          )
    return { id: o.id, current, target, done: current >= target, optional: o.optional ?? false }
  })

  const required = objectives.filter((o) => !o.optional)
  const optional = objectives.filter((o) => o.optional)
  const completed = required.length > 0 && required.every((o) => o.done)
  const bonus = optional.length === 0 ? 1 : optional.filter((o) => o.done).length / optional.length

  return {
    objectives,
    completed,
    bonus,
    medal: !completed ? null : bonus >= 1 ? 'ouro' : bonus >= 0.5 ? 'prata' : 'bronze',
  }
}
