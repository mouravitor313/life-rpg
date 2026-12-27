import { effectiveEvents, type LifeEvent } from '@life-rpg/core'
import { describe, expect, it, vi } from 'vitest'
import {
  describeRevisions, describeWeight, draftOfWeight, eventsFor, instantAt, listSteps, listWeights, movingAverage, niceScale,
  normalizeSteps, normalizeWeight, parseBodyDay, parseKg, parseStepCount, readStepsDay, readWeightDay, removeSteps, removeWeight,
  saveSteps, saveWeight, saveWeightGoal, settingsToEdit, speakReadout, StepsRecordSchema, stepsChart, weightChart,
  type StepsRecord, type WeightRecord,
} from './index.ts'
import { FAKE_OWNER, fakeHealthConnect } from './testing.ts'

const NOW = new Date('2026-12-26T18:00:00Z')
const uuid = (n: number) => `3f2b8c1e-5a4d-4e6f-9a7b-${String(n).padStart(12, '0')}`
const context = (history: readonly LifeEvent[] = []) => ({
  ownerId: FAKE_OWNER, since: '2026-12-01T12:00:00.000Z', now: NOW, history,
})

let next = 0
const weigh = (day: string, kg: number, time = '07:30') =>
  saveWeight({ kg: String(kg), day, time }, uuid(++next), [], context()).record
const imported = (day: string, total: number): StepsRecord =>
  normalizeSteps(fakeHealthConnect({ steps: [{ day, total }] }, NOW.toISOString()).steps[0]!, context())!
const typedSteps = (day: string, count: string, steps: readonly StepsRecord[] = [], history: readonly LifeEvent[] = []) =>
  saveSteps({ day, count }, null, steps, context(history))
const milestones = (events: readonly LifeEvent[]) => effectiveEvents(events).map((e) => e.payload['milestone'])

describe('média móvel', () => {
  it('usa os 7 dias do calendário, e não as últimas 7 pesagens', () => {
    const average = movingAverage([weigh('2026-12-10', 90), weigh('2026-12-17', 70), weigh('2026-12-23', 72), weigh('2026-12-24', 74)])
    expect([...average]).toEqual([
      ['2026-12-10', 90],
      ['2026-12-17', 70],
      ['2026-12-23', 71], // 17 a 23
      ['2026-12-24', 73], // 18 a 24: o dia 17 saiu
    ])
  })

  it('duas pesagens no mesmo dia pesam como um dia só', () => {
    const average = movingAverage([weigh('2026-12-20', 70), weigh('2026-12-20', 72, '20:00'), weigh('2026-12-21', 74)])
    expect(average.get('2026-12-21')).toBe(72.5)
  })

  it('ignora registro excluído e considera pesagens de antes do período do gráfico', () => {
    const removed = removeWeight(weigh('2026-12-20', 200), context()).record
    const before = weigh('2026-11-26', 80)
    const chart = weightChart([removed, before, weigh('2026-11-27', 70)], null, 30, NOW)
    expect(chart.days[0]).toMatchObject({ day: '2026-11-27', average: 75 })
  })
})

describe('dias vazios', () => {
  it('peso: o dia continua no eixo, sem ponto nem média, e a linha para na falta', () => {
    const chart = weightChart([weigh('2026-12-10', 70), weigh('2026-12-12', 71), weigh('2026-12-25', 72)], null, 30, NOW)
    expect(chart.days).toHaveLength(30)
    expect(chart.days.at(-1)).toEqual({ day: '2026-12-26', weights: [], average: null })
    const at = (day: string) => chart.days.findIndex((d) => d.day === day)
    expect(chart.segments).toEqual([[at('2026-12-10'), at('2026-12-12')]])
    expect(speakReadout(readWeightDay(chart.days.at(-1)!))).toBe('26/12/2026: sem dado')
  })

  it('passos: sem dado é nulo; zero digitado é zero', () => {
    const chart = stepsChart([imported('2026-12-24', 5000), typedSteps('2026-12-25', '0').record], 30, NOW)
    expect(chart.days.slice(-3).map((d) => d.total?.record.count ?? null)).toEqual([5000, 0, null])
    expect(readStepsDay(chart.days.at(-1)!).lines).toEqual([])
    expect(chart.scale?.min).toBe(0)
  })

  it('período sem nenhum dado não tem escala, mesmo com meta', () => {
    expect(weightChart([], 70, 30, NOW).scale).toBeNull()
    expect(stepsChart([], 90, NOW)).toMatchObject({ scale: null })
  })
})

