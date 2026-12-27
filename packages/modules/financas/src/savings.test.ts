import { createRegistry, effectiveEvents, questProgress, scoreEvents, type LifeEvent } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import { stableId } from './ids.ts'
import {
  describeDepositEvent, describeProgress, depositsTable, draftOfDeposit, draftOfGoal, financas, goalsProgress, goalsTable,
  removeDeposit, saveDeposit, saveGoal, SAVINGS_DAILY_CAP, SAVINGS_DEPOSIT, SAVINGS_XP, setGoalClosed,
  type Deposit, type Goal,
} from './index.ts'

const NOW = new Date('2026-12-26T15:00:00Z')
const LATER = new Date('2026-12-27T15:00:00Z')
const registry = createRegistry([financas])

const goal = saveGoal({ name: ' Viagem ', target: '1.000', dueOn: '2027-06-30' }, { id: stableId('meta') }, NOW)
const deposit = (key: string, amount = '100', now = NOW, to: Goal = goal) =>
  saveDeposit({ ...draftOfDeposit(null, now), amount }, { id: stableId(key) }, to, now)
const xp = (events: readonly LifeEvent[]) => scoreEvents(events, registry).reduce((sum, e) => sum + e.amount, 0)
const progress = (deposits: Deposit[], g: Goal = goal, now = NOW) => goalsProgress([g], deposits, now)[0]!

describe('meta', () => {
  it('guarda nome, alvo em centavos e prazo', () => {
    expect(goal).toMatchObject({ name: 'Viagem', targetCents: 100000, dueOn: '2027-06-30', closedAt: null })
  })

  it('recusa meta sem nome, sem valor, ou com prazo inválido ou passado', () => {
    const save = (part: object) => () =>
      saveGoal({ name: 'Viagem', target: '10', dueOn: '2027-06-30', ...part }, { id: goal.id }, NOW)
    expect(save({ name: '  ' })).toThrow('Dê um nome')
    expect(save({ target: '0' })).toThrow('maior que zero')
    expect(save({ dueOn: '' })).toThrow('data válida')
    expect(save({ dueOn: '2027-02-30' })).toThrow('data válida')
    expect(save({ dueOn: '2026-12-25' })).toThrow('passado')
    expect(save({ dueOn: '2026-12-26' })).not.toThrow()
  })

  it('meta atrasada pode ser renomeada, mas não ganhar outro prazo passado', () => {
    const after = new Date('2027-08-01T15:00:00Z')
    expect(saveGoal({ ...draftOfGoal(goal), name: 'Praia' }, goal, after)).toMatchObject({ id: goal.id, name: 'Praia', createdAt: goal.createdAt })
    expect(() => saveGoal({ ...draftOfGoal(goal), dueOn: '2027-07-01' }, goal, after)).toThrow('passado')
  })
})

