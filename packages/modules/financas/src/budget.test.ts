import { createRegistry, effectiveEvents, scoreEvents, type LifeEvent } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import { stableId } from './ids.ts'
import {
  addMonths, barPercent, budgetMonth, budgetMonths, budgetsTable, closeMonth, describeBudgetEvent, draftOfLimits,
  financas, limitsOf, monthLabel, monthTotal, saveLimits, type Budget, type Expense,
} from './index.ts'

const NOV = new Date('2026-11-10T15:00:00Z')
const DEC = new Date('2026-12-02T15:00:00Z')
const LATER = new Date('2026-12-05T15:00:00Z')
const registry = createRegistry([financas])

let next = 0
const expense = (category: string, amountCents: number, spentOn = '2026-11-15', part: Partial<Expense> = {}): Expense => ({
  id: stableId(`gasto-${next++}`), amountCents, category, accountId: stableId('conta'), description: '', spentOn,
  deletedAt: null, createdAt: NOV.toISOString(), updatedAt: NOV.toISOString(), ...part,
})
const budgets = saveLimits({ mercado: '500', lazer: '100,50' }, [], NOV)
const xp = (events: readonly LifeEvent[]) => scoreEvents(events, registry).reduce((sum, e) => sum + e.amount, 0)

/** Fecha e devolve o histórico com os eventos novos, como o app faz. */
const close = (expenses: Expense[], events: LifeEvent[], now = DEC, limits: Budget[] = budgets) =>
  [...events, ...closeMonth('2026-11', { expenses, budgets: limits, events }, now)]

describe('limites', () => {
  it('valem do mês em que foram definidos em diante, sem mudar os anteriores', () => {
    const all = [...budgets, ...saveLimits({ mercado: '600', lazer: '' }, budgets, DEC)]
    expect(limitsOf(all, '2026-10').size).toBe(0)
    expect(Object.fromEntries(limitsOf(all, '2026-11'))).toEqual({ mercado: 50000, lazer: 10050 })
    expect(Object.fromEntries(limitsOf([...all].reverse(), '2027-03'))).toEqual({ mercado: 60000 })
  })

  it('grava só o que mudou, sempre na mesma linha do mês', () => {
    const draft = draftOfLimits(budgets, NOV)
    expect(draft).toMatchObject({ mercado: '500,00', lazer: '100,50', moradia: '' })
    expect(saveLimits(draft, budgets, LATER)).toEqual([])
    const [changed, ...others] = saveLimits({ ...draft, mercado: '550' }, budgets, new Date('2026-11-20T12:00:00Z'))
    expect(others).toEqual([])
    expect(changed).toMatchObject({ id: budgets[0]!.id, limitCents: 55000, createdAt: NOV.toISOString() })
    expect(saveLimits({ mercado: '1' }, [], NOV)[0]!.id).toBe(budgets[0]!.id)
  })

  it('diz qual categoria tem valor inválido', () => {
    expect(() => saveLimits({ lazer: 'abc' }, [], NOV)).toThrow('Lazer: Use um valor')
    expect(() => saveLimits({ lazer: '0' }, [], NOV)).toThrow('Lazer: O valor precisa')
  })

  it('categoria com limite vinda de um app mais novo continua editável', () => {
    const unknown = [{ ...budgets[0]!, category: 'pets' }]
    expect(draftOfLimits(unknown, NOV)).toMatchObject({ pets: '500,00' })
  })

  it('vai e volta da tabela sem perder nada', () => {
    const removed = saveLimits({ lazer: '' }, budgets, DEC)[0]!
    for (const b of [...budgets, removed]) expect(budgetsTable.fromRow(budgetsTable.toRow(b))).toEqual(b)
    expect(budgetsTable.toRow(removed)).toMatchObject({ month: '2026-12-01', limit_cents: null })
  })
})

describe('totais', () => {
  it('batem com os lançamentos: a soma das linhas é o total do mês', () => {
    const expenses = [
      expense('mercado', 10), expense('mercado', 20), expense('moradia', 150000), expense('pets', 999),
      expense('mercado', 5000, '2026-11-01'), expense('mercado', 7000, '2026-11-30'),
      expense('mercado', 1, '2026-10-31'), expense('mercado', 1, '2026-12-01'),
      expense('lazer', 4000, '2026-11-15', { deletedAt: DEC.toISOString() }),
    ]
    const view = budgetMonth('2026-11', { expenses, budgets, events: [] }, NOV)
    expect(view.lines).toEqual([
      { category: 'mercado', spentCents: 12030, limitCents: 50000 },
      { category: 'lazer', spentCents: 0, limitCents: 10050 },
      { category: 'moradia', spentCents: 150000, limitCents: null },
      { category: 'pets', spentCents: 999, limitCents: null },
    ])
    expect(view.spentCents).toBe(monthTotal(expenses, '2026-11-15'))
    expect(view.result).toEqual({ budgeted: 2, within: 2 })
  })

  it('gastar exatamente o limite conta como dentro; um centavo a mais, não', () => {
    const within = (cents: number) =>
      budgetMonth('2026-11', { expenses: [expense('lazer', cents)], budgets, events: [] }, NOV).result.within
    expect(within(10050)).toBe(2)
    expect(within(10051)).toBe(1)
  })

  it('a barra só enche no limite', () => {
    const percent = (spentCents: number) => barPercent({ category: 'lazer', spentCents, limitCents: 1000 })
    expect([0, 999, 1000, 5000].map(percent)).toEqual([0, 99, 100, 100])
  })
})

