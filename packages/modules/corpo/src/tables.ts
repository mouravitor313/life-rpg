import {
  BodySettingsSchema, parseSafely, StepsRecordSchema, WeightRecordSchema,
  type BodySettings, type StepsRecord, type WeightRecord,
} from './records.ts'

interface RecordRow {
  id: string
  source: string
  source_app: string | null
  basis: string
  corrected_at: string | null
  deleted_at: string | null
  updated_at: string
}

const recordToRow = (r: WeightRecord | StepsRecord): RecordRow => ({
  id: r.id,
  source: r.source,
  source_app: r.sourceApp,
  basis: r.basis,
  corrected_at: r.correctedAt,
  deleted_at: r.deletedAt,
  updated_at: r.updatedAt,
})

const recordFromRow = (r: RecordRow) => ({
  id: r.id,
  source: r.source,
  sourceApp: r.source_app,
  basis: r.basis,
  correctedAt: r.corrected_at,
  deletedAt: r.deleted_at,
  updatedAt: r.updated_at,
})

export interface WeightRow extends RecordRow {
  external_id: string | null
  measured_at: string | null
  kg: number | null
  revisions: WeightRecord['revisions']
}

/** Descrição das tabelas do módulo. O módulo não conhece o Supabase; quem conecta é o app. */
export const weightsTable = {
  table: 'corpo_weights',
  columns:
    'id, source, external_id, source_app, basis, measured_at, kg, revisions, corrected_at, deleted_at, updated_at',
  toRow: (r: WeightRecord): WeightRow => ({
    ...recordToRow(r),
    external_id: r.externalId,
    measured_at: r.measuredAt,
    kg: r.kg,
    revisions: r.revisions,
  }),
  fromRow: (r: WeightRow): WeightRecord =>
    parseSafely(WeightRecordSchema, {
      ...recordFromRow(r),
      externalId: r.external_id,
      measuredAt: r.measured_at,
      kg: r.kg,
      revisions: r.revisions,
    }),
}

export interface StepsRow extends RecordRow {
  day: string
  time_zone: string
  /** `count` no registro; na API do Supabase esse nome também é uma função de contagem. */
  total: number | null
  read_at: string | null
  revisions: StepsRecord['revisions']
}

export const stepsTable = {
  table: 'corpo_steps',
  columns:
    'id, source, source_app, basis, day, time_zone, total, read_at, revisions, corrected_at, deleted_at, updated_at',
  toRow: (r: StepsRecord): StepsRow => ({
    ...recordToRow(r),
    day: r.day,
    time_zone: r.timeZone,
    total: r.count,
    read_at: r.readAt,
    revisions: r.revisions,
  }),
  fromRow: (r: StepsRow): StepsRecord =>
    parseSafely(StepsRecordSchema, {
      ...recordFromRow(r),
      externalId: null,
      day: r.day,
      timeZone: r.time_zone,
      count: r.total,
      readAt: r.read_at,
      revisions: r.revisions,
    }),
}

export interface BodySettingsRow {
  id: string
  weight_goal_kg: number | null
  health_connect_since: string | null
  updated_at: string
}

/** Uma linha por conta, com o id de `settingsId`. */
export const bodySettingsTable = {
  table: 'corpo_settings',
  columns: 'id, weight_goal_kg, health_connect_since, updated_at',
  toRow: (s: BodySettings): BodySettingsRow => ({
    id: s.id,
    weight_goal_kg: s.weightGoalKg,
    health_connect_since: s.healthConnectSince,
    updated_at: s.updatedAt,
  }),
  fromRow: (r: BodySettingsRow): BodySettings =>
    parseSafely(BodySettingsSchema, {
      id: r.id,
      weightGoalKg: r.weight_goal_kg,
      healthConnectSince: r.health_connect_since,
      updatedAt: r.updated_at,
    }),
}