describe('aporte', () => {
  it('avança a meta e gera um evento válido, só com ids, que rende XP de Riqueza', () => {
    const { deposit: saved, events } = deposit('a', '250,50')
    expect(progress([saved])).toMatchObject({ savedCents: 25050, missingCents: 74950, percent: 25, reached: false })
    expect(events).toHaveLength(1)
    expect(registry.validate(events[0])).toMatchObject({ ok: true })
    expect(events[0]).toMatchObject({ id: saved.id, type: 'savings.deposit' })
    expect(events[0]!.payload).toEqual({ depositId: saved.id, goalId: goal.id })
    for (const extra of [{ amountCents: 25050 }, { name: 'Viagem' }]) {
      expect(registry.validate({ ...events[0], payload: { ...events[0]!.payload, ...extra } })).toMatchObject({ ok: false })
    }
    expect(scoreEvents(events, registry)).toMatchObject([{ attribute: 'riqueza', amount: SAVINGS_XP, rule: 'financas/aporte' }])
  })

  it('toque duplo ou reenvio não conta duas vezes', () => {
    const first = deposit('a')
    const second = deposit('a', '100', new Date(NOW.getTime() + 200))
    expect(second.events[0]!.id).toBe(first.events[0]!.id)
    expect(xp([...first.events, ...second.events, ...first.events])).toBe(SAVINGS_XP)
    // As tabelas gravam por id: a segunda linha substitui a primeira.
    expect(second.deposit.id).toBe(first.deposit.id)
  })

  it('cada aporte rende, até o teto do dia; no dia seguinte volta a render', () => {
    const today = ['a', 'b', 'c', 'd', 'e'].flatMap((key) => deposit(key).events)
    expect([1, 2, 3, 4, 5].map((n) => xp(today.slice(0, n)))).toEqual([20, 40, 60, 60, 60])
    expect(SAVINGS_DAILY_CAP).toBe(60)
    expect(xp([...today, ...deposit('f', '1', LATER).events])).toBe(80)
  })

  it('lançar com data antiga não burla o teto: vale o dia do registro', () => {
    const events = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].flatMap(
      (day) => saveDeposit({ amount: '1', depositedOn: day }, { id: stableId(day) }, goal, NOW).events,
    )
    expect(xp(events)).toBe(SAVINGS_DAILY_CAP)
  })

  it('corrigir muda o progresso e mantém o evento e o XP', () => {
    const first = deposit('a')
    // O Postgres devolve a data em outro formato.
    const stored = { ...first.deposit, createdAt: '2026-12-26T15:00:00+00:00' }
    const edited = saveDeposit({ amount: '30', depositedOn: '2026-12-20' }, stored, goal, LATER)
    expect(edited.deposit).toMatchObject({ id: stored.id, amountCents: 3000, depositedOn: '2026-12-20', goalId: goal.id })
    expect(edited.events).toEqual(first.events)
    expect(progress([edited.deposit]).savedCents).toBe(3000)
  })

  it('excluir tira do progresso e desfaz o XP; repetir gera os mesmos eventos', () => {
    const { deposit: saved, events } = deposit('a')
    const removed = removeDeposit(saved, NOW)
    for (const e of removed.events) expect(registry.validate(e)).toMatchObject({ ok: true })
    const again = removeDeposit(saved, LATER)
    expect(again.events.map((e) => e.id)).toEqual(removed.events.map((e) => e.id))
    const history = [...events, ...removed.events, ...again.events]
    expect(effectiveEvents(history)).toEqual([])
    expect(xp(history)).toBe(0)
    expect(progress([removed.deposit])).toMatchObject({ savedCents: 0, deposits: [] })
  })

  it('excluir libera o teto para outro aporte do mesmo dia', () => {
    const all = ['a', 'b', 'c', 'd'].map((key) => deposit(key))
    const history = [...all.flatMap((c) => c.events), ...removeDeposit(all[0]!.deposit, NOW).events]
    expect(xp(history)).toBe(60)
  })

  it('recusa valor inválido, dia futuro e meta encerrada', () => {
    expect(() => deposit('a', '')).toThrow('Informe o valor')
    expect(() => deposit('a', '-5')).toThrow('Use um valor')
    expect(() => saveDeposit({ amount: '1', depositedOn: '2026-12-27' }, { id: goal.id }, goal, NOW)).toThrow('futuro')
    expect(() => saveDeposit({ amount: '1', depositedOn: '' }, { id: goal.id }, goal, NOW)).toThrow('data válida')
    expect(() => deposit('a', '1', NOW, setGoalClosed(goal, true, NOW))).toThrow('encerrada')
  })

  it('usa o dia de São Paulo, não o de UTC', () => {
    // 23h30 do dia 26 em São Paulo; em UTC já é dia 27.
    const night = new Date('2026-12-27T02:30:00Z')
    const on = (depositedOn: string) => saveDeposit({ amount: '1', depositedOn }, { id: stableId('noite') }, goal, night)
    expect(draftOfDeposit(null, night).depositedOn).toBe('2026-12-26')
    expect(on('2026-12-26').deposit.depositedOn).toBe('2026-12-26')
    expect(() => on('2026-12-27')).toThrow('futuro')
    // O teto também vira à meia-noite de São Paulo: 02h30 UTC ainda é o dia 26; 03h00 já é o 27.
    const three = ['a', 'b', 'c'].flatMap((key) => deposit(key).events)
    expect(xp([...three, ...deposit('d', '1', night).events])).toBe(60)
    expect(xp([...three, ...deposit('d', '1', new Date('2026-12-27T03:00:00Z')).events])).toBe(80)
  })

  it('recusa ano digitado errado, mas ainda lê o que já foi gravado', () => {
    const on = (depositedOn: string) => () => saveDeposit({ amount: '1', depositedOn }, { id: stableId('ano') }, goal, NOW)
    for (const day of ['0000-12-26', '0226-12-26', '1999-12-31']) expect(on(day), day).toThrow('Confira o ano')
    expect(on('2000-01-01')).not.toThrow()
    const row = { ...depositsTable.toRow(deposit('a').deposit), deposited_on: '0226-12-26' }
    expect(depositsTable.fromRow(row).depositedOn).toBe('0226-12-26')
  })

  it('avança uma missão, e só a da meta escolhida quando há filtro', () => {
    const other = { ...goal, id: stableId('outra') }
    const events = [deposit('a'), deposit('b', '1', NOW, other)].flatMap((c) => c.events)
    const quest = (match?: (e: LifeEvent) => boolean) =>
      questProgress(
        { id: 'q', title: 'Poupar', kind: 'secundaria', startsAt: '2026-12-01T00:00:00Z',
          objectives: [{ id: 'o', title: 'Aportes', eventType: SAVINGS_DEPOSIT, count: 5, ...(match && { match }) }] },
        events,
      ).objectives[0]!.current
    expect(quest()).toBe(2)
    expect(quest((e) => e.payload['goalId'] === goal.id)).toBe(1)
  })
})

