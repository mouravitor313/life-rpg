import { effectiveEvents, undoneId, type LifeEvent } from '@life-rpg/core'
import { z } from 'zod'
import { today } from './days.ts'
import { CATEGORIES, categoryLabel, type Expense } from './expense.ts'
import { stableId } from './ids.ts'
import { BUDGET_MONTH_CLOSED, BUDGET_MONTH_REOPENED, BUDGET_XP, financas, MONTH, type BudgetResult } from './manifest.ts'
import { amountText, MAX_CENTS, parseAmount } from './money.ts'
import { addMonths, monthLabel, monthOf } from './months.ts'

const timestamp = z.iso.datetime({ offset: true })

/**
 * Limite de uma categoria a partir de um mês. Vale até a linha seguinte da mesma categoria,
 * então mudar o limite agora não mexe nos meses anteriores. Nulo = sem limite desde esse mês.
 */
export const BudgetSchema = z.object({
  /** Derivado da categoria e do mês: dois aparelhos sem internet gravam a mesma linha. */
  id: z.uuid(),
  category: z.string().regex(/^[a-z0-9-]{1,40}$/),
  month: z.string().regex(MONTH),
  limitCents: z.number().int().min(1).max(MAX_CENTS).nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
})
export type Budget = z.infer<typeof BudgetSchema>

export interface BudgetRow {
  id: string
  category: string
  /** Primeiro dia do mês. */
  month: string
  limit_cents: number | null
  created_at: string
  updated_at: string
}

