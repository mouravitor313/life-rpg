import { DEFAULT_TIME_ZONE, localDay } from '@life-rpg/core'

const DAY_MS = 86_400_000

/** Dias são textos AAAA-MM-DD no fuso do app; a conta em UTC evita saltos de horário de verão. */
export function today(now: Date): string {
  return localDay(now.toISOString(), DEFAULT_TIME_ZONE)
}

export function dayNumber(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) / DAY_MS
}

export function addDays(day: string, amount: number): string {
  return new Date((dayNumber(day) + amount) * DAY_MS).toISOString().slice(0, 10)
}

/** 0 = domingo … 6 = sábado, como em `Date.getDay`. */
export function weekdayOf(day: string): number {
  return new Date(dayNumber(day) * DAY_MS).getUTCDay()
}

/** Segunda-feira da semana do dia. */
export function weekStart(day: string): string {
  return addDays(day, -((weekdayOf(day) + 6) % 7))
}
