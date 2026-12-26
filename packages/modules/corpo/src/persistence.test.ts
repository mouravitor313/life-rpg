import { createRegistry, effectiveEvents, type LifeEvent } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import {
  applyImport, applyManual, bodySettingsTable, corpo, deleteImported, deleteRecord, effectiveSteps, eventsFor,
  normalizeSteps, normalizeWalk, normalizeWeight, planImport, settingsId, StepsRecordSchema, stepsTable,
  WeightRecordSchema, weightsTable, type BodyRecord, type StepsRecord, type WeightRecord,
} from './index.ts'
import { FAKE_OWNER, fakeHealthConnect, fakeScale, fakeWeightForm } from './testing.ts'

const ID = '3f2b8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b'
const NOW = new Date('2026-12-26T18:00:00Z')
const LATER = new Date('2026-12-27T18:00:00Z')
const SINCE = '2026-12-20T18:00:00.000Z'
const ctx = { ownerId: FAKE_OWNER, since: SINCE as string | null, now: NOW }
const registry = createRegistry([corpo])

function present<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('registro ausente')
  return value
}
const hcWeight = (id = 'hc-1', time = '2026-12-26T12:00:00Z', grams = 70000, now = NOW) =>
  present(normalizeWeight(
    present(fakeHealthConnect({ weights: [{ id, time, grams }] }, time).weights[0]), { ownerId: FAKE_OWNER, now },
  ))
const typedWeight = (kg: number, at = '2026-12-26T12:00:00Z', id = ID) =>
  present(normalizeWeight(fakeWeightForm({ id, at, kg }), { ownerId: FAKE_OWNER, now: NOW }))
const steps = (count: number, day = '2026-12-26', readAt = NOW, source: StepsRecord['source'] = 'health-connect') =>
  present(normalizeSteps(
    { source, day, count, readAt: readAt.toISOString(), basis: 'measured' }, { ownerId: FAKE_OWNER, now: readAt },
  ))
const walk = (minutes: number) =>
  normalizeWalk({
    source: 'manual', id: ID, basis: 'estimated', startedAt: '2026-12-26T12:00:00Z',
    endedAt: new Date(Date.parse('2026-12-26T12:00:00Z') + minutes * 60_000).toISOString(),
  }, { ownerId: FAKE_OWNER, now: NOW })

/** Histórico que cresce como o do app: evento com id já conhecido é ignorado. */
function journal() {
  const events: LifeEvent[] = []
  const add = (created: readonly LifeEvent[]) => {
    for (const e of created) {
      expect(registry.validate(e).ok).toBe(true)
      if (!events.some((known) => known.id === e.id)) events.push(e)
    }
  }
  return {
    events,
    add,
    settle: (record: BodyRecord, over: Partial<typeof ctx> = {}) => {
      const created = eventsFor(record, events, { ...ctx, ...over })
      add(created)
      return created
    },
    valid: () => effectiveEvents(events),
    milestones: () => effectiveEvents(events).map((e) => e.payload['milestone']),
  }
}

