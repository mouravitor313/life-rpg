import { effectiveSteps } from './events.ts'
import { addDays, bodyTime, daysBetween, formatAverage, formatKg, formatSteps, showBodyDay, SOURCE_LABELS } from './format.ts'
import { bodyDay } from './normalize.ts'
import type { BodyRecord, StepsRecord, WeightRecord } from './records.ts'

/** Média móvel: os últimos 7 dias do calendário, contando o próprio dia. */
export const AVERAGE_DAYS = 7
export const CHART_RANGES = [30, 90] as const
export type ChartRange = (typeof CHART_RANGES)[number]

export type LiveWeight = WeightRecord & { measuredAt: string; kg: number }
export type LiveSteps = StepsRecord & { count: number }

/** Pesagens que valem, da mais recente para a mais antiga; no mesmo minuto, a última gravada vem antes. */
export const listWeights = (weights: readonly WeightRecord[]): LiveWeight[] =>
  weights
    .filter((w): w is LiveWeight => w.deletedAt === null && w.measuredAt !== null && w.kg !== null)
    .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt) || b.updatedAt.localeCompare(a.updatedAt))

export interface StepsDay {
  day: string
  /** O total que vale no dia. */
  record: LiveSteps
  /** Total do Health Connect que o digitado substitui; nunca é somado. */
  replaced: LiveSteps | null
}

const isLive = (s: StepsRecord | null): s is LiveSteps => s !== null && s.deletedAt === null && s.count !== null

/** Um total por dia com dado, do dia mais recente para o mais antigo. */
export function listSteps(steps: readonly StepsRecord[]): StepsDay[] {
  const byDay = new Map<string, StepsRecord[]>()
  for (const s of steps) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s])
  return [...byDay]
    .flatMap(([day, ofDay]) => {
      const record = effectiveSteps(ofDay, day)
      if (!isLive(record)) return []
      return [{ day, record, replaced: ofDay.filter(isLive).find((s) => s.id !== record.id) ?? null }]
    })
    .sort((a, b) => b.day.localeCompare(a.day))
}

/**
 * Pesagens de cada dia com dado, em ordem de horário.
 *
 * PROBLEMA: o gráfico calculava o dia de todas as pesagens de novo para cada dia do período, e
 * formatar data com `Intl` é caro: 1.500 pesagens em 90 dias davam mais de 130 mil formatações.
 * SOLUÇÃO: agrupar uma vez só; a média e os pontos consultam o mesmo mapa.
 * PROVA: "calcula o dia de cada pesagem uma vez só", em `history.test.ts`.
 * FONTES: review do PR 77 (https://github.com/mouravitor313/life-rpg/pull/77).
 */
function weightsByDay(weights: readonly WeightRecord[]): Map<string, LiveWeight[]> {
  const byDay = new Map<string, LiveWeight[]>()
  for (const w of listWeights(weights).reverse()) {
    const day = bodyDay(w.measuredAt)
    const ofDay = byDay.get(day)
    if (ofDay) ofDay.push(w)
    else byDay.set(day, [w])
  }
  return byDay
}

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

function averagesOf(byDay: ReadonlyMap<string, readonly LiveWeight[]>): Map<string, number> {
  const daily = [...byDay].map(([day, ofDay]) => ({ day, kg: mean(ofDay.map((w) => w.kg)) }))
  return new Map(
    daily.map(({ day }, i) => {
      const first = addDays(day, 1 - AVERAGE_DAYS)
      // Um valor por dia, em ordem: a janela cabe nos últimos 7 da lista.
      const recent = daily.slice(Math.max(i + 1 - AVERAGE_DAYS, 0), i + 1)
      return [day, mean(recent.filter((d) => d.day >= first).map((d) => d.kg))]
    }),
  )
}

/**
 * Média móvel em cada dia com pesagem. Conta dias, e não pesagens: duas no mesmo dia entram como
 * uma só, pela média delas, e uma semana sem pesar não puxa valores antigos.
 */
export const movingAverage = (weights: readonly WeightRecord[]) => averagesOf(weightsByDay(weights))

export interface Scale {
  min: number
  max: number
  ticks: number[]
}

/** Escala com marcas redondas que cobre os valores. */
export function niceScale(low: number, high: number, minStep: number): Scale {
  const rough = Math.max((high - low) / 4, minStep)
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((n) => n * power).find((s) => s >= rough * 0.999)!
  const first = Math.floor(low / step + 1e-9)
  const last = Math.max(Math.ceil(high / step - 1e-9), first + 1)
  // Multiplicar e arredondar evita marcas como 70.30000000000001.
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(3)))
  return { min: ticks[0]!, max: ticks.at(-1)!, ticks }
}

