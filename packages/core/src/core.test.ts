import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  buildSheet,
  createRegistry,
  defineModule,
  effectiveEvents,
  isRusty,
  levelFromXp,
  questProgress,
  scoreEvents,
  xpForLevel,
  xpHistory,
  type LifeEvent,
  type Quest,
} from './index.ts'

const habitos = defineModule({
  id: 'habitos',
  version: '0.0.1',
  events: { 'habit.checked': z.object({ habitId: z.string(), difficulty: z.number().int().min(1).max(5) }) },
  xpRules: [
    {
      id: 'check',
      on: 'habit.checked',
      attribute: 'disciplina',
      xp: (e) => 10 * (e.payload['difficulty'] as number),
      dailyCap: 50,
    },
  ],
})

const corpo = defineModule({
  id: 'corpo',
  version: '0.0.1',
  events: { 'workout.completed': z.object({ minutes: z.number().positive() }) },
  xpRules: [{ id: 'treino', on: 'workout.completed', attribute: 'vigor', xp: () => 40 }],
})

const registry = createRegistry([habitos, corpo])

let seq = 0
function event(type: string, module: string, occurredAt: string, payload: Record<string, unknown>): LifeEvent {
  seq++
  const id = `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`
  return { id, module, type, occurredAt, payload, source: 'manual' }
}

describe('histórico de XP', () => {
  const check = (at: string, difficulty: number) => event('habit.checked', 'habitos', at, { habitId: 'ler', difficulty })

  it('agrupa por dia local, do mais recente para o mais antigo, só com o atributo pedido', () => {
    const first = check('2026-12-24T12:00:00Z', 1)
    const night = check('2026-12-25T02:00:00Z', 2) // ainda dia 24 em São Paulo
    const next = check('2026-12-25T12:00:00Z', 3)
    const workout = event('workout.completed', 'corpo', '2026-12-25T13:00:00Z', { minutes: 30 })
    const history = xpHistory(scoreEvents([next, workout, first, night], registry), 'disciplina')
    expect(history.map((d) => [d.day, d.total, d.entries.map((e) => e.eventId)])).toEqual([
      ['2026-12-25', 30, [next.id]],
      ['2026-12-24', 30, [night.id, first.id]],
    ])
  })

  it('soma o mesmo XP que a ficha, mesmo com teto diário', () => {
    const ledger = scoreEvents([check('2026-12-24T12:00:00Z', 4), check('2026-12-24T13:00:00Z', 4)], registry)
    const total = xpHistory(ledger, 'disciplina').reduce((sum, d) => sum + d.total, 0)
    expect(total).toBe(50)
    expect(total).toBe(buildSheet(ledger).attributes.disciplina.totalXp)
  })

  it('fica vazio para atributo sem XP', () => {
    expect(xpHistory([], 'cultura')).toEqual([])
  })
})

describe('desfazer', () => {
  const check = (hour: number, difficulty: number) =>
    event('habit.checked', 'habitos', `2026-12-24T${hour}:00:00Z`, { habitId: 'ler', difficulty })
  const undo = (target: LifeEvent, module = 'habitos') =>
    event('habit.unchecked', module, '2026-12-24T20:00:00Z', { undoes: target.id })

  it('tira o evento desfeito e o que desfaz, em qualquer ordem', () => {
    const [a, b] = [check(12, 1), check(13, 1)]
    expect(effectiveEvents([a, b, undo(a)])).toEqual([b])
    expect(effectiveEvents([undo(a), a, b])).toEqual([b])
  })

  it('um módulo não desfaz evento de outro', () => {
    const a = check(12, 1)
    expect(effectiveEvents([a, undo(a, 'corpo')])).toEqual([a])
  })

  it('evento desfeito não rende XP e devolve o teto do dia', () => {
    const [a, b] = [check(12, 4), check(13, 4)]
    expect(scoreEvents([a, b], registry).map((e) => e.amount)).toEqual([40, 10])
    expect(scoreEvents([a, b, undo(a)], registry)).toMatchObject([{ eventId: b.id, amount: 40 }])
  })
})

