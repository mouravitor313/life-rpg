import { DEFAULT_TIME_ZONE } from '@life-rpg/core'
import { bodyDay } from './normalize.ts'
import type { BodyRecord, StepsRecord, WeightRecord } from './records.ts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** Dias são textos AAAA-MM-DD no fuso do app. */
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY)

/** AAAA-MM-DD → DD/MM/AAAA. */
export const showBodyDay = (day: string) => day.split('-').reverse().join('/')
/** AAAA-MM-DD → DD/MM, para eixos. */
export const showShortDay = (day: string) => showBodyDay(day).slice(0, 5)

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: DEFAULT_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
/** HH:MM no fuso do app. */
export const bodyTime = (iso: string) => clock.format(new Date(iso))
export const showInstant = (iso: string) => `${showBodyDay(bodyDay(iso))} às ${bodyTime(iso)}`

/** Mais antigo que isso é erro de digitação. */
const FIRST_DAY = '1900-01-01'

/**
 * Aceita DD/MM/AAAA, do campo de texto, e AAAA-MM-DD, do campo de data.
 *
 * PROBLEMA: 0026 passava e o peso falhava com um erro em inglês; 0000 em passos ia para a fila, e
 * o Postgres não tem ano 0: a linha recusada prenderia as seguintes, que vão no mesmo lote.
 * SOLUÇÃO: recusar dia antes de 1900 aqui, por onde passam peso e passos.
 * PROVA: "recusa ano absurdo em peso e em passos", em `history.test.ts`.
 * FONTES: review do PR 77 (https://github.com/mouravitor313/life-rpg/pull/77); `flush` em `packages/data/src/table.ts`.
 */
export function parseBodyDay(text: string): string {
  const clean = text.trim()
  const [, d = '', m = '', y = ''] = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(clean) ?? []
  const day = y ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : clean
  const at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day) : NaN
  // O JavaScript aceita 30/02 e devolve março: só vale se a data volta igual.
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day || day < FIRST_DAY) {
    throw new Error('Use um dia como 05/01/2027.')
  }
  return day
}

/** Dia e hora do relógio no fuso do app → instante em UTC. */
export function instantAt(day: string, time: string): string {
  const [, h = '', m = ''] = /^(\d{1,2}):(\d{2})$/.exec(time.trim()) ?? []
  const wall = `${h.padStart(2, '0')}:${m}`
  const guess = Date.parse(`${day}T${wall}:00Z`)
  if (Number.isNaN(guess)) throw new Error('Use um horário como 07:30.')
  const iso = new Date(guess).toISOString()
  const offset = Date.parse(`${bodyDay(iso)}T${bodyTime(iso)}:00Z`) - guess
  const instant = new Date(guess - offset).toISOString()
  if (bodyDay(instant) !== day || bodyTime(instant) !== wall) throw new Error('Esse horário não existe nesse dia.')
  return instant
}

/** Aceita vírgula ou ponto como decimal, até 3 casas. O erro não repete o que foi digitado. */
export function parseKg(text: string): number {
  const clean = text.replace(/kg|\s/gi, '')
  if (clean === '') throw new Error('Informe o peso.')
  if (!/^\d{1,4}([.,]\d{1,3})?$/.test(clean)) throw new Error('Use um peso como 70,5.')
  return Number(clean.replace(',', '.'))
}

/** Aceita "8500" e "8.500". */
export function parseStepCount(text: string): number {
  const clean = text.replace(/\s/g, '')
  if (clean === '') throw new Error('Informe o total de passos.')
  if (!/^(\d{1,7}|\d{1,3}(\.\d{3}){1,2})$/.test(clean)) throw new Error('Use um total como 8.500.')
  return Number(clean.replaceAll('.', ''))
}

/** 70.5 → "70,5", do jeito que `parseKg` lê de volta. */
export const kgText = (kg: number) => String(kg).replace('.', ',')
export const formatKg = (kg: number) => `${kgText(kg)} kg`
/** Média com uma casa: mais do que isso seria precisão que a balança não tem. */
export const formatAverage = (kg: number) => `${kg.toFixed(1).replace('.', ',')} kg`
export const formatCount = (count: number) => String(count).replace(/\B(?=(\d{3})+$)/g, '.')
export const formatSteps = (count: number) => `${formatCount(count)} ${count === 1 ? 'passo' : 'passos'}`

export const SOURCE_LABELS: Record<BodyRecord['source'], string> = {
  manual: 'Manual',
  'health-connect': 'Health Connect',
  ble: 'Balança',
}

const originOf = (r: WeightRecord | StepsRecord) =>
  [
    SOURCE_LABELS[r.source] + (r.sourceApp ? ` (${r.sourceApp})` : ''),
    r.basis === 'estimated' && 'estimado',
    r.correctedAt !== null && `corrigido em ${showInstant(r.correctedAt)}`,
  ]

/** Horário e origem de uma pesagem, em uma linha. */
export const describeWeight = (r: WeightRecord) =>
  [r.measuredAt !== null && showInstant(r.measuredAt), ...originOf(r)].filter(Boolean).join(' · ')

/** Origem e horário da leitura de um total de passos; o dia fica por conta da tela. */
export const describeSteps = (r: StepsRecord) =>
  [
    ...originOf(r),
    r.correctedAt === null && r.readAt !== null &&
      `${r.source === 'manual' ? 'digitado' : 'lido'} em ${showInstant(r.readAt)}`,
  ].filter(Boolean).join(' · ')

/** Valores que a medição já teve, do mais recente para o mais antigo. */
export function describeRevisions(r: WeightRecord | StepsRecord): string[] {
  const lines = 'day' in r
    ? r.revisions.map((old) => `${formatSteps(old.count)}, até ${showInstant(old.replacedAt)}`)
    : r.revisions.map((old) => `${formatKg(old.kg)} em ${showInstant(old.measuredAt)}, até ${showInstant(old.replacedAt)}`)
  return lines.reverse()
}