describe('progresso', () => {
  it('só chega a 100% com o alvo atingido, e passar dele não estoura a barra', () => {
    expect(progress([deposit('a', '999,99').deposit])).toMatchObject({ percent: 99, reached: false, missingCents: 1 })
    expect(progress([deposit('a', '1000').deposit])).toMatchObject({ percent: 100, reached: true, missingCents: 0 })
    expect(progress([deposit('a', '5000').deposit])).toMatchObject({ percent: 100, savedCents: 500000, missingCents: 0 })
  })

  it('descreve o que falta, o atraso e a meta alcançada', () => {
    const after = new Date('2027-07-01T15:00:00Z')
    const part = [deposit('a', '600').deposit]
    expect(describeProgress(progress(part))).toBe('Faltam R$ 400,00 até 30/06/2027')
    expect(progress(part, goal, new Date('2027-06-30T15:00:00Z')).late).toBe(false)
    expect(describeProgress(progress(part, goal, after))).toBe('Faltam R$ 400,00. O prazo era 30/06/2027')
    expect(describeProgress(progress([deposit('a', '1000').deposit], goal, after))).toBe('Meta alcançada')
  })

  it('aporte que chega antes da meta espera por ela, sem quebrar a tela', () => {
    const { deposit: saved, events } = deposit('a')
    expect(goalsProgress([], [saved], NOW)).toEqual([])
    expect(describeDepositEvent(events[0]!, [saved], [])).toBe('Aporte: R$ 100,00')
    expect(progress([saved]).savedCents).toBe(10000)
  })

  it('encerrar guarda aportes e XP, e reabrir volta ao que era', () => {
    const { deposit: saved, events } = deposit('a')
    const closed = setGoalClosed(goal, true, LATER)
    const active = { ...goal, id: stableId('ativa'), dueOn: '2028-01-01' }
    expect(goalsProgress([closed, active], [saved], LATER).map((p) => [p.goal.id, p.savedCents])).toEqual([
      [active.id, 0], [closed.id, 10000],
    ])
    expect(xp(events)).toBe(SAVINGS_XP)
    expect(setGoalClosed(closed, false, NOW)).toEqual(goal)
  })
})

describe('histórico e tabelas', () => {
  it('descreve o evento com o valor e o nome das tabelas', () => {
    const { deposit: saved, events } = deposit('a')
    expect(describeDepositEvent(events[0]!, [saved], [goal])).toBe('Aporte: R$ 100,00 em Viagem')
    expect(describeDepositEvent(events[0]!, [], [goal])).toBe('Aporte na poupança')
    expect(describeDepositEvent({ ...events[0]!, type: 'expense.logged' }, [saved], [goal])).toBeNull()
  })

  it('vai e volta das tabelas sem perder nada', () => {
    const closed = setGoalClosed(goal, true, LATER)
    expect(goalsTable.fromRow(goalsTable.toRow(closed))).toEqual(closed)
    const removed = removeDeposit(deposit('a').deposit, LATER).deposit
    expect(depositsTable.fromRow(depositsTable.toRow(removed))).toEqual(removed)
  })
})
