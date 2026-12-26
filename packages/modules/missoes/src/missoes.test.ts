import { createRegistry, scoreEvents, type LifeEvent } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import {
  abandonQuest, closedQuests, completeQuest, draftOfQuest, emptyObjective, emptyQuest, missoes, openQuests,
  parentOptions, parseDay, pickSource, questsTable, saveQuest, sourceKey, toggleObjective, toggleWeekly, viewQuest,
  weeklyQuest, weeklyQuestId,
  type ObjectiveDraft, type QuestDraft, type QuestRecord,
} from './index.ts'

const uuid = (n: number) => `3f2b8c1e-5a4d-4e6f-9a7b-${String(n).padStart(12, '0')}`
const NOW = new Date('2026-12-26T15:00:00Z') // 12h em São Paulo
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000)
const registry = createRegistry([missoes])
const xp = (events: LifeEvent[]) => scoreEvents(events, registry).reduce((sum, e) => sum + e.amount, 0)

const manual = (n: number, part: Partial<ObjectiveDraft> = {}) => ({ ...emptyObjective(uuid(n)), title: `Passo ${n}`, ...part })
const counted = (n: number, target: number, match: Record<string, unknown> | null = null) =>
  manual(n, { eventType: 'habit.checked', target, match })
const make = (n: number, part: Partial<QuestDraft> = {}, quests: QuestRecord[] = []) =>
  saveQuest({ ...emptyQuest(uuid(n * 100), NOW), title: `Missão ${n}`, objectives: [manual(n * 100)], ...part }, { id: uuid(n) }, quests, NOW)
const check = (n: number, at: string, habitId = 'ler'): LifeEvent => ({
  id: uuid(9000 + n), module: 'habitos', type: 'habit.checked', occurredAt: at, payload: { habitId }, source: 'manual',
})
const view = (q: QuestRecord, quests = [q], events: LifeEvent[] = [], now = NOW) => viewQuest(q, quests, events, now)

describe('criar e editar', () => {
  it('criar gera um evento válido, sem XP; editar não gera evento', () => {
    const { quest, events } = make(1)
    expect(events.map((e) => e.type)).toEqual(['quest.created'])
    expect(registry.validate(events[0]).ok).toBe(true)
    expect(xp(events)).toBe(0)
    const edited = saveQuest({ ...draftOfQuest(quest), title: 'Outro' }, quest, [quest], later(1))
    expect(edited.events).toEqual([])
    expect(edited.quest).toMatchObject({ title: 'Outro', createdAt: quest.createdAt })
  })

  it('a janela cobre os dois dias por inteiro, no fuso do app', () => {
    const { quest } = make(1, { startDay: '2026-12-21', endDay: '2026-12-27' })
    expect(quest).toMatchObject({ startsAt: '2026-12-21T03:00:00.000Z', endsAt: '2026-12-28T03:00:00.000Z' })
    expect(draftOfQuest(quest)).toMatchObject({ startDay: '2026-12-21', endDay: '2026-12-27' })
  })

  it('recusa missão incompleta ou com prazo impossível', () => {
    expect(() => make(1, { title: ' ' })).toThrow('título à missão')
    expect(() => make(1, { objectives: [] })).toThrow('objetivo obrigatório')
    expect(() => make(1, { objectives: [manual(1, { optional: true })] })).toThrow('objetivo obrigatório')
    expect(() => make(1, { objectives: [manual(1, { title: '' })] })).toThrow('Todo objetivo')
    expect(() => make(1, { objectives: [counted(1, 0)] })).toThrow('pelo menos 1')
    expect(() => make(1, { startDay: '2026-12-26', endDay: '2026-12-25' })).toThrow('antes do começo')
  })

  it('editar mantém o que já foi marcado à mão', () => {
    const { quest } = toggleObjective(view(make(1).quest), uuid(100), NOW)
    const draft = draftOfQuest(quest)
    const edited = saveQuest({ ...draft, objectives: [...draft.objectives, manual(2)] }, quest, [quest], NOW).quest
    expect(edited.objectives.map((o) => o.doneAt !== null)).toEqual([true, false])
  })
})

