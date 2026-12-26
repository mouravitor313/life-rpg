import { createRegistry, effectiveEvents, scoreEvents, type LifeEvent } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import {
  addDays, checkEvent, checkId, checksByHabit, EMPTY_DRAFT, habitos, habitsTable, isDueToday,
  saveDraft, setArchived, streakOf, today, uncheckEvent, weekStart, type Habit, type HabitDraft,
} from './index.ts'

const ID = '3f2b8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b'
const NOW = new Date('2026-12-26T15:00:00Z') // sábado
const habit = (draft: Partial<HabitDraft> = {}): Habit =>
  saveDraft({ ...EMPTY_DRAFT, name: 'Ler', ...draft }, { id: ID }, NOW)
const set = (...days: string[]) => new Set(days)

describe('marcação', () => {
  it('o mesmo hábito no mesmo dia gera sempre o mesmo id, e dias diferentes não', () => {
    const later = new Date('2026-12-26T20:00:00Z')
    expect(checkEvent(habit(), later, []).id).toBe(checkEvent(habit(), NOW, []).id)
    const ids = Array.from({ length: 3650 }, (_, i) => checkId(ID, addDays('2026-01-01', i)))
    expect(new Set([...ids, ID]).size).toBe(3651)
  })

  it('usa o dia de São Paulo, não o de UTC', () => {
    expect(today(new Date('2026-12-27T01:30:00Z'))).toBe('2026-12-26')
  })

  it('passa na validação do núcleo e pontua só o atributo do hábito', () => {
    const registry = createRegistry([habitos])
    const event = checkEvent(habit({ difficulty: 3, attribute: 'mente' }), NOW, [])
    expect(registry.validate(event)).toMatchObject({ ok: true })
    expect(scoreEvents([event, event], registry)).toMatchObject([{ attribute: 'mente', amount: 30 }])
  })

  it('respeita o teto diário por atributo', () => {
    const events = Array.from({ length: 4 }, (_, i) =>
      checkEvent({ ...habit({ difficulty: 5 }), id: ID.replace(/^3/, String(i)) }, NOW, []))
    const total = scoreEvents(events, createRegistry([habitos])).reduce((s, e) => s + e.amount, 0)
    expect(total).toBe(100)
  })

  it('agrupa os dias marcados por hábito e ignora outros eventos', () => {
    const other = { ...checkEvent(habit(), NOW, []), type: 'demo.habit-checked', payload: { difficulty: 2 } }
    expect(checksByHabit([checkEvent(habit(), NOW, []), other])).toEqual(new Map([[ID, set('2026-12-26')]]))
  })
})

describe('desfazer', () => {
  const registry = createRegistry([habitos])
  const uncheck = (events: LifeEvent[]) => {
    const undo = uncheckEvent(habit(), NOW, events)
    if (!undo) throw new Error('nada para desfazer')
    return undo
  }

  it('tira o dia e o XP; marcar de novo vale uma vez só', () => {
    const events = [checkEvent(habit(), NOW, [])]
    for (let i = 0; i < 3; i++) {
      const undo = uncheck(events)
      expect(registry.validate(undo)).toMatchObject({ ok: true })
      events.push(undo)
      expect(checksByHabit(effectiveEvents(events)).size).toBe(0)
      expect(scoreEvents(events, registry)).toEqual([])

      events.push(checkEvent(habit(), NOW, events))
      expect(checksByHabit(effectiveEvents(events)).get(ID)).toEqual(set('2026-12-26'))
      expect(scoreEvents(events, registry)).toHaveLength(1)
    }
    expect(new Set(events.map((e) => e.id)).size).toBe(7)
  })

  it('repetir o toque, ou agir em dois aparelhos, gera o mesmo id', () => {
    const check = checkEvent(habit(), NOW, [])
    const undo = uncheck([check])
    expect(uncheck([check]).id).toBe(undo.id)
    expect(uncheckEvent(habit(), NOW, [check, undo])).toBeNull()
    const again = checkEvent(habit(), NOW, [check, undo])
    expect(checkEvent(habit(), NOW, [check, undo, again]).id).toBe(again.id)
  })

  it('só desfaz a marcação de hoje', () => {
    const yesterday = checkEvent(habit(), new Date('2026-12-25T15:00:00Z'), [])
    expect(uncheckEvent(habit(), NOW, [yesterday])).toBeNull()
  })
})