describe('fechamento', () => {
  it('gera um evento válido, sem valores em dinheiro, e 100 XP de Riqueza', () => {
    const events = close([expense('mercado', 40000)], [])
    expect(events).toHaveLength(1)
    expect(registry.validate(events[0])).toMatchObject({ ok: true })
    expect(events[0]).toMatchObject({ type: 'budget.month.closed', payload: { month: '2026-11', budgeted: 2, within: 2 } })
    expect(registry.validate({ ...events[0], payload: { ...events[0]!.payload, spentCents: 1 } })).toMatchObject({ ok: false })
    expect(scoreEvents(events, registry)).toMatchObject([{ attribute: 'riqueza', amount: 100 }])
    expect(describeBudgetEvent(events[0]!)).toBe('Orçamento de novembro de 2026: 2 de 2 categorias dentro do limite')
  })

  it('mês com alguma categoria estourada fecha sem XP', () => {
    const events = close([expense('lazer', 20000)], [])
    expect(events[0]!.payload).toEqual({ month: '2026-11', budgeted: 2, within: 1 })
    expect(xp(events)).toBe(0)
  })

  it('fechar duas vezes não duplica o evento nem o XP', () => {
    const once = close([], [])
    expect(close([], once, LATER)).toEqual(once)
    // Outro aparelho, sem internet, que ainda não viu o primeiro fechamento.
    const other = close([], [], LATER)
    expect(other[0]!.id).toBe(once[0]!.id)
    expect(xp([...once, ...other])).toBe(100)
  })

  it('recusa o mês em curso e o mês sem limite', () => {
    const data = { expenses: [], budgets, events: [] }
    expect(() => closeMonth('2026-12', data, DEC)).toThrow('não acabou')
    expect(() => closeMonth('2026-10', data, DEC)).toThrow('Nenhuma categoria')
  })

  it('o mês vira no fuso de São Paulo', () => {
    const status = (iso: string) => budgetMonth('2026-11', { expenses: [], budgets, events: [] }, new Date(iso)).status
    expect(status('2026-12-01T02:59:00Z')).toBe('current')
    expect(status('2026-12-01T03:00:00Z')).toBe('ready')
  })
})

describe('gasto alterado depois do fechamento', () => {
  const status = (expenses: Expense[], events: LifeEvent[]) =>
    budgetMonth('2026-11', { expenses, budgets, events }, LATER).status

  it('mudança que não altera o resultado não pede nada', () => {
    const events = close([expense('mercado', 100)], [])
    expect(status([expense('mercado', 200)], events)).toBe('closed')
  })

  it('lançar, corrigir ou excluir não mexe no XP até o fechamento ser refeito', () => {
    const over = expense('lazer', 20000)
    const good = close([], [])
    expect(status([over], good)).toBe('changed')
    expect(xp(good)).toBe(100)

    const redone = close([over], good, LATER)
    for (const e of redone) expect(registry.validate(e)).toMatchObject({ ok: true })
    expect(effectiveEvents(redone)).toHaveLength(1)
    expect(xp(redone)).toBe(0)
    expect(status([over], redone)).toBe('closed')

    // Corrigido para dentro do limite e, depois, excluído: volta a render, uma vez só.
    const fixed = close([{ ...over, amountCents: 2000 }], redone, LATER)
    expect(xp(fixed)).toBe(100)
    expect(status([{ ...over, deletedAt: LATER.toISOString() }], fixed)).toBe('closed')
    expect(new Set(fixed.map((e) => e.id)).size).toBe(5)
  })

  it('refazer em dois aparelhos sem internet gera os mesmos ids', () => {
    const over = expense('lazer', 20000)
    const good = close([], [])
    const ids = (now: Date) => close([over], good, now).map((e) => e.id)
    expect(ids(DEC)).toEqual(ids(LATER))
  })
})

describe('meses', () => {
  it('lista do primeiro mês com limite até o atual', () => {
    const list = budgetMonths({ expenses: [], budgets, events: [] }, new Date('2027-01-05T15:00:00Z'))
    expect(list.map((m) => [m.month, m.status])).toEqual([['2026-11', 'ready'], ['2026-12', 'ready'], ['2027-01', 'current']])
    expect(budgetMonths({ expenses: [], budgets: [], events: [] }, NOV).map((m) => m.month)).toEqual(['2026-11'])
  })

  it('vira o ano nos dois sentidos', () => {
    expect([addMonths('2026-12', 1), addMonths('2027-01', -1), addMonths('2026-11', 14)]).toEqual(['2027-01', '2026-12', '2028-01'])
    expect(monthLabel('2027-03')).toBe('março de 2027')
  })

  it('ids derivados são UUIDs válidos e não colidem', () => {
    const keys = Array.from({ length: 20000 }, (_, i) => `financas/budget/c${i % 40}/${addMonths('2026-01', Math.floor(i / 40))}`)
    const ids = new Set(keys.map(stableId))
    expect(ids.size).toBe(keys.length)
    expect(budgets.every((b) => b.id[14] === '8')).toBe(true)
  })
})
