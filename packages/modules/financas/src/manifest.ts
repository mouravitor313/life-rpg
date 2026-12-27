import { defineModule, type LifeEvent } from '@life-rpg/core'
import { z } from 'zod'
import type { Expense } from './expense.ts'
import type { Deposit } from './savings.ts'

export const EXPENSE_LOGGED = 'expense.logged'
export const EXPENSE_REMOVED = 'expense.removed'
export const BUDGET_MONTH_CLOSED = 'budget.month.closed'
export const BUDGET_MONTH_REOPENED = 'budget.month.reopened'
/** Riqueza por um mês com todas as categorias dentro do limite. */
export const BUDGET_XP = 100
export const SAVINGS_DEPOSIT = 'savings.deposit'
export const SAVINGS_DEPOSIT_REMOVED = 'savings.deposit-removed'
/** Riqueza por aporte. Fixo, porque o evento não leva o valor: conta o hábito de poupar, não a quantia. */
export const SAVINGS_XP = 20
/** Três aportes por dia: dividir um aporte em vários não rende mais que isso. */
export const SAVINGS_DAILY_CAP = 60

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

/**
 * Só ids, também pelo mesmo motivo: valor do aporte e nome da meta ficam nas tabelas.
 * `goalId` permite que uma missão conte só os aportes de uma meta.
 */
const SavingsDepositSchema = z.strictObject({ depositId: z.uuid(), goalId: z.uuid() })

/** `undoes` é o id do aporte desfeito. */
const SavingsDepositRemovedSchema = z.strictObject({ depositId: z.uuid(), undoes: z.uuid() })

/** Gastar não rende XP: Riqueza vem de poupar e de fechar o mês no orçamento (docs/sistema-rpg.md). */
export const financas = defineModule({
  id: 'financas',
  version: '1.0.0',
  events: {
    [EXPENSE_LOGGED]: ExpenseLoggedSchema,
    [EXPENSE_REMOVED]: ExpenseRemovedSchema,
    [BUDGET_MONTH_CLOSED]: BudgetMonthClosedSchema,
    [BUDGET_MONTH_REOPENED]: BudgetMonthReopenedSchema,
    [SAVINGS_DEPOSIT]: SavingsDepositSchema,
    [SAVINGS_DEPOSIT_REMOVED]: SavingsDepositRemovedSchema,
  },
  xpRules: [
    {
      // Sem teto diário: cada mês só fecha uma vez, e limites não valem para meses passados.
      id: 'mes-no-orcamento',
      on: BUDGET_MONTH_CLOSED,
      attribute: 'riqueza',
      xp: (e) => (e.payload['within'] === e.payload['budgeted'] ? BUDGET_XP : 0),
    },
    {
      id: 'aporte',
      on: SAVINGS_DEPOSIT,
      attribute: 'riqueza',
      dailyCap: SAVINGS_DAILY_CAP,
      xp: () => SAVINGS_XP,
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

/** O evento tem o id do próprio aporte: tocar duas vezes, corrigir ou reenviar dá sempre o mesmo evento. */
export const depositedEvent = (deposit: Deposit): LifeEvent => ({
  id: deposit.id,
  module: financas.id,
  type: SAVINGS_DEPOSIT,
  occurredAt: new Date(deposit.createdAt).toISOString(),
  payload: { depositId: deposit.id, goalId: deposit.goalId },
  source: 'manual',
})

export const depositRemovedEvent = (deposit: Deposit, now: Date): LifeEvent => ({
  id: undoId(deposit.id),
  module: financas.id,
  type: SAVINGS_DEPOSIT_REMOVED,
  occurredAt: now.toISOString(),
  payload: { depositId: deposit.id, undoes: deposit.id },
  source: 'manual',
})

/** Derivado do id do gasto ou do aporte (UUID v8): excluir nos dois aparelhos gera um evento só. */
function undoId(id: string): string {
  const flipped = (~parseInt(id.slice(-8), 16) >>> 0).toString(16).padStart(8, '0')
  return `${id.slice(0, 14)}8${id.slice(15, -8)}${flipped}`
}
