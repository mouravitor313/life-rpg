import { createRegistry, effectiveEvents, scoreEvents, type LifeEvent } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import {
  describeLast, describePersonEvent, draftOf, EMPTY_PERSON, historyByPerson, interact, INTERACTION_KINDS, interactionId,
  interactionsTable, parseDate, peopleTable, pessoas, savePerson, setArchived, undoInteraction, type PersonDraft,
} from './index.ts'

const ID = '3f2b8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b'
const NOW = new Date('2026-12-26T15:00:00Z')
const registry = createRegistry([pessoas])
const person = (draft: Partial<PersonDraft> = {}) =>
  savePerson({ ...EMPTY_PERSON, name: 'Pessoa Fictícia', ...draft }, { id: ID }, NOW)

describe('interação', () => {
  it('rende XP só em Vínculos e aparece no histórico da pessoa', () => {
    const { item, events } = interact(ID, 'encontro', NOW, [])
    expect(registry.validate(events[0])).toMatchObject({ ok: true })
    expect(scoreEvents(events, registry)).toMatchObject([{ attribute: 'vinculos', amount: 10 }])
    expect(historyByPerson(events, [item]).get(ID)).toMatchObject([{ id: item.id, kind: 'encontro', day: '2026-12-26' }])
  })

  it('o payload só leva a referência da pessoa, e o schema recusa o resto', () => {
    const event = interact(ID, 'encontro', NOW, []).events[0]!
    expect(event.payload).toEqual({ personId: ID })
    for (const extra of [{ name: 'Pessoa Fictícia' }, { notes: 'x' }, { kind: 'encontro' }]) {
      expect(registry.validate({ ...event, payload: { ...event.payload, ...extra } }).ok).toBe(false)
    }
  })

  it('repetir o toque no mesmo dia gera o mesmo id; outro tipo, dia ou tentativa, não', () => {
    const later = new Date('2026-12-26T20:00:00Z')
    expect(interact(ID, 'ligacao', later, []).item.id).toBe(interact(ID, 'ligacao', NOW, []).item.id)
    const ids = INTERACTION_KINDS.flatMap((kind) =>
      Array.from({ length: 3650 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10))
        .flatMap((day) => [0, 1, 2].map((attempt) => interactionId(ID, kind, day, attempt))))
    expect(new Set([...ids, ID]).size).toBe(ids.length + 1)
  })

  it('usa o dia de São Paulo, não o de UTC', () => {
    const night = new Date('2026-12-27T01:30:00Z')
    expect(interact(ID, 'encontro', night, []).item.id).toBe(interact(ID, 'encontro', NOW, []).item.id)
  })

  it('desfazer tira do histórico e do XP; registrar de novo vale uma vez', () => {
    const log: LifeEvent[] = []
    for (let i = 0; i < 3; i++) {
      const { item, events } = interact(ID, 'mensagem', NOW, log)
      log.push(...events)
      expect(scoreEvents(log, registry)).toHaveLength(1)
      const undo = undoInteraction(ID, item.id, NOW)
      expect(registry.validate(undo)).toMatchObject({ ok: true })
      expect(undoInteraction(ID, item.id, NOW).id).toBe(undo.id)
      log.push(undo)
      expect(scoreEvents(log, registry)).toEqual([])
      expect(historyByPerson(effectiveEvents(log), []).size).toBe(0)
    }
    expect(new Set(log.map((e) => e.id)).size).toBe(6)
  })

  it('respeita o teto diário', () => {
    const events = Array.from({ length: 8 }, (_, i) => interact(ID.replace(/^3/, String(i)), 'encontro', NOW, []).events[0]!)
    expect(scoreEvents(events, registry).reduce((s, e) => s + e.amount, 0)).toBe(50)
  })
})

describe('histórico', () => {
  it('vem do mais recente para o mais antigo e diz há quanto tempo foi', () => {
    const old = interact(ID, 'ligacao', new Date('2026-12-20T15:00:00Z'), [])
    const recent = interact(ID, 'encontro', new Date('2026-12-25T15:00:00Z'), [])
    const entries = historyByPerson([...old.events, ...recent.events], [old.item, recent.item]).get(ID) ?? []
    expect(entries.map((e) => e.kind)).toEqual(['encontro', 'ligacao'])
    expect(describeLast(entries, NOW)).toBe('última interação ontem')
    expect(describeLast(entries.slice(1), NOW)).toBe('última interação há 6 dias')
    expect(describeLast([], NOW)).toBe('nenhuma interação ainda')
  })

  it('descreve o evento com o que houver no aparelho', () => {
    const { item, events: [event] } = interact(ID, 'encontro', NOW, [])
    expect(describePersonEvent(event!, [person()], [item])).toBe('Encontro com Pessoa Fictícia')
    expect(describePersonEvent(event!, [], [])).toBe('Interação')
    expect(describePersonEvent({ ...event!, type: 'habit.checked' }, [], [])).toBeNull()
  })
})

describe('cadastro', () => {
  it('lê datas com e sem ano e recusa as que não existem', () => {
    expect(parseDate('5/3')).toBe('03-05')
    expect(parseDate('05/03/1990')).toBe('1990-03-05')
    const withDate = (date: string) => person({ dates: [{ label: 'Aniversário', date }] })
    expect(withDate('29/02').dates).toEqual([{ label: 'Aniversário', date: '02-29' }])
    for (const bad of ['31/02', '29/02/2025', '13/13', 'amanhã', '']) expect(() => withDate(bad)).toThrow('DD/MM')
    expect(() => person({ dates: [{ label: ' ', date: '05/03' }] })).toThrow('Diga o que é')
    expect(person({ dates: [{ label: '', date: '' }] }).dates).toEqual([])
  })

  it('recusa nome vazio', () => {
    expect(() => person({ name: '  ' })).toThrow('Dê um nome')
  })

  it('editar mantém id, criação e arquivamento, e o rascunho volta igual', () => {
    const archived = setArchived(person({ dates: [{ label: 'Aniversário', date: '05/03/1990' }] }), true, NOW)
    const later = new Date('2026-12-27T15:00:00Z')
    expect(savePerson(draftOf(archived), archived, later)).toEqual({ ...archived, updatedAt: later.toISOString() })
  })

  it('vai e volta das tabelas sem perder nada', () => {
    const p = person({ howMet: 'Num curso', notes: 'Gosta de chá', dates: [{ label: 'Aniversário', date: '05/03' }] })
    expect(peopleTable.fromRow(peopleTable.toRow(p))).toEqual(p)
    const { item } = interact(ID, 'ligacao', NOW, [])
    expect(interactionsTable.fromRow(interactionsTable.toRow(item))).toEqual(item)
  })
})
