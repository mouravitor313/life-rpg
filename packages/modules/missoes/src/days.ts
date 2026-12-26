import { DEFAULT_TIME_ZONE, localDay } from '@life-rpg/core'

const DAY_MS = 86_400_000

/** Primeiro instante do dia no fuso do app. O Brasil não tem horário de verão desde 2019. */
export const dayStart = (day: string) => new Date(`${day}T00:00:00-03:00`).toISOString()

/** Fim do dia, exclusivo: o primeiro instante do dia seguinte. */
export const dayEnd = (day: string) => new Date(Date.parse(dayStart(day)) + DAY_MS).toISOString()

export const dayOf = (iso: string) => localDay(iso, DEFAULT_TIME_ZONE)

/** Último dia dentro de uma janela que termina em `endsAt` (exclusivo). */
export const lastDay = (endsAt: string) => dayOf(new Date(Date.parse(endsAt) - 1).toISOString())

/** AAAA-MM-DD → DD/MM/AAAA. */
export const showDay = (day: string) => day.split('-').reverse().join('/')

/** DD/MM/AAAA → AAAA-MM-DD; vazio vira nulo. Para campos de texto, no Android. */
export function parseDay(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const [, d = '', m = '', y = ''] = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed) ?? []
  const day = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  if (!isDay(day)) throw new Error('Use a data no formato DD/MM/AAAA.')
  return day
}

/** Recusa também datas que não existem, como 31/02. */
export function isDay(day: string): boolean {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === day
}
