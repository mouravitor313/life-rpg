import { defineModule, type LifeEvent } from '@life-rpg/core'
import { z } from 'zod'
import type { Expense } from './expense.ts'

export const EXPENSE_LOGGED = 'expense.logged'
export const EXPENSE_REMOVED = 'expense.removed'
export const BUDGET_MONTH_CLOSED = 'budget.month.closed'
export const BUDGET_MONTH_REOPENED = 'budget.month.reopened'
/** Riqueza por um mês com todas as categorias dentro do limite. */
export const BUDGET_XP = 100

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * Só o id do gasto. Eventos não podem ser editados nem apagados, então valor, descrição,
 * categoria e conta ficam na tabela, onde dá para corrigi-los e apagá-los.
 * `strictObject` recusa qualquer campo a mais, para um dado desses não entrar por descuido.
 */
const ExpenseLoggedSchema = z.strictObject({ expenseId: z.uuid() })

/** `undoes` é o id do lançamento desfeito; o núcleo passa a ignorá-lo. */
const ExpenseRemovedSchema = z.strictObject({ expenseId: z.uuid(), undoes: z.uuid() })

/** Só contagens, pelo mesmo motivo: valores e nomes de categoria ficam nas tabelas. */
const BudgetMonthClosedSchema = z
  .strictObject({
    month: z.string().regex(MONTH),
    /** Categorias que tinham limite. */
    budgeted: z.number().int().min(1),
    /** Quantas delas ficaram dentro dele. */
    within: z.number().int().min(0),
  })
  .refine((p) => p.within <= p.budgeted)
export type BudgetResult = Pick<z.infer<typeof BudgetMonthClosedSchema>, 'budgeted' | 'within'>

/** `undoes` é o id do fechamento refeito. */
const BudgetMonthReopenedSchema = z.strictObject({ month: z.string().regex(MONTH), undoes: z.uuid() })

/** Gastar não rende XP: Riqueza vem de poupar e de fechar o mês no orçamento (docs/sistema-rpg.md). */
export const financas = defineModule({
  id: 'financas',
  version: '1.0.0',
  events: {
    [EXPENSE_LOGGED]: ExpenseLoggedSchema,
    [EXPENSE_REMOVED]: ExpenseRemovedSchema,
    [BUDGET_MONTH_CLOSED]: BudgetMonthClosedSchema,
    [BUDGET_MONTH_REOPENED]: BudgetMonthReopenedSchema,
  },
  xpRules: [
    {
      // Sem teto diário: cada mês só fecha uma vez, e limites não valem para meses passados.
      id: 'mes-no-orcamento',
      on: BUDGET_MONTH_CLOSED,
      attribute: 'riqueza',
      xp: (e) => (e.payload['within'] === e.payload['budgeted'] ? BUDGET_XP : 0),
    },
  ],
})

/** O evento tem o id do próprio gasto: salvar de novo, ou reenviar, dá sempre o mesmo evento. */
export const loggedEvent = (expense: Expense): LifeEvent => ({
  id: expense.id,
  module: financas.id,
  type: EXPENSE_LOGGED,
  occurredAt: new Date(expense.createdAt).toISOString(),
  payload: { expenseId: expense.id },
  source: 'manual',
})

export const removedEvent = (expense: Expense, now: Date): LifeEvent => ({
  id: undoId(expense.id),
  module: financas.id,
  type: EXPENSE_REMOVED,
  occurredAt: now.toISOString(),
  payload: { expenseId: expense.id, undoes: expense.id },
  source: 'manual',
})

/** Derivado do id do gasto (UUID v8): excluir nos dois aparelhos gera um evento só. */
function undoId(id: string): string {
  const flipped = (~parseInt(id.slice(-8), 16) >>> 0).toString(16).padStart(8, '0')
  return `${id.slice(0, 14)}8${id.slice(15, -8)}${flipped}`
}
