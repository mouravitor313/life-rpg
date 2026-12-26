import { createRegistry, scoreEvents } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import {
  capture, complete, discard, EMPTY_ITEM, gtd, gtdEvent, gtdTable, isReviewed, isStuck, nextOccurrence, openIn,
  parseReminder, reminderParts, restore, reviewEvent, saveItem, toggleFocus, upcomingReminders, weekOf,
  type GtdItem, type ItemDraft,
} from './index.ts'

const uuid = (n: number) => `3f2b8c1e-5a4d-4e6f-9a7b-${String(n).padStart(12, '0')}`
const NOW = new Date(2026, 11, 26, 12, 0) // sábado, no relógio local
const local = (...p: [number, number, number, number, number]) => new Date(...p).toISOString()
const types = (c: { events: { type: string }[] }) => c.events.map((e) => e.type)
const make = (n: number, draft: Partial<ItemDraft> = {}): GtdItem =>
  saveItem({ ...EMPTY_ITEM, title: `Item ${n}`, ...draft }, { id: uuid(n) }, [], NOW).item
const inbox = (n: number) => capture(`Item ${n}`, uuid(n), NOW).item
const registry = createRegistry([gtd])
const xp = (events: Parameters<typeof scoreEvents>[0]) => scoreEvents(events, registry).reduce((s, e) => s + e.amount, 0)

describe('captura', () => {
  it('primeira linha vira título e o resto vira nota', () => {
    const { item, events } = capture('  Artigo bom\nhttps://exemplo.com/a  ', uuid(1), NOW)
    expect(item).toMatchObject({ title: 'Artigo bom', notes: 'https://exemplo.com/a', list: 'inbox' })
    expect(events).toHaveLength(1)
    expect(xp(events)).toBe(0)
  })

  it('texto longo não perde nada e texto vazio é recusado', () => {
    const long = 'x'.repeat(500)
    const { item } = capture(long, uuid(1), NOW)
    expect(item.title).toHaveLength(200)
    expect(item.notes).toBe(long)
    expect(() => capture(' \n ', uuid(1), NOW)).toThrow('Escreva o que é')
  })
})

describe('processamento', () => {
  it('só o último item da caixa gera inbox.zero', () => {
    const [a, b] = [inbox(1), inbox(2)]
    const first = discard(a, [a, b], NOW)
    expect(types(first)).toEqual(['inbox.processed'])
    const second = saveItem({ ...EMPTY_ITEM, title: 'B' }, b, [first.item, b], NOW)
    expect(types(second)).toEqual(['inbox.processed', 'inbox.zero'])
    expect(xp(second.events)).toBe(20)
  })

  it('menos de dois minutos: processa e conclui de uma vez', () => {
    const a = inbox(1)
    const done = complete(a, [a], NOW)
    expect(types(done)).toEqual(['inbox.processed', 'inbox.zero', 'task.completed'])
    expect(done.item).toMatchObject({ list: 'next', completedAt: NOW.toISOString() })
  })

  it('editar sem tirar da caixa não conta como processar', () => {
    const a = inbox(1)
    expect(saveItem({ ...EMPTY_ITEM, title: 'Outro', list: 'inbox' }, a, [a], NOW).events).toEqual([])
  })

  it('limpa os campos que não valem na lista e exige os que valem', () => {
    const p = uuid(9)
    expect(make(1, { list: 'someday', context: 'casa', waitingFor: 'Ana', projectId: p })).toMatchObject({
      context: null, waitingFor: null, projectId: p,
    })
    expect(() => make(1, { list: 'waiting', waitingFor: ' ' })).toThrow('esperando')
    expect(() => make(1, { list: 'calendar' })).toThrow('data e hora')
    expect(() => make(1, { repeat: 'daily' })).toThrow('Para repetir')
  })
})