describe('registro de módulos', () => {
  it('aceita evento válido e recusa payload inválido', () => {
    const ok = event('habit.checked', 'habitos', '2026-12-24T12:00:00Z', { habitId: 'ler', difficulty: 2 })
    expect(registry.validate(ok).ok).toBe(true)
    const bad = { ...ok, payload: { habitId: 'ler', difficulty: 9 } }
    expect(registry.validate(bad).ok).toBe(false)
  })

  it('recusa tipo desconhecido e módulo errado', () => {
    const unknown = event('nope.nada', 'habitos', '2026-12-24T12:00:00Z', {})
    expect(registry.validate(unknown).ok).toBe(false)
    const wrongOwner = event('habit.checked', 'corpo', '2026-12-24T12:00:00Z', { habitId: 'a', difficulty: 1 })
    expect(registry.validate(wrongOwner).ok).toBe(false)
  })

  it('falha ao montar com evento ou módulo duplicado', () => {
    expect(() => createRegistry([habitos, habitos])).toThrow(/duplicado/)
    const clone = defineModule({ ...habitos, id: 'outro' })
    expect(() => createRegistry([habitos, clone])).toThrow(/declarado por/)
  })

  it('falha quando uma regra escuta evento que ninguém declara', () => {
    const orfa = defineModule({
      id: 'orfa',
      version: '0.0.1',
      events: {},
      xpRules: [{ id: 'r', on: 'fantasma.evento', attribute: 'mente', xp: () => 1 }],
    })
    expect(() => createRegistry([orfa])).toThrow(/desconhecido/)
  })
})

describe('motor de XP', () => {
  it('pontua pelo atributo da regra', () => {
    const ledger = scoreEvents(
      [
        event('habit.checked', 'habitos', '2026-12-24T12:00:00Z', { habitId: 'ler', difficulty: 2 }),
        event('workout.completed', 'corpo', '2026-12-24T13:00:00Z', { minutes: 50 }),
      ],
      registry,
    )
    expect(ledger.map((l) => [l.rule, l.attribute, l.amount])).toEqual([
      ['habitos/check', 'disciplina', 20],
      ['corpo/treino', 'vigor', 40],
    ])
  })

  it('respeita o teto diário e zera no dia seguinte', () => {
    const sameDay = [1, 2, 3].map((h) =>
      event('habit.checked', 'habitos', `2026-12-24T1${h}:00:00Z`, { habitId: 'x', difficulty: 3 }),
    )
    const nextDay = event('habit.checked', 'habitos', '2026-12-25T12:00:00Z', { habitId: 'x', difficulty: 3 })
    const amounts = scoreEvents([...sameDay, nextDay], registry).map((l) => l.amount)
    expect(amounts).toEqual([30, 20, 30])
  })

  it('usa o dia local, não o UTC, no teto diário', () => {
    // 02:00Z de 25/12 ainda é 23:00 de 24/12 em São Paulo.
    const events = [
      event('habit.checked', 'habitos', '2026-12-24T15:00:00Z', { habitId: 'x', difficulty: 5 }),
      event('habit.checked', 'habitos', '2026-12-25T02:00:00Z', { habitId: 'x', difficulty: 5 }),
    ]
    expect(scoreEvents(events, registry).map((l) => l.amount)).toEqual([50])
    expect(scoreEvents(events, registry, { timeZone: 'UTC' }).map((l) => l.amount)).toEqual([50, 50])
  })

  it('ignora evento repetido e não depende da ordem de entrada', () => {
    const a = event('workout.completed', 'corpo', '2026-12-24T10:00:00Z', { minutes: 30 })
    const b = event('workout.completed', 'corpo', '2026-12-23T10:00:00Z', { minutes: 30 })
    const ledger = scoreEvents([a, b, a], registry)
    expect(ledger.map((l) => l.eventId)).toEqual([b.id, a.id])
  })
})

