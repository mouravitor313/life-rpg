import { addDays, weekStart, weekdayOf } from './days.ts'
import type { Frequency } from './habit.ts'

export interface Streak {
  current: number
  best: number
  unit: 'dia' | 'semana'
}

function countInWeek(days: ReadonlySet<string>, monday: string): number {
  let count = 0
  for (let i = 0; i < 7; i++) if (days.has(addDays(monday, i))) count++
  return count
}

/**
 * Sequência atual e recorde. O dia (ou a semana) em curso só soma: enquanto não
 * terminou, não marcar ainda não quebra nada. Dias não previstos não contam nem quebram.
 */
export function streakOf(frequency: Frequency, days: ReadonlySet<string>, today: string): Streak {
  const weekly = frequency.kind === 'weekly'
  const unit = weekly ? 'semana' : 'dia'
  const first = [...days].sort()[0]
  if (first === undefined) return { current: 0, best: 0, unit }

  const step = weekly ? 7 : 1
  const last = weekly ? weekStart(today) : today
  let current = 0
  let best = 0
  for (let at = weekly ? weekStart(first) : first; at <= last; at = addDays(at, step)) {
    if (frequency.kind === 'weekdays' && !frequency.weekdays.includes(weekdayOf(at))) continue
    const done = weekly ? countInWeek(days, at) >= frequency.times : days.has(at)
    if (done) current++
    else if (at !== last) current = 0
    best = Math.max(best, current)
  }
  return { current, best, unit }
}

export function describeStreak({ current, unit }: Streak): string {
  return `${current} ${unit}${current === 1 ? '' : 's'}`
}

/** O hábito entra na lista de hoje? Os já marcados hoje continuam nela. */
export function isDueToday(frequency: Frequency, days: ReadonlySet<string>, today: string): boolean {
  if (days.has(today)) return true
  switch (frequency.kind) {
    case 'daily':
      return true
    case 'weekdays':
      return frequency.weekdays.includes(weekdayOf(today))
    case 'weekly':
      return countInWeek(days, weekStart(today)) < frequency.times
  }
}
