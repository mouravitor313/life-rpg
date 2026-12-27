import { DEFAULT_TIME_ZONE, localDay } from '@life-rpg/core'

/** Dias são textos AAAA-MM-DD no fuso do app. */
export const today = (now: Date) => localDay(now.toISOString(), DEFAULT_TIME_ZONE)

/**
 * Recusa ano digitado errado, como 0000 ou 0226. O Postgres não aceita o ano 0000, e uma linha
 * recusada prende a fila inteira da tabela. Vale só ao salvar: o que já está gravado continua legível.
 */
export function assertRecentDay(day: string): void {
  if (day < '2000-01-01') throw new Error('Confira o ano: a data precisa ser de 2000 em diante.')
}

/** AAAA-MM-DD → DD/MM/AAAA. */
export const showDay = (day: string) => day.split('-').reverse().join('/')

/** DD/MM/AAAA → AAAA-MM-DD, para campos de texto. Data que não existe é recusada ao salvar. */
export function parseDay(text: string): string {
  const [, d = '', m = '', y = ''] = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim()) ?? []
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
}
