import { DEFAULT_TIME_ZONE, localDay } from '@life-rpg/core'

/** Dias são textos AAAA-MM-DD no fuso do app. */
export const today = (now: Date) => localDay(now.toISOString(), DEFAULT_TIME_ZONE)

/** AAAA-MM-DD → DD/MM/AAAA. */
export const showDay = (day: string) => day.split('-').reverse().join('/')

/** DD/MM/AAAA → AAAA-MM-DD, para campos de texto. Data que não existe é recusada ao salvar. */
export function parseDay(text: string): string {
  const [, d = '', m = '', y = ''] = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim()) ?? []
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
}
