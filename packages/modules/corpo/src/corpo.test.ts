import { createRegistry, type LifeEvent } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import {
  bodyDay, BodySettingsSchema, corpo, currentEventId, eventId, normalizeSteps, normalizeWalk, normalizeWeight,
  recordId, settingsId, stepsEventKey, stepsRecordId, StepsRecordSchema, toKg, voidId, WalkRecordSchema,
  WeightRecordSchema, type StepsInput, type WeightInput, type WeightUnit,
} from './index.ts'
import { FAKE_OWNER, fakeHealthConnect, fakeScale, fakeWeightForm } from './testing.ts'

const ID = '3f2b8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b'
const OTHER_OWNER = '22222222-2222-4222-8222-222222222222'
const AT = '2026-12-26T12:00:00.000Z'
const NOW = new Date('2026-12-26T15:00:00Z')
const ctx = { ownerId: FAKE_OWNER, now: NOW }

const form = (over: Partial<Parameters<typeof fakeWeightForm>[0]> = {}) =>
  fakeWeightForm({ id: ID, at: AT, kg: 70, ...over })
const steps = (over: Partial<StepsInput> = {}): StepsInput => ({
  source: 'health-connect', day: '2026-12-26', count: 5000, readAt: AT, basis: 'measured', ...over,
})
function present<T>(value: T | null): T {
  if (value === null) throw new Error('registro ausente')
  return value
}
const weight = (input: WeightInput = form()) => present(normalizeWeight(input, ctx))

describe('unidades', () => {
  it('converte tudo para kg, com precisão de grama', () => {
    expect(toKg(70.1, 'kg')).toBe(70.1)
    expect(toKg(70100, 'g')).toBe(70.1)
    expect(toKg(154.3, 'lb')).toBe(69.989)
  })

  it('não adivinha unidade desconhecida ou ausente', () => {
    for (const unit of ['stone', 'toString', undefined]) {
      expect(() => toKg(11, unit as WeightUnit)).toThrow('Unidade')
    }
  })

  it('recusa peso impossível e passos quebrados, sem repetir o valor no erro', () => {
    for (const kg of [0, 0.0001, -3, NaN, Infinity, 98765]) expect(() => weight(form({ kg }))).toThrow(/peso/i)
    expect(() => weight(form({ kg: 98765 }))).toThrow(/^(?!.*98765)/)
    for (const count of [1.5, -1, NaN]) expect(() => normalizeSteps(steps({ count }), ctx)).toThrow(/passos/i)
  })
})

describe('origem', () => {
  const [fromHealthConnect] = fakeHealthConnect({ weights: [{ id: 'hc-1', time: AT, grams: 70000 }] }, AT).weights
  const inputs = [form(), present(fromHealthConnect ?? null), fakeScale({ id: 'ble-1', at: AT, pounds: 154.3236 })]

  it('as três fontes viram o mesmo registro, cada uma com a sua origem', () => {
    const records = inputs.map(weight)
    expect(records.map((r) => [r.source, r.externalId, r.sourceApp])).toEqual([
      ['manual', null, null],
      ['health-connect', 'hc-1', 'app.exemplo.saude'],
      ['ble', 'ble-1', null],
    ])
    for (const r of records) {
      expect(r).toMatchObject({ kg: 70, measuredAt: AT, basis: 'measured', correctedAt: null, deletedAt: null, revisions: [] })
      expect(WeightRecordSchema.parse(r)).toEqual(r)
    }
    expect(new Set(records.map((r) => r.id)).size).toBe(3)
  })

  it('reler dá o mesmo id; duas pesagens iguais continuam sendo duas', () => {
    const twin = { id: 'hc-2', time: AT, grams: 70000 }
    const [a, b] = fakeHealthConnect({ weights: [{ ...twin, id: 'hc-1' }, twin] }, AT).weights.map(weight)
    expect(a?.id).toBe(weight(inputs[1]).id)
    expect(b?.id).not.toBe(a?.id)
  })

  it('importado sem id de origem é recusado', () => {
    expect(() => weight({ ...fakeScale({ id: '', at: AT, pounds: 150 }) })).toThrow()
    const missing = { ...inputs[1], externalId: undefined } as unknown as WeightInput
    expect(() => weight(missing)).toThrow()
    expect(WeightRecordSchema.safeParse({ ...weight(), source: 'ble' }).success).toBe(false)
    expect(WeightRecordSchema.safeParse({ ...weight(), externalId: 'x' }).success).toBe(false)
  })

  it('medido e estimado são distintos, e a fonte tem de dizer qual é', () => {
    expect(weight(form({ estimated: true })).basis).toBe('estimated')
    expect(weight(form()).basis).toBe('measured')
    const { basis: _, ...unsaid } = form()
    expect(() => weight(unsaid as WeightInput)).toThrow('medido ou estimado')
  })
})