describe('eventos do registro', () => {
  it('cria uma vez só, sem levar a medida', () => {
    const log = journal()
    const record = hcWeight()
    expect(log.settle(record)).toMatchObject([{
      type: 'weight.logged', occurredAt: '2026-12-26T12:00:00.000Z', source: 'health-connect', payload: { recordId: record.id },
    }])
    expect(log.settle(record)).toEqual([])
    expect(JSON.stringify(log.events)).not.toContain('70')
  })

  it('balança direta entra como importação', () => {
    const record = present(normalizeWeight(fakeScale({ id: 'b', at: NOW.toISOString(), pounds: 150 }), ctx))
    expect(eventsFor(record, [], ctx)[0]?.source).toBe('import')
  })

  it('mudar o valor ou a hora no mesmo dia não gera evento; mudar o dia troca o evento', () => {
    const log = journal()
    const first = typedWeight(70)
    log.settle(first)
    expect(log.settle(applyManual(first, typedWeight(71, '2026-12-26T20:00:00Z'), NOW))).toEqual([])

    const moved = applyManual(first, typedWeight(70, '2026-12-25T12:00:00Z'), NOW)
    expect(log.settle(moved).map((e) => e.type)).toEqual(['body.event-voided', 'weight.logged'])
    expect(log.settle(moved)).toEqual([])
    expect(log.valid().map((e) => e.occurredAt)).toEqual(['2026-12-25T12:00:00.000Z'])

    // Voltar ao dia original é mais uma troca, com id novo.
    log.settle(first)
    expect(log.valid().map((e) => e.occurredAt)).toEqual(['2026-12-26T12:00:00.000Z'])
    expect(log.events).toHaveLength(5)
  })

  it('completa a troca se só a anulação tinha sido gravada', () => {
    const log = journal()
    const first = typedWeight(70)
    log.settle(first)
    const moved = applyManual(first, typedWeight(70, '2026-12-25T12:00:00Z'), NOW)
    const [undo, replacement] = eventsFor(moved, log.events, ctx)
    log.add([present(undo)])
    expect(log.settle(moved)).toEqual([replacement])
  })

  it('caminhada conta a partir de 10 minutos, no horário do fim', () => {
    const log = journal()
    expect(log.settle(walk(9.9))).toEqual([])
    expect(log.settle(walk(10))).toMatchObject([{ type: 'walk.completed', occurredAt: '2026-12-26T12:10:00.000Z' }])
    expect(log.settle(walk(5)).map((e) => e.type)).toEqual(['body.event-voided'])
    expect(log.valid()).toEqual([])
  })

  it('importado só rende a partir do dia do consentimento; a anulação não depende dele', () => {
    const count = (at: string, since: string | null = SINCE) =>
      eventsFor(hcWeight('x', at), [], { ...ctx, since }).length
    expect(count('2026-12-19T12:00:00Z')).toBe(0)
    expect(count('2026-12-20T10:00:00Z')).toBe(1) // antes da hora, mas no mesmo dia
    expect(count('2026-12-26T12:00:00Z', null)).toBe(0)
    expect(eventsFor(typedWeight(70, '2026-01-01T12:00:00Z'), [], { ...ctx, since: null })).toHaveLength(1)

    const log = journal()
    log.settle(hcWeight())
    expect(log.settle(deleteRecord(hcWeight(), NOW), { since: null })).toHaveLength(1)
    expect(log.valid()).toEqual([])
  })
})

describe('marcos de passos', () => {
  it('sobem, descem e voltam sem duplicar', () => {
    const log = journal()
    expect(log.settle(steps(3999))).toEqual([])
    log.settle(steps(9000))
    expect(log.milestones()).toEqual([4000, 8000])
    expect(log.settle(steps(9500))).toEqual([])
    expect(log.settle(steps(5000)).map((e) => e.type)).toEqual(['body.event-voided'])
    expect(log.milestones()).toEqual([4000])
    log.settle(steps(12000))
    expect(log.milestones()).toEqual([4000, 8000, 12000])
  })

  it('hoje usa a hora da leitura; dia passado, meio-dia', () => {
    expect(eventsFor(steps(4000), [], ctx)[0]?.occurredAt).toBe(NOW.toISOString())
    expect(eventsFor(steps(4000), [], { ...ctx, now: LATER })[0]?.occurredAt).toBe('2026-12-26T15:00:00.000Z')
    expect(eventsFor(steps(4000, '2026-12-25'), [], ctx)[0]?.occurredAt).toBe('2026-12-25T15:00:00.000Z')
  })
})

