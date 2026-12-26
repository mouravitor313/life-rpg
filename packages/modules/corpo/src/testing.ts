/**
 * Adaptadores simulados, só para testes: três fontes com formatos diferentes que viram a
 * mesma entrada. Os formatos são inventados; os reais são das issues [C05] e [C11].
 * Tudo aqui é fictício. Importe de `@life-rpg/module-corpo/testing`.
 */
import type { StepsInput, WalkInput, WeightInput } from './normalize.ts'

export const FAKE_OWNER = '11111111-1111-4111-8111-111111111111'
const FAKE_APP = 'app.exemplo.saude'

export interface FakeHealthConnectData {
  weights?: { id: string; time: string; grams?: number }[]
  steps?: { day: string; total?: number }[]
  walks?: { id: string; start: string; end: string }[]
}

export function fakeHealthConnect(data: FakeHealthConnectData, readAt: string) {
  const origin = { source: 'health-connect', sourceApp: FAKE_APP, basis: 'measured' } as const
  return {
    weights: (data.weights ?? []).map((w): WeightInput => ({
      ...origin, externalId: w.id, measuredAt: w.time, value: w.grams, unit: 'g',
    })),
    steps: (data.steps ?? []).map((s): StepsInput => ({ ...origin, day: s.day, count: s.total, readAt })),
    walks: (data.walks ?? []).map((w): WalkInput => ({
      ...origin, externalId: w.id, startedAt: w.start, endedAt: w.end,
    })),
  }
}

/** Balança direta, que neste exemplo pesa em libras. */
export function fakeScale(reading: { id: string; at: string; pounds?: number }): WeightInput {
  return {
    source: 'ble', externalId: reading.id, measuredAt: reading.at,
    value: reading.pounds, unit: 'lb', basis: 'measured',
  }
}

/** Formulário de peso; `kg` nulo é o campo deixado em branco. */
export function fakeWeightForm(
  form: { id: string; at: string; kg: number | null; estimated?: boolean },
): WeightInput {
  return {
    source: 'manual', id: form.id, measuredAt: form.at,
    value: form.kg, unit: 'kg', basis: form.estimated ? 'estimated' : 'measured',
  }
}