describe('gráfico', () => {
  it('calcula o dia de cada pesagem uma vez só', () => {
    const weights = Array.from({ length: 200 }, (_, i) => weigh(new Date(NOW.getTime() - (i + 1) * 864e5).toISOString().slice(0, 10), 70))
    const format = vi.spyOn(Intl.DateTimeFormat.prototype as { readonly format: unknown }, 'format', 'get')
    try {
      const chart = weightChart(weights, null, 90, NOW)
      expect(chart.days.filter((d) => d.weights.length === 1)).toHaveLength(89)
      // Uma por pesagem e uma para hoje.
      expect(format.mock.calls.length).toBe(weights.length + 1)
    } finally {
      format.mockRestore()
    }
  })

  it('a escala inclui a meta e tem marcas redondas', () => {
    expect(weightChart([weigh('2026-12-25', 72.3)], 68, 30, NOW).scale).toEqual({ min: 68, max: 74, ticks: [68, 70, 72, 74] })
    expect(niceScale(70, 70, 0.5).ticks).toEqual([70, 70.5])
    expect(niceScale(0, 12345, 500).ticks).toEqual([0, 5000, 10000, 15000])
  })

  it('a leitura do dia traz unidade, horário e origem', () => {
    const w = normalizeWeight(
      fakeHealthConnect({ weights: [{ id: 'a', time: '2026-12-26T10:15:00Z', grams: 70500 }] }, NOW.toISOString()).weights[0]!,
      context(),
    )!
    expect(readWeightDay(weightChart([w], null, 30, NOW).days.at(-1)!).lines).toEqual([
      { value: '70,5 kg', label: '07:15 · Health Connect', source: 'health-connect' },
      { value: '70,5 kg', label: 'média de 7 dias', source: null },
    ])
  })
})

describe('registro manual de peso', () => {
  it('duas pesagens no mesmo minuto: a última gravada é a mais recente', () => {
    const first = weigh('2026-12-25', 70)
    const second = { ...weigh('2026-12-25', 71), updatedAt: '2026-12-26T18:00:30.000Z' }
    expect(listWeights([first, second])[0]?.kg).toBe(71)
    expect(listWeights([second, first])[0]?.kg).toBe(71)
  })

  it('grava como manual, no fuso do app, com um evento sem a medida', () => {
    const { record, events } = saveWeight({ kg: '70,5', day: '25/12/2026', time: '23:30' }, uuid(900), [], context())
    expect(record).toMatchObject({ source: 'manual', kg: 70.5, measuredAt: '2026-12-26T02:30:00.000Z', correctedAt: null })
    expect(events).toMatchObject([{ type: 'weight.logged', source: 'manual', payload: { recordId: uuid(900) } }])
  })

  it('enviar o formulário duas vezes dá um registro e um evento', () => {
    const draft = { kg: '70', day: '2026-12-26', time: '07:00' }
    const first = saveWeight(draft, uuid(901), [], context())
    const again = saveWeight(draft, uuid(901), [first.record], context(first.events))
    expect(again).toEqual({ record: first.record, events: [] })
  })

  it('recusa futuro, dia que não existe e texto inválido, sem repetir o que foi digitado', () => {
    const save = (kg: string, day: string, time: string) => () => saveWeight({ kg, day, time }, uuid(902), [], context())
    expect(save('70', '2026-12-26', '15:01')).toThrow('ainda não chegou')
    expect(save('70', '30/02/2026', '07:00')).toThrow('Use um dia')
    expect(save('70', '2026-12-26', '25:00')).toThrow('Use um horário')
    expect(save('70,1234', '2026-12-26', '07:00')).toThrow(/^Use um peso como 70,5\.$/)
    expect(save('', '2026-12-26', '07:00')).toThrow('Informe o peso.')
  })
})

it('recusa ano absurdo em peso e em passos, com a mensagem de dia inválido', () => {
  for (const day of ['26/12/0026', '01/01/0000', '0000-01-01', '31/12/1899']) {
    expect(() => saveWeight({ kg: '70', day, time: '07:00' }, uuid(903), [], context())).toThrow('Use um dia')
    expect(() => typedSteps(day, '100')).toThrow('Use um dia')
  }
  expect(parseBodyDay('01/01/1900')).toBe('1900-01-01')
})

describe('correção', () => {
  const original: WeightRecord = {
    ...normalizeWeight(
      fakeHealthConnect({ weights: [{ id: 'b', time: '2026-12-20T10:15:42Z', grams: 70500 }] }, NOW.toISOString()).weights[0]!,
      context(),
    )!,
  }
  const history = eventsFor(original, [], context())

  it('guarda o valor anterior, mantém a origem e não gera evento', () => {
    const { record, events } = saveWeight({ ...draftOfWeight(original, NOW), kg: '69,8' }, original.id, [original], context(history))
    expect(record).toMatchObject({
      source: 'health-connect', kg: 69.8, measuredAt: '2026-12-20T10:15:42.000Z', correctedAt: NOW.toISOString(),
      revisions: [{ kg: 70.5, measuredAt: '2026-12-20T10:15:42.000Z' }],
    })
    expect(events).toEqual([])
    expect(describeRevisions(record)).toEqual(['70,5 kg em 20/12/2026 às 07:15, até 26/12/2026 às 15:00'])
    expect(describeWeight(record)).toContain('Health Connect (app.exemplo.saude) · corrigido em')
  })

  it('salvar sem mexer não marca como corrigido, mesmo com segundos no horário', () => {
    expect(saveWeight(draftOfWeight(original, NOW), original.id, [original], context(history)).record).toBe(original)
  })

  it('mudar o dia anula o evento e cria outro; excluir anula', () => {
    const moved = saveWeight({ kg: '70,5', day: '2026-12-21', time: '07:15' }, original.id, [original], context(history))
    expect(moved.events.map((e) => e.type)).toEqual(['body.event-voided', 'weight.logged'])
    const removed = removeWeight(moved.record, context([...history, ...moved.events]))
    expect(removed.events.map((e) => e.type)).toEqual(['body.event-voided'])
    expect(listWeights([removed.record])).toEqual([])
  })
})

