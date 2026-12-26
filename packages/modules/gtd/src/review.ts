import { DEFAULT_TIME_ZONE, localDay, type LifeEvent } from '@life-rpg/core'
import { gtdEvent, REVIEW_COMPLETED } from './manifest.ts'

const DAY_MS = 86_400_000

export const REVIEW_STEPS = [
  { id: 'inbox', title: 'Zerar a caixa de entrada', hint: 'Decida o destino de cada item.' },
  { id: 'project', title: 'Revisar os projetos', hint: 'Todo projeto precisa de uma próxima ação.' },
  { id: 'waiting', title: 'Revisar o que está aguardando', hint: 'Cobre quem precisa ser cobrado.' },
  { id: 'someday', title: 'Revisar algum dia', hint: 'Traga para agora o que chegou a hora; descarte o que perdeu o sentido.' },
  { id: 'next', title: 'Escolher as prioridades da semana', hint: 'Ponha na missão da semana o que não pode ficar para depois.' },
] as const
export type ReviewStep = (typeof REVIEW_STEPS)[number]['id']

/** Segunda-feira da semana, no fuso do app. */
export function weekOf(now: Date): string {
  const day = Date.parse(`${localDay(now.toISOString(), DEFAULT_TIME_ZONE)}T00:00:00Z`)
  const sinceMonday = (new Date(day).getUTCDay() + 6) % 7
  return new Date(day - sinceMonday * DAY_MS).toISOString().slice(0, 10)
}

export function reviewEvent(now: Date): LifeEvent {
  const week = weekOf(now)
  return gtdEvent(REVIEW_COMPLETED, week, { week }, now)
}

export function isReviewed(events: readonly LifeEvent[], now: Date): boolean {
  const week = weekOf(now)
  return events.some((e) => e.type === REVIEW_COMPLETED && e.payload['week'] === week)
}