describe('passos de duas fontes', () => {
  const hc = steps(9000)
  const typed = steps(5000, '2026-12-26', NOW, 'manual')

  it('o manual vence e nunca se soma', () => {
    expect(effectiveSteps([hc, typed], '2026-12-26')).toBe(typed)
    expect(effectiveSteps([hc], '2026-12-26')).toBe(hc)
    expect(effectiveSteps([hc, typed], '2026-12-25')).toBeNull()
  })

  it('excluir o manual devolve a vez ao Health Connect; excluir os dois anula os marcos', () => {
    const log = journal()
    log.settle(typed)
    const gone = deleteRecord(typed, NOW)
    log.settle(present(effectiveSteps([gone, hc], '2026-12-26')))
    expect(log.milestones()).toEqual([4000, 8000])
    log.settle(present(effectiveSteps([gone, deleteRecord(hc, NOW)], '2026-12-26')))
    expect(log.milestones()).toEqual([])
  })

  it('a importação não mexe nos marcos do total digitado', () => {
    const log = journal()
    log.settle(typed)
    const plan = planImport([typed], [hc], log.events, ctx)
    expect(plan).toEqual({ records: [hc], events: [] })
  })

  it('digitar de novo corrige a mesma linha, e depois de excluir começa outra vez', () => {
    const again = steps(6000, '2026-12-26', NOW, 'manual')
    const fixed = applyManual(typed, again, NOW)
    expect(fixed).toMatchObject({ id: typed.id, count: 6000, revisions: [{ count: 5000 }] })
    expect(applyManual(deleteRecord(fixed, NOW), again, NOW)).toEqual(again)
  })
})

describe('importar', () => {
  it('conteúdo igual não grava nada', () => {
    const current = hcWeight()
    expect(applyImport(current, hcWeight('hc-1', '2026-12-26T09:00:00-03:00', 70000, LATER), LATER)).toBe(current)
    const today = steps(5000)
    expect(applyImport(today, steps(5000, '2026-12-26', LATER), LATER)).toBe(today)
  })

  it('mudança na origem guarda o valor anterior', () => {
    const next = applyImport(hcWeight(), hcWeight('hc-1', '2026-12-26T12:00:00Z', 71000), LATER)
    expect(next).toMatchObject({
      kg: 71, correctedAt: null, updatedAt: LATER.toISOString(),
      revisions: [{ kg: 70, measuredAt: '2026-12-26T12:00:00.000Z', replacedAt: LATER.toISOString() }],
    })
    expect(WeightRecordSchema.parse(next)).toEqual(next)
  })

  it('passos são substituídos, e só dia encerrado vira revisão', () => {
    const midday = applyImport(steps(3000), steps(5000), NOW)
    expect(midday).toMatchObject({ count: 5000, revisions: [] })
    const closed = applyImport(midday, steps(7000, '2026-12-26', LATER), LATER)
    expect(closed).toMatchObject({ count: 7000, readAt: LATER.toISOString(), revisions: [] })
    const revised = applyImport(closed, steps(7500, '2026-12-26', LATER), LATER)
    expect(revised).toMatchObject({ count: 7500, revisions: [{ count: 7000 }] })
    expect(StepsRecordSchema.parse(revised)).toEqual(revised)
  })

  it('não altera o que você corrigiu nem ressuscita o excluído', () => {
    const typed = { ...typedWeight(69), id: hcWeight().id }
    const fixed = applyManual(hcWeight(), typed, NOW)
    expect(fixed).toMatchObject({ kg: 69, source: 'health-connect', externalId: 'hc-1', revisions: [{ kg: 70 }] })
    const incoming = hcWeight('hc-1', '2026-12-26T12:00:00Z', 72000)
    expect(applyImport(fixed, incoming, LATER)).toBe(fixed)
    expect(deleteImported(fixed, LATER)).toBe(fixed)

    const gone = deleteImported(hcWeight(), NOW)
    expect(applyImport(gone, incoming, LATER)).toBe(gone)
    expect(() => applyManual(gone, typed, LATER)).toThrow('excluído')
  })

  it('recusa misturar registros diferentes', () => {
    expect(() => applyImport(hcWeight('a'), hcWeight('b'), NOW)).toThrow('diferentes')
    expect(() => applyManual(hcWeight('a'), typedWeight(70), NOW)).toThrow('diferentes')
  })

  it('excluir apaga valores e revisões, e guarda a identificação', () => {
    const revised = applyImport(hcWeight(), hcWeight('hc-1', '2026-12-26T12:00:00Z', 71000), NOW)
    const gone = deleteRecord(revised, LATER)
    expect(gone).toMatchObject({ id: revised.id, externalId: 'hc-1', kg: null, measuredAt: null, revisions: [] })
    expect(WeightRecordSchema.parse(gone)).toEqual(gone)
    expect(deleteRecord(gone, NOW)).toBe(gone)
    const noSteps = deleteRecord(steps(5000), LATER)
    expect(noSteps).toMatchObject({ day: '2026-12-26', count: null, readAt: null })
    expect(StepsRecordSchema.parse(noSteps)).toEqual(noSteps)
  })
})

