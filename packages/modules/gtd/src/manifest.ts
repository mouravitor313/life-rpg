import { ATTRIBUTES, defineModule, type LifeEvent } from '@life-rpg/core'
import { z } from 'zod'
import { LISTS, TaskDifficultySchema, type GtdItem } from './item.ts'

export const INBOX_CAPTURED = 'inbox.captured'
export const INBOX_PROCESSED = 'inbox.processed'
export const INBOX_ZERO = 'inbox.zero'
export const TASK_COMPLETED = 'task.completed'
export const PROJECT_COMPLETED = 'project.completed'
export const REVIEW_COMPLETED = 'review.weekly.completed'

/** Dificuldade e atributo vão copiados: editar a tarefa depois não muda o XP já ganho. */
const TaskCompletedSchema = z.object({
  itemId: z.uuid(),
  difficulty: TaskDifficultySchema,
  attribute: z.enum(ATTRIBUTES),
})
export type TaskCompleted = z.infer<typeof TaskCompletedSchema>

export const gtd = defineModule({
  id: 'gtd',
  version: '1.0.0',
  events: {
    [INBOX_CAPTURED]: z.object({ itemId: z.uuid() }),
    [INBOX_PROCESSED]: z.object({ itemId: z.uuid(), to: z.enum([...LISTS, 'done']) }),
    [INBOX_ZERO]: z.object({ day: z.iso.date() }),
    [TASK_COMPLETED]: TaskCompletedSchema,
    [PROJECT_COMPLETED]: z.object({ itemId: z.uuid() }),
    [REVIEW_COMPLETED]: z.object({ week: z.iso.date() }),
  },
  // Capturar e processar não rendem XP: o prêmio é zerar a caixa e fazer o trabalho.
  xpRules: [
    ...ATTRIBUTES.map((attribute) => ({
      id: `tarefa-${attribute}`,
      on: TASK_COMPLETED,
      attribute,
      dailyCap: 100,
      xp: (e: LifeEvent) => {
        const payload = e.payload as TaskCompleted
        return payload.attribute === attribute ? 10 * payload.difficulty : 0
      },
    })),
    { id: 'caixa-zerada', on: INBOX_ZERO, attribute: 'disciplina', dailyCap: 20, xp: () => 20 },
    { id: 'projeto', on: PROJECT_COMPLETED, attribute: 'oficio', dailyCap: 150, xp: () => 50 },
    { id: 'revisao-semanal', on: REVIEW_COMPLETED, attribute: 'disciplina', dailyCap: 50, xp: () => 50 },
  ],
})

/** 128 bits de hash (cyrb128). Só precisa espalhar bem; não é criptografia. */
function hash128(text: string): string {
  let [h1, h2, h3, h4] = [1779033703, 3144134277, 1013904242, 2773480762]
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i)
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  return [h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('')
}

/**
 * Evento com id derivado do fato (UUID v8). O mesmo fato registrado em dois aparelhos sem
 * internet, ou refeito depois de reabrir a tarefa, tem o mesmo id e não rende XP de novo.
 */
export function gtdEvent(type: string, key: string, payload: Record<string, unknown>, now: Date): LifeEvent {
  const h = hash128(`${type}|${key}`)
  return {
    id: `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`,
    module: gtd.id,
    type,
    occurredAt: now.toISOString(),
    payload,
    source: 'manual',
  }
}

/** Texto do evento no histórico; nulo se não for do módulo ou se for miudeza que só faria barulho. */
export function describeGtdEvent(event: LifeEvent, items: readonly GtdItem[]): string | null {
  const title = () => items.find((i) => i.id === event.payload['itemId'])?.title
  switch (event.type) {
    case TASK_COMPLETED:
      return title() ?? 'Tarefa concluída'
    case PROJECT_COMPLETED:
      return `Projeto concluído: ${title() ?? 'sem título'}`
    case INBOX_ZERO:
      return 'Caixa de entrada zerada'
    case REVIEW_COMPLETED:
      return 'Revisão semanal'
    default:
      return null
  }
}

export const isQuietEvent = (event: LifeEvent) => event.type === INBOX_CAPTURED || event.type === INBOX_PROCESSED