describe('conclusão', () => {
  it('pontua pela dificuldade no atributo da tarefa, e refazer não pontua de novo', () => {
    const t = make(1, { difficulty: 3, attribute: 'mente' })
    const first = complete(t, [t], NOW)
    const again = complete(restore(first.item, NOW).item, [], new Date(NOW.getTime() + 60_000))
    expect(again.events[0]?.id).toBe(first.events[0]?.id)
    expect(scoreEvents([...first.events, ...again.events], registry)).toMatchObject([{ attribute: 'mente', amount: 30 }])
  })

  it('tarefa que se repete continua aberta e cada vez conta', () => {
    const t = make(1, { list: 'calendar', remindAt: local(2026, 11, 20, 9, 0), repeat: 'daily' })
    const first = complete(t, [t], NOW)
    expect(first.item).toMatchObject({ completedAt: null, remindAt: local(2026, 11, 27, 9, 0) })
    const second = complete(first.item, [first.item], NOW)
    expect(second.item.remindAt).toBe(local(2026, 11, 28, 9, 0))
    expect(second.events[0]?.id).not.toBe(first.events[0]?.id)
  })

  it('a mesma repetição tem o mesmo id, venha a data do aparelho ou do banco', () => {
    const t = make(1, { remindAt: '2026-12-20T12:00:00.000Z', repeat: 'daily' })
    const fromDb = { ...t, remindAt: '2026-12-20T12:00:00+00:00' }
    expect(complete(fromDb, [], NOW).events[0]?.id).toBe(complete(t, [], NOW).events[0]?.id)
  })

  it('projeto só fecha sem ações abertas, e parado é o que não tem próxima ação', () => {
    const project = make(1, { list: 'project' })
    const someday = make(2, { list: 'someday', projectId: project.id })
    const action = make(3, { projectId: project.id })
    expect(isStuck([project, someday], project.id)).toBe(true)
    expect(isStuck([project, action], project.id)).toBe(false)
    expect(() => complete(project, [project, action], NOW)).toThrow('1 item aberto')
    expect(() => discard(project, [project, action], NOW)).toThrow('ações abertas')
    const done = complete(project, [project, complete(action, [], NOW).item], NOW)
    expect(scoreEvents(done.events, registry)).toMatchObject([{ attribute: 'oficio', amount: 50 }])
  })

  it('todos os eventos passam na validação do núcleo', () => {
    const a = inbox(1)
    const project = make(2, { list: 'project' })
    const events = [
      ...capture('x', uuid(1), NOW).events, ...complete(a, [a], NOW).events,
      ...complete(project, [], NOW).events, reviewEvent(NOW),
    ]
    expect(new Set(events.map((e) => e.type)).size).toBe(Object.keys(gtd.events).length)
    for (const e of events) expect(registry.validate(e)).toMatchObject({ ok: true })
  })

  it('ids derivados não colidem', () => {
    const ids = Array.from({ length: 20_000 }, (_, i) => gtdEvent('task.completed', `${uuid(i)}|`, {}, NOW).id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('lembretes', () => {
  it('mensal no dia 31 usa o último dia do mês curto e volta ao 31', () => {
    const base = make(1, { remindAt: local(2027, 0, 31, 9, 0), repeat: 'monthly' })
    expect(base.repeatDay).toBe(31)
    const feb = nextOccurrence(base, NOW)
    expect(feb).toBe(local(2027, 1, 28, 9, 0))
    expect(nextOccurrence({ ...base, remindAt: feb }, NOW)).toBe(local(2027, 2, 31, 9, 0))
    const edited = saveItem({ ...EMPTY_ITEM, title: 'y', remindAt: feb, repeat: 'monthly' }, { ...base, remindAt: feb!.replace('.000Z', '+00:00') }, [], NOW)
    expect(edited.item.repeatDay).toBe(31)
  })

  it('agenda só o futuro; repetição atrasada segue tocando', () => {
    const past = local(2026, 11, 20, 9, 0)
    expect(upcomingReminders(make(1, { remindAt: past }), NOW)).toEqual([])
    const weekly = make(1, { remindAt: past, repeat: 'weekly' })
    expect(upcomingReminders(weekly, NOW, 2)).toEqual([local(2026, 11, 27, 9, 0), local(2027, 0, 3, 9, 0)])
    const future = local(2026, 11, 30, 9, 0)
    expect(upcomingReminders(make(1, { remindAt: future, repeat: 'daily' }), NOW, 2)).toEqual([future, local(2026, 11, 31, 9, 0)])
    expect(upcomingReminders(discard(weekly, [], NOW).item, NOW)).toEqual([])
  })

  it('lê a data digitada', () => {
    expect(parseReminder('5/1', '730', NOW)).toBe(local(2027, 0, 5, 7, 30))
    expect(parseReminder('31/12', '', NOW)).toBe(local(2026, 11, 31, 9, 0))
    expect(parseReminder('', '', NOW)).toBeNull()
    expect(() => parseReminder('', '10:00', NOW)).toThrow('data')
    expect(() => parseReminder('31/02/2027', '10:00', NOW)).toThrow('não existe')
    expect(() => parseReminder('1/1', '25:00', NOW)).toThrow('HH:MM')
    expect(reminderParts(local(2027, 0, 5, 7, 30))).toEqual({ date: '05/01/2027', time: '07:30' })
  })
})

describe('listas e revisão', () => {
  it('prioridade vem primeiro, depois data; concluída perde a estrela', () => {
    const [a, b, c] = [make(1), make(2, { remindAt: local(2027, 0, 1, 9, 0) }), make(3)]
    const star = toggleFocus(c, NOW).item
    expect(openIn([a, b, star], 'next').map((i) => i.id)).toEqual([c.id, b.id, a.id])
    expect(complete(star, [], NOW).item.focus).toBe(false)
  })

  it('uma revisão por semana, de segunda a domingo', () => {
    expect(weekOf(new Date('2026-12-28T02:00:00Z'))).toBe('2026-12-21') // ainda domingo em São Paulo
    const done = [reviewEvent(new Date('2026-12-26T12:00:00Z'))]
    expect(isReviewed(done, new Date('2026-12-27T12:00:00Z'))).toBe(true)
    expect(isReviewed(done, new Date('2026-12-28T12:00:00Z'))).toBe(false)
    expect(xp([...done, reviewEvent(new Date('2026-12-27T12:00:00Z'))])).toBe(50)
  })

  it('vai e volta da tabela sem perder nada', () => {
    const item = make(1, { list: 'waiting', waitingFor: 'Ana', remindAt: local(2027, 0, 31, 9, 0), repeat: 'monthly', notes: 'n' })
    expect(gtdTable.fromRow(gtdTable.toRow(item))).toEqual(item)
    expect(gtdTable.columns.split(', ')).toEqual(Object.keys(gtdTable.toRow(item)))
  })
})
