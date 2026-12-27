import { createRegistry, effectiveEvents, scoreEvents } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import {
  accountsTable, amountText, describeExpenseEvent, draftOfExpense, emptyExpense, expensesTable, financas, formatCents,
  listExpenses, MAX_CENTS, monthTotal, parseAmount, parseDay, removeExpense, renameAccount, saveExpense,
  setAccountArchived, type Account, type Expense, type ExpenseDraft,
} from './index.ts'

const ID = '3f2b8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b'
const ACCOUNT_ID = '7c1d2e3f-4a5b-4c6d-8e7f-a0b1c2d3e4f5'
const OTHER_ID = '9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d'
const NOW = new Date('2026-12-26T15:00:00Z')
const LATER = new Date('2026-12-27T15:00:00Z')

const account = (part: Partial<Account> = {}): Account => ({
  id: ACCOUNT_ID, name: 'Carteira', archivedAt: null, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), ...part,
})
const draft = (part: Partial<ExpenseDraft> = {}): ExpenseDraft => ({
  ...emptyExpense(OTHER_ID, [], [account()], NOW), amount: '12,50', category: 'mercado', ...part,
})
const save = (part: Partial<ExpenseDraft> = {}, id = ID) => saveExpense(draft(part), { id }, [account()], NOW)

describe('dinheiro', () => {
  it('lê o que se digita em centavos inteiros', () => {
    const cases: [string, number][] = [
      ['12,50', 1250], ['12.50', 1250], ['12,5', 1250], ['80', 8000], ['0,01', 1], ['R$ 1.234,56', 123456],
      ['1.234', 123400], ['1234,56', 123456], ['1.234.567,8', 123456780], ['99999999,99', MAX_CENTS],
      // Valores que saem errados com ponto flutuante: 1.15 * 100 = 114.99999999999999.
      ['1,15', 115], ['8,2', 820], ['19,99', 1999], ['1010,1', 101010],
    ]
    for (const [text, cents] of cases) expect(parseAmount(text), text).toBe(cents)
  })

  it('recusa o que é ambíguo ou inválido', () => {
    for (const text of ['', '  ', 'abc', '-5', '1,234', '1,234.56', '0.500', '1.23.456', '1e3', ',50', '0', '0,00', '100000000']) {
      expect(() => parseAmount(text), text).toThrow()
    }
  })

  it('todo valor de R$ 0,01 a R$ 2.000,00 vai para o texto e volta igual', () => {
    for (let cents = 1; cents <= 200_000; cents++) {
      if (parseAmount(amountText(cents)) !== cents || parseAmount(formatCents(cents)) !== cents) {
        throw new Error(`Não voltou igual: ${cents}`)
      }
    }
    expect([1, 99999, 100000, MAX_CENTS].map(formatCents)).toEqual([
      'R$ 0,01', 'R$ 999,99', 'R$ 1.000,00', 'R$ 99.999.999,99',
    ])
  })
})

describe('lançamento', () => {
  const registry = createRegistry([financas])

  it('gera um evento válido, sem valor nem descrição, e sem XP', () => {
    const { expense, events } = save({ description: 'Presente da Ana' })
    expect(expense).toMatchObject({ amountCents: 1250, category: 'mercado', accountId: ACCOUNT_ID, spentOn: '2026-12-26' })
    expect(events).toHaveLength(1)
    expect(registry.validate(events[0])).toMatchObject({ ok: true })
    expect(events[0]).toMatchObject({ type: 'expense.logged', payload: { expenseId: ID } })
    expect(registry.validate({ ...events[0], payload: { expenseId: ID, amountCents: 1250 } })).toMatchObject({ ok: false })
    expect(scoreEvents(events, registry)).toEqual([])
  })

  it('corrigir mantém o gasto e o evento, mesmo com a data no formato do Postgres', () => {
    const first = save()
    const stored = { ...first.expense, createdAt: '2026-12-26T15:00:00+00:00' }
    const edited = saveExpense({ ...draftOfExpense(stored, OTHER_ID), amount: '13' }, stored, [account()], LATER)
    expect(edited.expense).toMatchObject({ id: ID, amountCents: 1300, createdAt: stored.createdAt, updatedAt: LATER.toISOString() })
    expect(edited.events).toEqual(first.events)
  })

  it('excluir desfaz o evento, e repetir gera o mesmo id', () => {
    const { expense, events } = save()
    const removed = removeExpense(expense, NOW)
    const again = removeExpense(expense, LATER)
    for (const e of removed.events) expect(registry.validate(e)).toMatchObject({ ok: true })
    expect(again.events.map((e) => e.id)).toEqual(removed.events.map((e) => e.id))
    expect(new Set(removed.events.map((e) => e.id)).size).toBe(2)
    expect(removed.events[0]).toEqual(events[0])
    expect(effectiveEvents([...events, ...removed.events])).toEqual([])
    expect(listExpenses([removed.expense])).toEqual([])
    expect(monthTotal([removed.expense], '2026-12-26')).toBe(0)
  })

  it('recusa gasto sem valor, categoria ou conta, com data inválida ou no futuro', () => {
    expect(() => save({ amount: '' })).toThrow('Informe o valor')
    expect(() => save({ category: null })).toThrow('Escolha a categoria')
    expect(() => save({ category: 'inventada' })).toThrow('Escolha a categoria')
    expect(() => save({ accountId: null })).toThrow('Dê um nome à conta')
    expect(() => save({ spentOn: '2026-12-27' })).toThrow('futuro')
    for (const text of ['31/02/2026', '26/12', '']) expect(() => save({ spentOn: parseDay(text) }), text).toThrow('data válida')
    expect(save({ spentOn: parseDay('5/1/2026') }).expense.spentOn).toBe('2026-01-05')
  })

  it('recusa ano digitado errado, mas ainda lê o que já foi gravado', () => {
    for (const spentOn of ['0000-12-26', '0226-12-26', '1999-12-31']) expect(() => save({ spentOn }), spentOn).toThrow('Confira o ano')
    expect(save({ spentOn: '2000-01-01' }).expense.spentOn).toBe('2000-01-01')
    const row = { ...expensesTable.toRow(save().expense), spent_on: '0226-12-26' }
    expect(expensesTable.fromRow(row).spentOn).toBe('0226-12-26')
  })

  it('usa o dia de São Paulo, não o de UTC', () => {
    expect(emptyExpense(OTHER_ID, [], [], new Date('2026-12-27T01:30:00Z')).spentOn).toBe('2026-12-26')
  })

  it('um gasto com categoria desconhecida, de um app mais novo, pode ser lido e corrigido', () => {
    const row = { ...expensesTable.toRow(save().expense), category: 'pets' }
    const expense = expensesTable.fromRow(row)
    expect(saveExpense(draftOfExpense(expense, OTHER_ID), expense, [account()], LATER).expense.category).toBe('pets')
  })
})