describe('importação em lote', () => {
  const reading = () => [hcWeight('hc-1'), hcWeight('hc-2')]

  it('reimportar não duplica registros nem eventos, e pesagens iguais ficam as duas', () => {
    const first = planImport<WeightRecord>([], reading(), [], ctx)
    expect(first.records).toHaveLength(2)
    expect(first.events).toHaveLength(2)
    expect(planImport(first.records, reading(), first.events, { ...ctx, now: LATER })).toEqual({ records: [], events: [] })
  })

  it('refazer do zero, como após uma falha, dá as mesmas linhas e os mesmos eventos', () => {
    expect(planImport<WeightRecord>([], reading(), [], ctx)).toEqual(planImport<WeightRecord>([], reading(), [], ctx))
  })

  it('repõe o evento perdido mesmo sem mudança na linha', () => {
    const { records, events } = planImport<WeightRecord>([], reading(), [], ctx)
    expect(planImport(records, reading(), events.slice(0, 1), ctx)).toEqual({ records: [], events: events.slice(1) })
  })

  it('o mesmo registro duas vezes na leitura vira um só', () => {
    const plan = planImport<WeightRecord>([], [hcWeight(), hcWeight()], [], ctx)
    expect([plan.records.length, plan.events.length]).toEqual([1, 1])
  })

  it('não mexe em registro que não veio na leitura', () => {
    const stored = hcWeight('ausente')
    const plan = planImport([stored], [hcWeight('novo')], [], ctx)
    expect(plan.records.map((r) => r.externalId)).toEqual(['novo'])
    expect(plan.events).toHaveLength(1)
  })
})

describe('tabelas', () => {
  it('a volta do banco é igual ao que foi salvo, inclusive com o formato de hora do Postgres', () => {
    const w = applyImport(hcWeight(), hcWeight('hc-1', '2026-12-26T12:00:00Z', 71000), NOW)
    const row = weightsTable.toRow(w)
    expect(weightsTable.fromRow({ ...row, measured_at: '2026-12-26T12:00:00+00:00' })).toEqual(w)
    const s = steps(5000)
    expect(stepsTable.fromRow(stepsTable.toRow(s))).toEqual(s)
    const gone = deleteRecord(s, NOW)
    expect(stepsTable.fromRow(stepsTable.toRow(gone))).toEqual(gone)
    const settings = { id: settingsId(FAKE_OWNER), weightGoalKg: 70, healthConnectSince: SINCE, updatedAt: SINCE }
    expect(bodySettingsTable.fromRow(bodySettingsTable.toRow(settings))).toEqual(settings)
  })

  it('pede exatamente as colunas que grava', () => {
    const columns = (t: { columns: string }) => t.columns.split(', ').sort()
    expect(columns(weightsTable)).toEqual(Object.keys(weightsTable.toRow(hcWeight())).sort())
    expect(columns(stepsTable)).toEqual(Object.keys(stepsTable.toRow(steps(1))).sort())
  })

  it('linha inválida dá erro sem mostrar o valor', () => {
    const row = { ...weightsTable.toRow(hcWeight()), kg: 98765 }
    expect(() => weightsTable.fromRow(row)).toThrow(/^(?!.*98765)/)
  })
})