describe('progresso e conclusão', () => {
  it('conta só eventos da janela que casam com o filtro', () => {
    const { quest } = make(1, { startDay: '2026-12-21', endDay: '2026-12-27', objectives: [counted(1, 2, { habitId: 'ler' })] })
    const events = [
      check(1, '2026-12-21T02:59:00Z'), check(2, '2026-12-22T12:00:00Z'),
      check(3, '2026-12-23T12:00:00Z', 'outro'), check(4, '2026-12-28T03:00:00Z'),
    ]
    expect(view(quest, [quest], events)).toMatchObject({ status: 'active', objectives: [{ current: 1, target: 2 }] })
    const ready = view(quest, [quest], [...events, check(5, '2026-12-24T12:00:00Z')], later(10))
    expect(ready.status).toBe('ready') // cumprida no prazo: ainda dá para concluir depois
  })

  it('só conclui quando está pronta, e concluir duas vezes rende uma vez', () => {
    const { quest } = make(1)
    expect(() => completeQuest(view(quest), NOW)).toThrow('Ainda faltam')
    const ready = view(toggleObjective(view(quest), uuid(100), NOW).quest)
    const [a, b] = [completeQuest(ready, NOW), completeQuest(ready, later(1))]
    expect(registry.validate(a.events[0]).ok).toBe(true)
    expect(xp([...a.events, ...b.events])).toBe(50)
    expect(view(a.quest).status).toBe('done')
    expect(() => saveQuest(draftOfQuest(a.quest), a.quest, [a.quest], NOW)).toThrow('não pode ser editada')
  })

  it('opcionais rendem até metade a mais', () => {
    const { quest } = make(1, { kind: 'principal', objectives: [manual(1), manual(2, { optional: true }), manual(3, { optional: true })] })
    let v = view(toggleObjective(view(quest), uuid(1), NOW).quest)
    expect(v).toMatchObject({ status: 'ready', reward: 150 })
    v = view(toggleObjective(v, uuid(2), NOW).quest)
    expect(v.reward).toBe(188)
    v = view(toggleObjective(v, uuid(3), NOW).quest)
    expect(xp(completeQuest(v, NOW).events)).toBe(225)
  })
})

describe('etapas e encerramento', () => {
  const parent = toggleObjective(view(make(1, { kind: 'principal' }).quest), uuid(100), NOW).quest
  const step = make(2, { parentId: parent.id }, [parent]).quest

  it('principal espera as etapas abertas; a abandonada não trava', () => {
    expect(view(parent, [parent, step])).toMatchObject({ status: 'active', steps: { done: 0, open: 1 } })
    const dropped = abandonQuest(view(step), NOW).quest
    expect(view(parent, [parent, dropped])).toMatchObject({ status: 'ready', steps: { done: 0, open: 0 } })
    const done = completeQuest(view(toggleObjective(view(step), uuid(200), NOW).quest), NOW).quest
    expect(view(parent, [parent, done])).toMatchObject({ status: 'ready', steps: { done: 1, open: 0 } })
  })

  it('só principal recebe etapas, e com etapas não muda de tipo', () => {
    expect(parentOptions([parent, step], step.id, NOW)).toEqual([parent])
    expect(() => saveQuest({ ...draftOfQuest(parent), kind: 'secundaria' }, parent, [parent, step], NOW)).toThrow('tem etapas')
    expect(saveQuest({ ...draftOfQuest(step), kind: 'principal' }, step, [parent, step], NOW).quest.parentId).toBeNull()
  })

  it('vencida ou abandonada encerra sem XP e reabre com novo prazo', () => {
    const { quest } = make(3, { endDay: '2026-12-26' })
    expect(view(quest).status).toBe('active')
    const ended = view(quest, [quest], [], later(1))
    expect(ended.status).toBe('ended')
    expect(() => toggleObjective(ended, uuid(300), later(1))).toThrow('encerrada')
    const reopened = saveQuest({ ...draftOfQuest(quest), endDay: '2026-12-31' }, quest, [quest], later(1)).quest
    expect(view(reopened, [reopened], [], later(1)).status).toBe('active')
    expect(abandonQuest(view(quest), NOW).events).toEqual([])
  })

  it('separa abertas de encerradas, com as prontas primeiro', () => {
    const a = make(4, { endDay: '2026-12-31' }).quest
    const b = make(5, { endDay: '2026-12-28' }).quest
    const c = toggleObjective(view(make(6).quest), uuid(600), NOW).quest
    const d = abandonQuest(view(make(7).quest), NOW).quest
    const views = [a, b, c, d].map((q) => view(q))
    expect(openQuests(views).map((v) => v.quest.id)).toEqual([c.id, b.id, a.id])
    expect(closedQuests(views).map((v) => v.quest.id)).toEqual([d.id])
  })
})