describe('níveis', () => {
  it('nível 1 começa em 0 XP e sobe ao atingir o acumulado', () => {
    expect(levelFromXp(0)).toEqual({ level: 1, xpIntoLevel: 0, xpToNext: 100 })
    expect(levelFromXp(99).level).toBe(1)
    expect(levelFromXp(100)).toEqual({ level: 2, xpIntoLevel: 0, xpToNext: 283 })
    expect(levelFromXp(xpForLevel(10)).level).toBe(10)
    expect(levelFromXp(xpForLevel(10) - 1).level).toBe(9)
  })

  it('para no nível máximo', () => {
    expect(levelFromXp(Number.MAX_SAFE_INTEGER)).toEqual({ level: 100, xpIntoLevel: 0, xpToNext: 0 })
  })

  it('monta a ficha a partir do ledger', () => {
    const ledger = scoreEvents(
      Array.from({ length: 3 }, (_, i) =>
        event('workout.completed', 'corpo', `2026-12-2${i + 1}T10:00:00Z`, { minutes: 30 }),
      ),
      registry,
    )
    const sheet = buildSheet(ledger)
    expect(sheet.attributes.vigor.totalXp).toBe(120)
    expect(sheet.attributes.vigor.level).toBe(2)
    expect(sheet.attributes.mente.level).toBe(1)
    expect(sheet.totalXp).toBe(120)
    expect(sheet.level).toBe(1)
  })

  it('ferrugem só depois do prazo e nunca sem histórico', () => {
    const now = new Date('2026-12-24T00:00:00Z')
    expect(isRusty(null, now)).toBe(false)
    expect(isRusty(new Date('2026-12-11T00:00:00Z'), now)).toBe(false)
    expect(isRusty(new Date('2026-12-09T00:00:00Z'), now)).toBe(true)
  })
})

describe('missões', () => {
  const quest: Quest = {
    id: 'q1',
    title: 'Semana em movimento',
    kind: 'diaria',
    startsAt: '2026-12-21T03:00:00Z',
    endsAt: '2026-12-28T03:00:00Z',
    objectives: [
      { id: 'treinos', title: '3 treinos', eventType: 'workout.completed', count: 3 },
      { id: 'ler', title: 'Ler 2 dias', eventType: 'habit.checked', count: 2, optional: true,
        match: (e) => e.payload['habitId'] === 'ler' },
      { id: 'agua', title: 'Comprar garrafa', optional: true },
    ],
  }
  const workout = (day: number) =>
    event('workout.completed', 'corpo', `2026-12-${day}T12:00:00Z`, { minutes: 40 })
  const read = (day: number, habitId = 'ler') =>
    event('habit.checked', 'habitos', `2026-12-${day}T12:00:00Z`, { habitId, difficulty: 1 })

  it('fica incompleta e sem medalha enquanto falta obrigatório', () => {
    const p = questProgress(quest, [workout(22), workout(23)])
    expect(p.completed).toBe(false)
    expect(p.medal).toBeNull()
    expect(p.objectives[0]).toMatchObject({ current: 2, target: 3, done: false })
  })

  it('ignora eventos fora da janela e que não casam com o filtro', () => {
    const p = questProgress(quest, [workout(20), workout(22), workout(23), workout(28), read(22, 'outro')])
    expect(p.objectives[0]?.current).toBe(2)
    expect(p.objectives[1]?.current).toBe(0)
  })

  it('dá bronze, prata e ouro conforme os opcionais', () => {
    const base = [workout(22), workout(23), workout(24)]
    expect(questProgress(quest, base).medal).toBe('bronze')
    expect(questProgress(quest, [...base, read(22), read(23)]).medal).toBe('prata')
    const all = questProgress({ ...quest, manuallyDone: ['agua'] }, [...base, read(22), read(23)])
    expect(all.medal).toBe('ouro')
    expect(all.bonus).toBe(1)
  })

  it('não passa do alvo', () => {
    const p = questProgress(quest, [22, 23, 24, 25, 26].map(workout))
    expect(p.objectives[0]).toMatchObject({ current: 3, target: 3 })
  })
})