/** Posição de 0 (embaixo) a 1 (em cima). */
export const positionOf = (value: number, { min, max }: Scale) => (value - min) / (max - min)

const daysEnding = (now: Date, range: number) => {
  const today = bodyDay(now.toISOString())
  return Array.from({ length: range }, (_, i) => addDays(today, i + 1 - range))
}

export interface WeightChart {
  /** Todos os dias do período; dia sem pesagem fica com a lista vazia e média nula. */
  days: { day: string; weights: LiveWeight[]; average: number | null }[]
  /** Trechos da média, por índice do dia; a linha para onde faltam pesagens. */
  segments: [from: number, to: number][]
  /** Nula quando não há pesagem no período. */
  scale: Scale | null
}

export function weightChart(
  weights: readonly WeightRecord[], goalKg: number | null, range: ChartRange, now: Date,
): WeightChart {
  const byDay = weightsByDay(weights)
  const averages = averagesOf(byDay)
  const days = daysEnding(now, range).map((day) => ({
    day,
    weights: byDay.get(day) ?? [],
    average: averages.get(day) ?? null,
  }))
  const filled = days.flatMap((d, i) => (d.weights.length > 0 ? [i] : []))
  const segments = filled
    .slice(1)
    .map((to, i): [number, number] => [filled[i]!, to])
    .filter(([from, to]) => to - from < AVERAGE_DAYS)
  const values = days.flatMap((d) => [...d.weights.map((w) => w.kg), ...(d.average === null ? [] : [d.average])])
  if (values.length === 0) return { days, segments, scale: null }
  if (goalKg !== null) values.push(goalKg)
  return { days, segments, scale: niceScale(Math.min(...values), Math.max(...values), 0.5) }
}

export interface StepsChart {
  /** Todos os dias do período; nulo é dia sem dado, que não é zero. */
  days: { day: string; total: StepsDay | null }[]
  scale: Scale | null
}

export function stepsChart(steps: readonly StepsRecord[], range: ChartRange, now: Date): StepsChart {
  const byDay = new Map(listSteps(steps).map((s) => [s.day, s]))
  const days = daysEnding(now, range).map((day) => ({ day, total: byDay.get(day) ?? null }))
  const counts = days.flatMap((d) => (d.total ? [d.total.record.count] : []))
  return { days, scale: counts.length === 0 ? null : niceScale(0, Math.max(...counts), 500) }
}

/** Índices dos dias que ganham rótulo no eixo: início, meio e fim. */
export const axisDays = (length: number) => [0, Math.floor((length - 1) / 2), length - 1]

/** Quantos dias faz: "hoje", "ontem" ou nulo para usar a data. */
export function relativeDay(day: string, now: Date): string | null {
  return ['hoje', 'ontem'][daysBetween(day, bodyDay(now.toISOString()))] ?? null
}

export interface Readout {
  day: string
  /** Vazio em dia sem dado. `source` nulo é valor calculado, como a média. */
  lines: { value: string; label: string; source: BodyRecord['source'] | null }[]
}

/** O que o gráfico conta sobre um dia: valor com unidade, horário e origem. */
export const readWeightDay = ({ day, weights, average }: WeightChart['days'][number]): Readout => ({
  day,
  lines: [
    ...weights.map((w) => ({
      value: formatKg(w.kg), label: `${bodyTime(w.measuredAt)} · ${SOURCE_LABELS[w.source]}`, source: w.source,
    })),
    ...(average === null ? [] : [{ value: formatAverage(average), label: `média de ${AVERAGE_DAYS} dias`, source: null }]),
  ],
})

export const readStepsDay = ({ day, total }: StepsChart['days'][number]): Readout => ({
  day,
  lines: total
    ? [{ value: formatSteps(total.record.count), label: SOURCE_LABELS[total.record.source], source: total.record.source }]
    : [],
})

/** Texto corrido do dia, para leitor de tela. */
export const speakReadout = ({ day, lines }: Readout) =>
  `${showBodyDay(day)}: ${lines.map((l) => `${l.value}, ${l.label}`).join('; ') || 'sem dado'}`

/** Dia destacado enquanto nenhum foi escolhido: o último com dado. */
export const lastFilled = (readouts: readonly Readout[]) =>
  Math.max(readouts.findLastIndex((r) => r.lines.length > 0), 0)

/** Origens que aparecem no gráfico, para a legenda. */
export const sourcesIn = (readouts: readonly Readout[]) =>
  [...new Set(readouts.flatMap((r) => r.lines.flatMap((l) => l.source ?? [])))].sort()