describe('campos ausentes', () => {
  it('sem valor não há registro, em nenhuma fonte', () => {
    const hc = fakeHealthConnect({ weights: [{ id: 'hc-1', time: AT }], steps: [{ day: '2026-12-26' }] }, AT)
    const weights = [form({ kg: null }), fakeScale({ id: 'ble-1', at: AT }), ...hc.weights]
    expect(weights.map((w) => normalizeWeight(w, ctx))).toEqual([null, null, null])
    expect(hc.steps.map((s) => normalizeSteps(s, ctx))).toEqual([null])
  })

  it('zero passos é ausência no Health Connect e valor no manual', () => {
    expect(normalizeSteps(steps({ count: 0 }), ctx)).toBeNull()
    expect(normalizeSteps(steps({ count: 0, source: 'manual' }), ctx)?.count).toBe(0)
    const zero = { ...present(normalizeSteps(steps(), ctx)), count: 0 }
    expect(StepsRecordSchema.safeParse(zero).success).toBe(false)
  })

  it('valor nulo só em registro excluído, e excluído não guarda valor', () => {
    const w = weight()
    const gone = { ...w, deletedAt: AT, kg: null, measuredAt: null }
    expect(WeightRecordSchema.safeParse(gone).success).toBe(true)
    expect(WeightRecordSchema.safeParse({ ...w, kg: null }).success).toBe(false)
    expect(WeightRecordSchema.safeParse({ ...w, deletedAt: AT }).success).toBe(false)
    const revisions = [{ measuredAt: AT, kg: 71, replacedAt: AT }]
    expect(WeightRecordSchema.safeParse({ ...w, revisions }).success).toBe(true)
    expect(WeightRecordSchema.safeParse({ ...gone, revisions }).success).toBe(false)

    const s = present(normalizeSteps(steps(), ctx))
    expect(StepsRecordSchema.parse({ ...s, deletedAt: AT, count: null, readAt: null }).day).toBe('2026-12-26')
  })

  it('ajustes sem meta e sem consentimento ficam nulos', () => {
    const settings = { id: settingsId(FAKE_OWNER), weightGoalKg: null, healthConnectSince: null, updatedAt: AT }
    expect(BodySettingsSchema.parse(settings)).toEqual(settings)
    expect(BodySettingsSchema.safeParse({ ...settings, weightGoalKg: 0 }).success).toBe(false)
  })
})

describe('horário e fuso', () => {
  it('guarda o instante em UTC e recusa horário sem fuso', () => {
    expect(weight(form({ at: '2026-12-26T09:00:00-03:00' })).measuredAt).toBe(AT)
    for (const at of ['2026-12-26T09:00:00', '2026-02-30T09:00:00Z', 'ontem', '']) {
      expect(() => weight(form({ at }))).toThrow('com fuso')
    }
  })

  it('o dia é o de São Paulo, mesmo com registro de outro fuso', () => {
    expect(bodyDay('2026-12-27T01:30:00Z')).toBe('2026-12-26')
    expect(bodyDay('2026-12-27T08:00:00+09:00')).toBe('2026-12-26')
  })

  it('passos guardam o dia e o fuso usados', () => {
    expect(normalizeSteps(steps(), ctx)).toMatchObject({
      day: '2026-12-26', timeZone: 'America/Sao_Paulo', count: 5000, readAt: AT, externalId: null,
    })
    expect(() => normalizeSteps(steps({ day: '26/12/2026' }), ctx)).toThrow('Dia inválido')
  })

  it('caminhada precisa terminar depois de começar', () => {
    const walk = { id: 'hc-9', start: '2026-12-26T09:00:00-03:00', end: '2026-12-26T12:20:00Z' }
    const [input] = fakeHealthConnect({ walks: [walk] }, AT).walks
    const record = normalizeWalk(present(input ?? null), ctx)
    expect(record).toMatchObject({ startedAt: AT, endedAt: '2026-12-26T12:20:00.000Z', externalId: 'hc-9' })
    expect(WalkRecordSchema.parse(record)).toEqual(record)
    expect(() => normalizeWalk({ source: 'manual', id: ID, startedAt: AT, endedAt: AT, basis: 'estimated' }, ctx))
      .toThrow('depois do início')
  })
})