describe('passos manuais e importados', () => {
  const day = '2026-12-24'
  const hc = imported(day, 9000)
  const before = eventsFor(hc, [], context())

  it('o manual vence, os dois não se somam e os marcos seguem o que vale', () => {
    const typed = typedSteps(day, '4.500', [hc], before)
    const steps = [hc, typed.record]
    expect(listSteps(steps)).toMatchObject([{ day, record: { source: 'manual', count: 4500 }, replaced: { count: 9000 } }])
    expect(stepsChart(steps, 30, NOW).days.find((d) => d.day === day)?.total?.record.count).toBe(4500)
    expect(milestones([...before, ...typed.events])).toEqual([4000])
  })

  it('excluir o manual devolve o importado e os marcos dele', () => {
    const typed = typedSteps(day, '4500', [hc], before)
    const log = [...before, ...typed.events]
    const removed = removeSteps(typed.record, [hc, typed.record], context(log))
    expect(listSteps([hc, removed.record])).toMatchObject([{ record: { source: 'health-connect', count: 9000 }, replaced: null }])
    expect(milestones([...log, ...removed.events])).toEqual([4000, 8000])
  })

  it('digitar de novo revisa o mesmo registro; depois de excluído, é um total novo', () => {
    const first = typedSteps(day, '4500').record
    const second = typedSteps(day, '5000', [first]).record
    expect(second).toMatchObject({ id: first.id, count: 5000, revisions: [{ count: 4500 }] })
    const removed = removeSteps(second, [second], context()).record
    expect(typedSteps(day, '6000', [removed]).record).toMatchObject({ id: first.id, count: 6000, revisions: [], deletedAt: null })
  })

  it('corrigir o importado mantém a origem e recusa zero, que o banco não aceitaria', () => {
    const fix = (count: string) => saveSteps({ day, count }, hc, [hc], context(before)).record
    expect(fix('8000')).toMatchObject({ id: hc.id, source: 'health-connect', count: 8000, revisions: [{ count: 9000 }] })
    expect(StepsRecordSchema.safeParse(fix('8000')).success).toBe(true)
    expect(() => fix('0')).toThrow('zero quer dizer sem dado')
  })

  it('recusa dia que ainda não chegou', () => {
    expect(() => typedSteps('2026-12-27', '100')).toThrow('ainda não chegou')
  })
})

describe('meta e campos', () => {
  it('muda só a meta e preserva o consentimento; vazio tira a meta', () => {
    const current = { ...saveWeightGoal('70', undefined, context()), healthConnectSince: '2026-12-20T18:00:00.000Z' }
    expect(saveWeightGoal('68,5', current, context())).toMatchObject({ weightGoalKg: 68.5, healthConnectSince: current.healthConnectSince })
    expect(saveWeightGoal(' ', current, context()).weightGoalKg).toBeNull()
  })

  it('sem ajustes no aparelho, a meta parte dos do servidor; se a leitura falhar, nada é gravado', async () => {
    const remote = { ...saveWeightGoal('', undefined, context()), healthConnectSince: '2026-12-20T18:00:00.000Z' }
    const base = await settingsToEdit(undefined, async () => [remote])
    expect(saveWeightGoal('68', base, context())).toMatchObject({ weightGoalKg: 68, healthConnectSince: remote.healthConnectSince })
    expect(await settingsToEdit(undefined, async () => [])).toBeUndefined()
    const offline = async () => { throw new Error('Failed to fetch') }
    await expect(settingsToEdit(undefined, offline)).rejects.toThrow('Não deu para ler seus ajustes')
    expect(await settingsToEdit(remote, offline)).toBe(remote)
  })

  it('lê peso, passos, dia e hora como se escreve aqui', () => {
    expect([parseKg('70,5 kg'), parseKg('70.5')]).toEqual([70.5, 70.5])
    expect([parseStepCount('8.500'), parseStepCount('8500')]).toEqual([8500, 8500])
    expect(() => parseStepCount('8.5')).toThrow('Use um total')
    expect(parseBodyDay('5/1/2027')).toBe('2027-01-05')
    expect(instantAt('2026-12-26', '7:05')).toBe('2026-12-26T10:05:00.000Z')
    // Em 2018 o horário de verão começou em 4 de novembro: a meia-noite não existiu.
    expect(() => instantAt('2018-11-04', '00:30')).toThrow('não existe')
  })
})
