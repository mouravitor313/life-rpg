import type { LifeEvent } from '@life-rpg/core'
import { categoryLabel, type Expense } from './expense.ts'
import { EXPENSE_LOGGED } from './manifest.ts'
import { formatCents } from './money.ts'

/** Gastos que valem, do mais recente para o mais antigo. */
export const listExpenses = (expenses: readonly Expense[]): Expense[] =>
  expenses
    .filter((e) => e.deletedAt === null)
    .sort((a, b) => b.spentOn.localeCompare(a.spentOn) || Date.parse(b.createdAt) - Date.parse(a.createdAt))

/** Total, em centavos, do mês do dia dado. Soma de inteiros: não arredonda. */
export const monthTotal = (expenses: readonly Expense[], day: string): number =>
  expenses
    .filter((e) => e.deletedAt === null && e.spentOn.slice(0, 7) === day.slice(0, 7))
    .reduce((total, e) => total + e.amountCents, 0)

/** Texto do evento no histórico. O valor vem da tabela, porque o evento não o guarda. */
export function describeExpenseEvent(event: LifeEvent, expenses: readonly Expense[]): string | null {
  if (event.type !== EXPENSE_LOGGED) return null
  const expense = expenses.find((e) => e.id === event.payload['expenseId'])
  return expense ? `Gasto: ${formatCents(expense.amountCents)} em ${categoryLabel(expense.category)}` : 'Gasto lançado'
}