describe('contas', () => {
  it('cria a conta junto com o gasto, uma vez só', () => {
    const input = draft({ accountId: null, newAccount: { id: OTHER_ID, name: ' Banco ' } })
    const first = saveExpense(input, { id: ID }, [], NOW)
    expect(first.account).toMatchObject({ id: OTHER_ID, name: 'Banco' })
    expect(first.expense.accountId).toBe(OTHER_ID)
    expect(saveExpense(input, { id: ID }, [first.account!], NOW).account).toBeNull()
  })

  it('nome repetido usa a conta existente; renomear para um nome em uso é recusado', () => {
    const change = save({ accountId: null, newAccount: { id: OTHER_ID, name: 'carteira' } })
    expect(change).toMatchObject({ account: null, expense: { accountId: ACCOUNT_ID } })
    const other = account({ id: OTHER_ID, name: 'Banco' })
    expect(() => renameAccount(other, 'CARTEIRA', [account(), other], NOW)).toThrow('Já existe')
    expect(renameAccount(other, 'banco', [account(), other], NOW).name).toBe('banco')
  })

  it('sugere a conta do último gasto lançado, se ainda estiver ativa', () => {
    const other = account({ id: OTHER_ID, name: 'Banco' })
    const old = save().expense
    const recent: Expense = { ...old, id: OTHER_ID, accountId: OTHER_ID, createdAt: LATER.toISOString() }
    const suggest = (accounts: Account[]) => emptyExpense(ID, [recent, old], accounts, LATER).accountId
    expect(suggest([account(), other])).toBe(OTHER_ID)
    expect(suggest([account(), setAccountArchived(other, true, LATER)])).toBe(ACCOUNT_ID)
    expect(suggest([])).toBeNull()
  })
})

describe('listas e tabelas', () => {
  it('soma só o mês pedido, sem erro de arredondamento', () => {
    const { expense } = save({ amount: '0,10' })
    const many = Array.from({ length: 1000 }, () => expense)
    expect(monthTotal([...many, { ...expense, spentOn: '2026-11-30' }], '2026-12-26')).toBe(10_000)
  })

  it('ordena pelo dia do gasto e, no mesmo dia, pelo lançamento', () => {
    const { expense } = save()
    const a = { ...expense, id: 'a', spentOn: '2026-12-01' }
    const b = { ...expense, id: 'b' }
    const c = { ...expense, id: 'c', createdAt: LATER.toISOString() }
    expect(listExpenses([a, b, c]).map((e) => e.id)).toEqual(['c', 'b', 'a'])
  })

  it('descreve o evento com o valor da tabela', () => {
    const { expense, events } = save()
    expect(describeExpenseEvent(events[0]!, [expense])).toBe('Gasto: R$ 12,50 em Mercado')
    expect(describeExpenseEvent(events[0]!, [])).toBe('Gasto lançado')
    expect(describeExpenseEvent({ ...events[0]!, type: 'habit.checked' }, [expense])).toBeNull()
  })

  it('vai e volta das tabelas sem perder nada', () => {
    const expense = { ...save({ description: 'Feira' }).expense, deletedAt: LATER.toISOString() }
    expect(expensesTable.fromRow(expensesTable.toRow(expense))).toEqual(expense)
    const archived = setAccountArchived(account(), true, NOW)
    expect(accountsTable.fromRow(accountsTable.toRow(archived))).toEqual(archived)
  })
})
