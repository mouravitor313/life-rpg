import { DEFAULT_TIME_ZONE, localDay } from '@life-rpg/core'
import type { z } from 'zod'
import { recordId, stepsRecordId } from './ids.ts'
import {
  StepsRecordSchema, WalkRecordSchema, WeightRecordSchema,
  type StepsRecord, type WalkRecord, type WeightRecord,
} from './records.ts'

const KG_PER_UNIT = { kg: 1, g: 0.001, lb: 0.45359237 } as const
export type WeightUnit = keyof typeof KG_PER_UNIT

/** Converte para kg, com precisão de 1 g: sem isso, a releitura pareceria uma mudança. */
export function toKg(value: number, unit: WeightUnit): number {
  if (!Object.hasOwn(KG_PER_UNIT, unit)) throw new Error('Unidade de peso desconhecida.')
  return Math.round(value * KG_PER_UNIT[unit] * 1000) / 1000
}

/** Dia do app (AAAA-MM-DD) de um instante, mesmo que o registro venha de outro fuso. */
export const bodyDay = (iso: string) => localDay(iso, DEFAULT_TIME_ZONE)

type Basis = WeightRecord['basis']

/** De onde veio um registro individual. O id manual nasce quando o formulário abre. */
type Origin<External extends string> =
  | { source: 'manual'; id: string }
  | { source: External; externalId: string; sourceApp?: string | null | undefined }

export type WeightInput = Origin<'health-connect' | 'ble'> & {
  /** Horário ISO com fuso. */
  measuredAt: string
  /** Nulo ou ausente quando a fonte não informou. */
  value?: number | null | undefined
  unit: WeightUnit
  basis: Basis
}

export type WalkInput = Origin<'health-connect'> & { startedAt: string; endedAt: string; basis: Basis }

export interface StepsInput {
  source: 'manual' | 'health-connect'
  sourceApp?: string | null | undefined
  /** Dia no fuso do app. */
  day: string
  /** Total do dia, já agregado pela fonte. */
  count?: number | null | undefined
  readAt: string
  basis: Basis
}

export interface NormalizeContext {
  /** Id do usuário da sessão. */
  ownerId: string
  now: Date
}

/** Valida sem levar o valor recusado para a mensagem de erro. */
function build<S extends z.ZodType>(schema: S, input: z.input<S>): z.output<S> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Registro inválido.')
  return parsed.data
}

function fresh(now: Date) {
  return { correctedAt: null, deletedAt: null, updatedAt: now.toISOString(), revisions: [] }
}

function identify(input: Origin<'health-connect' | 'ble'>, kind: 'weight' | 'walk', ownerId: string) {
  if (input.source === 'manual') return { id: input.id, source: input.source, externalId: null, sourceApp: null }
  const { source, externalId, sourceApp = null } = input
  return { id: recordId(ownerId, kind, source, externalId), source, externalId, sourceApp }
}

/** Registro de peso; nulo se a fonte não trouxe valor. Dado inválido lança erro. */
export function normalizeWeight(input: WeightInput, { ownerId, now }: NormalizeContext): WeightRecord | null {
  if (input.value == null) return null
  return build(WeightRecordSchema, {
    ...identify(input, 'weight', ownerId),
    ...fresh(now),
    basis: input.basis,
    measuredAt: input.measuredAt,
    kg: toKg(input.value, input.unit),
  })
}

/**
 * Total de passos do dia; nulo se a fonte não trouxe valor. Zero no Health Connect também é
 * ausência (sem permissão ou sem dado); digitado à mão, é um total de verdade.
 */
export function normalizeSteps(input: StepsInput, { ownerId, now }: NormalizeContext): StepsRecord | null {
  if (input.count == null || (input.source === 'health-connect' && input.count === 0)) return null
  return build(StepsRecordSchema, {
    id: stepsRecordId(ownerId, input.source, input.day, DEFAULT_TIME_ZONE),
    source: input.source,
    externalId: null,
    sourceApp: input.sourceApp ?? null,
    ...fresh(now),
    basis: input.basis,
    day: input.day,
    timeZone: DEFAULT_TIME_ZONE,
    count: input.count,
    readAt: input.readAt,
  })
}

export function normalizeWalk(input: WalkInput, { ownerId, now }: NormalizeContext): WalkRecord {
  const { source, ...origin } = identify(input, 'walk', ownerId)
  return build(WalkRecordSchema, {
    ...origin,
    source: source as WalkInput['source'],
    ...fresh(now),
    basis: input.basis,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
  })
}
