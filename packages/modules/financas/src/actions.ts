import type { LifeEvent } from '@life-rpg/core'
import { assertRecentDay, today } from './days.ts'
import { AccountSchema, CATEGORIES, ExpenseSchema, type Account, type Expense } from './expense.ts'
import { loggedEvent, removedEvent } from './manifest.ts'
import { amountText, parseAmount } from './money.ts'

/** O que o formulário edita. */
export interface ExpenseDraft {
  /** Como foi digitado; vira centavos ao salvar. */
  amount: string
  category: string | null
  /** Nulo = conta nova, com o nome em `newAccount`. */
  accountId: string | null
  /** O id nasce com o formulário: salvar duas vezes não cria duas contas. */
  newAccount: { id: string; name: string }
  description: string
  spentOn: string
}

/** O que gravar depois de uma ação: a conta, se for nova, e o gasto com os seus eventos. */
export interface ExpenseChange {
  account: Account | null
  expense: Expense
  events: LifeEvent[]
}

/** Formulário em branco, já com a conta do último gasto lançado. */
export function emptyExpense(
  newAccountId: string,
  expenses: readonly Expense[],
  accounts: readonly Account[],
  now: Date,
): ExpenseDraft {
  const active = activeAccounts(accounts)
  let last: Expense | null = null
  for (const e of expenses) {
    if (!active.some((a) => a.id === e.accountId)) continue
    if (last === null || Date.parse(e.createdAt) > Date.parse(last.createdAt)) last = e
  }
  return {
    amount: '',
    category: null,
    accountId: last?.accountId ?? active[0]?.id ?? null,
    newAccount: { id: newAccountId, name: '' },
    description: '',
    spentOn: today(now),
  }
}

export const draftOfExpense = (expense: Expense, newAccountId: string): ExpenseDraft => ({
  amount: amountText(expense.amountCents),
  category: expense.category,
  accountId: expense.accountId,
  newAccount: { id: newAccountId, name: '' },
  description: expense.description,
  spentOn: expense.spentOn,
})

/** Lança ou corrige um gasto. Lança erro com mensagem para a tela se algo estiver inválido. */
export function saveExpense(
  draft: ExpenseDraft,
  base: Expense | { id: string },
  accounts: readonly Account[],
  now: Date,
): ExpenseChange {
  const amountCents = parseAmount(draft.amount)
  const known = 'category' in base && base.category === draft.category
  if (!known && !CATEGORIES.some((c) => c.id === draft.category)) throw new Error('Escolha a categoria.')
  if (draft.spentOn > today(now)) throw new Error('O dia do gasto não pode ser no futuro.')

  const account = draft.accountId === null ? newAccount(draft.newAccount, accounts, now) : null
  const iso = now.toISOString()
  const parsed = ExpenseSchema.safeParse({
    deletedAt: null,
    createdAt: iso,
    ...base,
    amountCents,
    category: draft.category,
    accountId: account?.id ?? draft.accountId,
    description: draft.description,
    spentOn: draft.spentOn,
    updatedAt: iso,
  })
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Gasto inválido.')
  const expense = parsed.data
  assertRecentDay(expense.spentOn)
  return {
    account: accounts.some((a) => a.id === account?.id) ? null : account,
    expense,
    events: [loggedEvent(expense)],
  }
}

/** Tira o gasto das listas e dos totais, e desfaz o evento dele. A linha continua no banco. */
export function removeExpense(expense: Expense, now: Date): ExpenseChange {
  const iso = now.toISOString()
  return {
    account: null,
    expense: { ...expense, deletedAt: iso, updatedAt: iso },
    // O lançamento vai junto para o caso de ele ainda não ter chegado a este aparelho.
    events: [loggedEvent(expense), removedEvent(expense, now)],
  }
}

export const activeAccounts = (accounts: readonly Account[]): Account[] =>
  accounts.filter((a) => a.archivedAt === null).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR')

/** Digitar o nome de uma conta que já existe usa a existente. */
function newAccount(input: ExpenseDraft['newAccount'], accounts: readonly Account[], now: Date): Account {
  const existing = activeAccounts(accounts).find((a) => sameName(a.name, input.name))
  if (existing) return existing
  const iso = now.toISOString()
  return parseAccount({ ...input, archivedAt: null, createdAt: iso, updatedAt: iso })
}

export function renameAccount(account: Account, name: string, accounts: readonly Account[], now: Date): Account {
  if (activeAccounts(accounts).some((a) => a.id !== account.id && sameName(a.name, name))) {
    throw new Error('Já existe uma conta com esse nome.')
  }
  return parseAccount({ ...account, name, updatedAt: now.toISOString() })
}

export function setAccountArchived(account: Account, archived: boolean, now: Date): Account {
  const iso = now.toISOString()
  return { ...account, archivedAt: archived ? iso : null, updatedAt: iso }
}

function parseAccount(input: Account): Account {
  const parsed = AccountSchema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Conta inválida.')
  return parsed.data
}
