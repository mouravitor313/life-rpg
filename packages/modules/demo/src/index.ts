// Módulo de exemplo da Fase 0: serve de molde para os módulos reais e alimenta as cascas
// dos dois apps. Sai quando `corpo` e `estudos` existirem. O evento `demo.habit-checked` não tem
// mais botão (o módulo `habitos` o substituiu), mas continua aqui para pontuar o histórico.
import { defineModule, type LifeEvent, type Quest } from '@life-rpg/core'
import { z } from 'zod'

export const demo = defineModule({
  id: 'demo',
  version: '0.0.0',
  events: {
    'demo.habit-checked': z.object({ difficulty: z.number() }),
    'demo.workout-completed': z.object({ minutes: z.number() }),
    'demo.study-session': z.object({ minutes: z.number() }),
  },
  xpRules: [
    { id: 'habito', on: 'demo.habit-checked', attribute: 'disciplina', dailyCap: 60,
      xp: (e) => 10 * (e.payload['difficulty'] as number) },
    { id: 'treino', on: 'demo.workout-completed', attribute: 'vigor', xp: () => 40 },
    { id: 'estudo', on: 'demo.study-session', attribute: 'mente',
      xp: (e) => Math.floor((e.payload['minutes'] as number) / 5) * 5 },
  ],
})

const DAY = 86_400_000

export function demoEvents(now: Date): LifeEvent[] {
  const events: LifeEvent[] = []
  const add = (daysAgo: number, type: string, payload: Record<string, unknown>) => {
    const n = String(events.length + 1).padStart(12, '0')
    events.push({
      id: `00000000-0000-4000-8000-${n}`,
      module: 'demo',
      type,
      occurredAt: new Date(now.getTime() - daysAgo * DAY).toISOString(),
      payload,
      source: 'manual',
    })
  }
  for (let d = 0; d < 21; d++) {
    add(d, 'demo.habit-checked', { difficulty: 2 })
    if (d % 2 === 0) add(d, 'demo.workout-completed', { minutes: 50 })
    if (d % 3 !== 0) add(d, 'demo.study-session', { minutes: 45 })
  }
  return events
}

export function demoQuest(now: Date): Quest {
  return {
    id: 'demo-semana',
    title: 'Semana em movimento',
    kind: 'diaria',
    startsAt: new Date(now.getTime() - 7 * DAY).toISOString(),
    objectives: [
      { id: 'treinos', title: 'Treinar 3 vezes', eventType: 'demo.workout-completed', count: 3 },
      { id: 'estudo', title: 'Estudar 5 dias', eventType: 'demo.study-session', count: 5, optional: true },
      { id: 'habito', title: 'Hábito todos os dias', eventType: 'demo.habit-checked', count: 7, optional: true },
    ],
  }
}