describe('ids', () => {
  const DAY = '2026-12-26'
  const TZ = 'America/Sao_Paulo'

  it('não mudam entre versões: os já gravados dependem deles', () => {
    expect([
      recordId(FAKE_OWNER, 'weight', 'health-connect', 'hc-1'),
      stepsRecordId(FAKE_OWNER, 'manual', DAY, TZ),
      settingsId(FAKE_OWNER),
      eventId(FAKE_OWNER, 'steps.daily', stepsEventKey(DAY, 4000)),
      voidId(FAKE_OWNER, ID),
    ]).toMatchInlineSnapshot(`
      [
        "c98bdc2c-bfac-8343-af45-c8d0996257bf",
        "6231f99f-decd-8260-ae65-703582996bca",
        "772523bd-6091-8a19-a37c-467264c84fd6",
        "6b25fc7c-d46c-8bd4-a92f-a9bdc666ce15",
        "c46b71de-66a2-81a6-a2f1-25a4003835dc",
      ]
    `)
  })

  it('separam dono, tipo, fonte, dia e fuso', () => {
    const ids = [FAKE_OWNER, OTHER_OWNER].flatMap((owner) => [
      recordId(owner, 'weight', 'health-connect', 'x'),
      recordId(owner, 'walk', 'health-connect', 'x'),
      recordId(owner, 'weight', 'ble', 'x'),
      stepsRecordId(owner, 'manual', DAY, TZ),
      stepsRecordId(owner, 'health-connect', DAY, TZ),
      stepsRecordId(owner, 'health-connect', '2026-12-27', TZ),
      stepsRecordId(owner, 'health-connect', DAY, 'UTC'),
    ])
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('evento anulado libera a tentativa seguinte', () => {
    const current = (history: LifeEvent[]) => currentEventId(FAKE_OWNER, 'weight.logged', ID, history)
    const first = eventId(FAKE_OWNER, 'weight.logged', ID)
    const undo: LifeEvent = {
      id: voidId(FAKE_OWNER, first), module: 'corpo', type: 'body.event-voided',
      occurredAt: AT, payload: { undoes: first }, source: 'system',
    }
    expect(current([])).toBe(first)
    expect(current([undo])).toBe(eventId(FAKE_OWNER, 'weight.logged', ID, 1))
  })
})

describe('eventos', () => {
  const registry = createRegistry([corpo])
  const valid = (type: string, payload: Record<string, unknown>) =>
    registry.validate({ id: ID, module: 'corpo', type, occurredAt: AT, payload, source: 'manual' }).ok

  it('aceita os seis tipos do contrato', () => {
    for (const type of ['weight.logged', 'walk.completed', 'workout.completed', 'meal.logged']) {
      expect(valid(type, { recordId: ID })).toBe(true)
    }
    expect(valid('steps.daily', { day: '2026-12-26', milestone: 8000 })).toBe(true)
    expect(valid('body.event-voided', { undoes: ID })).toBe(true)
  })

  it('recusa medida no evento e marco fora da lista', () => {
    expect(valid('weight.logged', { recordId: ID, kg: 70 })).toBe(false)
    expect(valid('steps.daily', { day: '2026-12-26', milestone: 8000, count: 9000 })).toBe(false)
    expect(valid('steps.daily', { day: '2026-12-26', milestone: 5000 })).toBe(false)
  })
})