describe('sequência', () => {
  const T = '2026-12-26'
  it('diária: hoje em aberto não quebra; um dia perdido quebra e o recorde fica', () => {
    const daily = { kind: 'daily' } as const
    expect(streakOf(daily, set(), T)).toMatchObject({ current: 0, best: 0 })
    expect(streakOf(daily, set('2026-12-24', '2026-12-25'), T).current).toBe(2)
    expect(streakOf(daily, set('2026-12-24', '2026-12-25', T), T).current).toBe(3)
    expect(streakOf(daily, set('2026-12-20', '2026-12-21', '2026-12-22', T), T)).toMatchObject({ current: 1, best: 3 })
    expect(streakOf(daily, set('2026-12-23', '2026-12-24'), T).current).toBe(0)
  })

  it('dias da semana: pula os dias não previstos', () => {
    const f = { kind: 'weekdays', weekdays: [1, 3, 5] } as const
    const mwf = { ...f, weekdays: [...f.weekdays] }
    expect(streakOf(mwf, set('2026-12-21', '2026-12-23', '2026-12-25'), T).current).toBe(3)
    expect(streakOf(mwf, set('2026-12-21', '2026-12-25'), T)).toMatchObject({ current: 1, best: 1 })
  })

  it('N por semana: conta semanas, e a semana em curso não quebra', () => {
    const f = { kind: 'weekly', times: 2 } as const
    expect(weekStart('2026-12-27')).toBe('2026-12-21')
    const two = ['2026-12-08', '2026-12-10', '2026-12-15', '2026-12-20']
    expect(streakOf(f, set(...two), T)).toEqual({ current: 2, best: 2, unit: 'semana' })
    expect(streakOf(f, set(...two, '2026-12-21', '2026-12-22'), T).current).toBe(3)
  })

  it('lista de hoje', () => {
    expect(isDueToday({ kind: 'weekdays', weekdays: [1] }, set(), T)).toBe(false)
    expect(isDueToday({ kind: 'weekdays', weekdays: [6] }, set(), T)).toBe(true)
    const twice = { kind: 'weekly', times: 2 } as const
    expect(isDueToday(twice, set('2026-12-21'), T)).toBe(true)
    expect(isDueToday(twice, set('2026-12-21', '2026-12-22'), T)).toBe(false)
    expect(isDueToday(twice, set('2026-12-21', T), T)).toBe(true)
  })
})

describe('cadastro', () => {
  it('recusa nome vazio, semana sem dias e horário inválido', () => {
    expect(() => habit({ name: '  ' })).toThrow('Dê um nome')
    expect(() => habit({ frequency: { kind: 'weekdays', weekdays: [] } })).toThrow('ao menos um dia')
    expect(() => habit({ reminderTime: '25:00' })).toThrow('HH:MM')
  })

  it('editar mantém id, criação e arquivamento', () => {
    const archived = setArchived(habit(), true, NOW)
    const later = new Date('2026-12-27T15:00:00Z')
    const edited = saveDraft({ ...EMPTY_DRAFT, name: 'Ler mais' }, archived, later)
    expect(edited).toMatchObject({ id: ID, name: 'Ler mais', createdAt: NOW.toISOString(), archivedAt: NOW.toISOString() })
    expect(edited.updatedAt).toBe(later.toISOString())
  })

  it('vai e volta da tabela sem perder nada', () => {
    for (const frequency of [
      { kind: 'daily' }, { kind: 'weekdays', weekdays: [1, 3] }, { kind: 'weekly', times: 3 },
    ] as const) {
      const h = habit({ frequency: 'weekdays' in frequency ? { kind: 'weekdays', weekdays: [1, 3] } : frequency, reminderTime: '07:30' })
      const row = habitsTable.toRow(h)
      expect(habitsTable.fromRow({ ...row, reminder_time: '07:30:00' })).toEqual(h)
    }
  })
})