export const budgetsTable = {
  table: 'financas_budgets',
  columns: 'id, category, month, limit_cents, created_at, updated_at',
  toRow: (b: Budget): BudgetRow => ({
    id: b.id,
    category: b.category,
    month: `${b.month}-01`,
    limit_cents: b.limitCents,
    created_at: b.createdAt,
    updated_at: b.updatedAt,
  }),
  fromRow: (r: BudgetRow): Budget =>
    BudgetSchema.parse({
      id: r.id,
      category: r.category,
      month: monthOf(r.month),
      limitCents: r.limit_cents,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
}

/** Limites que valem num mês, por categoria. */
export function limitsOf(budgets: readonly Budget[], month: string): Map<string, number> {
  const latest = new Map<string, Budget>()
  for (const b of budgets) {
    if (b.month <= month && b.month >= (latest.get(b.category)?.month ?? '')) latest.set(b.category, b)
  }
  return new Map([...latest].flatMap(([category, b]) => (b.limitCents === null ? [] : [[category, b.limitCents]])))
}

/** O que o formulário de limites edita: o texto digitado para cada categoria. Vazio = sem limite. */
export type LimitsDraft = Record<string, string>

/** Inclui categoria de um app mais novo, se ela já tiver limite. */
export function draftOfLimits(budgets: readonly Budget[], now: Date): LimitsDraft {
  const limits = limitsOf(budgets, monthOf(today(now)))
  const categories = new Set([...CATEGORIES.map((c) => c.id), ...limits.keys()])
  return Object.fromEntries(
    [...categories].map((category) => {
      const cents = limits.get(category)
      return [category, cents === undefined ? '' : amountText(cents)]
    }),
  )
}

/** Limites a gravar, só os que mudaram, valendo do mês atual em diante. */
export function saveLimits(draft: LimitsDraft, budgets: readonly Budget[], now: Date): Budget[] {
  const month = monthOf(today(now))
  const limits = limitsOf(budgets, month)
  const iso = now.toISOString()
  return Object.entries(draft).flatMap(([category, text]) => {
    const limitCents = text.trim() === '' ? null : parseLimit(category, text)
    if (limitCents === (limits.get(category) ?? null)) return []
    const id = stableId(`financas/budget/${category}/${month}`)
    const createdAt = budgets.find((b) => b.id === id)?.createdAt ?? iso
    return [BudgetSchema.parse({ id, category, month, limitCents, createdAt, updatedAt: iso })]
  })
}

function parseLimit(category: string, text: string): number {
  try {
    return parseAmount(text)
  } catch (e) {
    throw new Error(`${categoryLabel(category)}: ${e instanceof Error ? e.message : String(e)}`)
  }
}

export interface BudgetLine {
  category: string
  spentCents: number
  /** Nulo = categoria com gasto, mas sem limite. */
  limitCents: number | null
}

/**
 * - `current`: o mês ainda não acabou.
 * - `unbudgeted`: acabou sem nenhum limite; não há o que fechar.
 * - `ready`: acabou e pode ser fechado.
 * - `closed`: fechado, e o resultado ainda confere com os lançamentos.
 * - `changed`: fechado, mas os lançamentos mudaram depois e o resultado seria outro.
 */
export type MonthStatus = 'current' | 'unbudgeted' | 'ready' | 'closed' | 'changed'

export interface BudgetMonth {
  month: string
  /** Categorias com limite primeiro. A soma dos gastos é o total do mês. */
  lines: BudgetLine[]
  spentCents: number
  /** Resultado pelos lançamentos de agora. */
  result: BudgetResult
  /** Resultado registrado no fechamento. */
  closed: BudgetResult | null
  status: MonthStatus
}

export interface BudgetData {
  expenses: readonly Expense[]
  budgets: readonly Budget[]
  /** Aceita o histórico completo ou só os eventos que valem. */
  events: readonly LifeEvent[]
}

export function budgetMonth(month: string, { expenses, budgets, events }: BudgetData, now: Date): BudgetMonth {
  const limits = limitsOf(budgets, month)
  const spent = new Map<string, number>()
  for (const e of expenses) {
    if (e.deletedAt !== null || monthOf(e.spentOn) !== month) continue
    spent.set(e.category, (spent.get(e.category) ?? 0) + e.amountCents)
  }
  const order = (category: string) => {
    const index = CATEGORIES.findIndex((c) => c.id === category)
    return index < 0 ? CATEGORIES.length : index
  }
  const lines = [...new Set([...limits.keys(), ...spent.keys()])]
    .map((category) => ({ category, spentCents: spent.get(category) ?? 0, limitCents: limits.get(category) ?? null }))
    .sort(
      (a, b) =>
        Number(a.limitCents === null) - Number(b.limitCents === null) ||
        order(a.category) - order(b.category) ||
        a.category.localeCompare(b.category),
    )
  const result = {
    budgeted: limits.size,
    within: lines.filter((l) => l.limitCents !== null && l.spentCents <= l.limitCents).length,
  }
  const event = closingOf(month, events)
  const closed = event ? resultOf(event) : null
  const status = (): MonthStatus => {
    if (closed) {
      const same = closed.budgeted === result.budgeted && closed.within === result.within
      return same || result.budgeted === 0 ? 'closed' : 'changed'
    }
    if (month >= monthOf(today(now))) return 'current'
    return result.budgeted === 0 ? 'unbudgeted' : 'ready'
  }
  return { month, lines, spentCents: lines.reduce((sum, l) => sum + l.spentCents, 0), result, closed, status: status() }
}

/** Do primeiro mês com limite até o atual, em ordem. Sem limites, só o atual. */
export function budgetMonths(data: BudgetData, now: Date): BudgetMonth[] {
  const current = monthOf(today(now))
  const first = data.budgets.reduce((min, b) => (b.month < min ? b.month : min), current)
  const months: BudgetMonth[] = []
  for (let month = first; month <= current; month = addMonths(month, 1)) months.push(budgetMonth(month, data, now))
  return months
}

const closingOf = (month: string, events: readonly LifeEvent[]) =>
  effectiveEvents(events).find((e) => e.type === BUDGET_MONTH_CLOSED && e.payload['month'] === month)

const resultOf = (event: LifeEvent): BudgetResult => {
  const { budgeted, within } = event.payload as unknown as BudgetResult
  return { budgeted, within }
}

/**
 * Eventos que fecham o mês, na ordem em que devem ser gravados. Nenhum se ele já está fechado
 * e o resultado confere. Se os lançamentos mudaram, desfaz o fechamento e registra outro.
 *
 * `data.events` é o histórico completo, com os eventos desfeitos: o id é derivado do mês e de
 * quantos fechamentos dele já foram desfeitos, e por isso fechar em dois aparelhos não duplica.
 */
export function closeMonth(month: string, data: BudgetData, now: Date): LifeEvent[] {
  const { status, result } = budgetMonth(month, data, now)
  if (status === 'closed') return []
  if (status === 'current') throw new Error('O mês ainda não acabou.')
  if (status === 'unbudgeted') throw new Error('Nenhuma categoria tinha limite nesse mês.')

  const event = (id: string, type: string, payload: LifeEvent['payload']): LifeEvent => ({
    id, module: financas.id, type, occurredAt: now.toISOString(), payload, source: 'manual',
  })
  const previous = closingOf(month, data.events)
  const reopened = previous
    ? [event(stableId(`financas/reopened/${previous.id}`), BUDGET_MONTH_REOPENED, { month, undoes: previous.id })]
    : []
  const undone = new Set([...data.events, ...reopened].map(undoneId))
  let attempt = 0
  while (undone.has(closingId(month, attempt))) attempt++
  return [...reopened, event(closingId(month, attempt), BUDGET_MONTH_CLOSED, { month, ...result })]
}

const closingId = (month: string, attempt: number) => stableId(`financas/closed/${month}/${attempt}`)

/** Porcentagem do limite já gasta, de 0 a 100, para a barra. */
export const barPercent = (line: BudgetLine) =>
  line.limitCents === null ? 0 : Math.min(100, Math.floor((line.spentCents * 100) / line.limitCents))

/** "4 de 5 categorias dentro do limite". */
export const describeResult = ({ within, budgeted }: BudgetResult) =>
  `${within} de ${budgeted} ${budgeted === 1 ? 'categoria' : 'categorias'} dentro do limite`

/** O que o fechamento rende, para a tela avisar antes do toque. */
export const resultXp = ({ within, budgeted }: BudgetResult) => (budgeted > 0 && within === budgeted ? BUDGET_XP : 0)

/** Texto do evento no histórico, ou nulo se não for um fechamento. */
export function describeBudgetEvent(event: LifeEvent): string | null {
  if (event.type !== BUDGET_MONTH_CLOSED) return null
  return `Orçamento de ${monthLabel(String(event.payload['month']))}: ${describeResult(resultOf(event))}`
}