it('vai e volta do banco sem perder nada, com os objetivos em ordem', () => {
  const { quest } = make(1, { endDay: '2026-12-31', objectives: [counted(1, 3, { habitId: 'x' }), manual(2, { optional: true })] })
  const rows = questsTable.children.toRows(quest).reverse()
  expect(questsTable.fromRow({ ...questsTable.toRow(quest), quest_objectives: rows })).toEqual(quest)
})

it('lê datas digitadas e recusa as que não existem', () => {
  expect(parseDay(' 5/1/2027 ')).toBe('2027-01-05')
  expect(parseDay('')).toBeNull()
  expect(() => parseDay('31/02/2027')).toThrow('DD/MM/AAAA')
})

it('trocar a fonte do objetivo leva o título junto, sem apagar o que foi escrito', () => {
  const ler = { label: 'Ler', eventType: 'habit.checked', match: { habitId: 'ler' } }
  const picked = pickSource(emptyObjective(uuid(1)), sourceKey(ler), [ler])
  expect(picked).toMatchObject({ title: 'Ler', eventType: 'habit.checked', match: { habitId: 'ler' } })
  expect(pickSource({ ...picked, target: 5 }, '', [ler])).toMatchObject({ title: '', eventType: null, match: null, target: 1 })
  expect(pickSource({ ...picked, title: 'Ler muito' }, '', [ler]).title).toBe('Ler muito')
})

describe('missão da semana', () => {
  const task = (id: string) => ({ label: `Tarefa ${id}`, eventType: 'task.completed', match: { itemId: id } })
  const done = (n: number, itemId: string): LifeEvent => ({
    id: uuid(8000 + n), module: 'gtd', type: 'task.completed', occurredAt: later(1).toISOString(), payload: { itemId }, source: 'manual',
  })

  it('a primeira prioridade cria a missão e as outras entram nela, com um XP só', () => {
    const first = toggleWeekly(task('a'), uuid(1), [], NOW)
    expect(registry.validate(first.events[0]).ok).toBe(true)
    expect(first.events[0]?.id).not.toBe(first.quest.id) // o id da missão é o do evento de conclusão
    expect(draftOfQuest(first.quest)).toMatchObject({ startDay: '2026-12-26', endDay: '2027-01-01', kind: 'secundaria' })
    const second = toggleWeekly(task('b'), uuid(2), [first.quest], NOW)
    expect(second.events).toEqual([])
    expect(second.quest.objectives.map((o) => o.title)).toEqual(['Tarefa a', 'Tarefa b'])
    expect(view(second.quest, [second.quest], [done(1, 'a')], later(1)).status).toBe('active')
    const ready = view(second.quest, [second.quest], [done(1, 'a'), done(2, 'b')], later(1))
    const finished = completeQuest(ready, later(1))
    expect(xp(finished.events)).toBe(50)
    expect(() => toggleWeekly(task('c'), uuid(3), [finished.quest], later(1))).toThrow('já foi concluída')
  })

  it('tirar a última encerra a missão, e escolher de novo a reabre só com a nova', () => {
    const { quest } = toggleWeekly(task('a'), uuid(1), [], NOW)
    const empty = toggleWeekly(task('a'), uuid(2), [quest], NOW).quest
    expect(view(empty).status).toBe('ended')
    expect(weeklyQuest([empty], NOW)).toBeNull()
    const again = toggleWeekly(task('b'), uuid(3), [empty], NOW)
    expect(again.quest).toMatchObject({ id: quest.id, objectives: [{ title: 'Tarefa b' }] })
    expect(weeklyQuest([again.quest], NOW)).toBe(again.quest)
  })

  it('a semana vai de segunda a domingo, no fuso do app', () => {
    const sunday = weeklyQuestId(new Date('2026-12-28T02:00:00Z')) // ainda domingo em São Paulo
    expect(sunday).toBe(weeklyQuestId(new Date('2026-12-21T12:00:00Z')))
    expect(weeklyQuestId(new Date('2026-12-28T12:00:00Z'))).not.toBe(sunday)
  })
})
