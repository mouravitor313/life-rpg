import { z } from 'zod'

export const RECORD_SOURCES = ['manual', 'health-connect', 'ble'] as const
export type RecordSource = (typeof RECORD_SOURCES)[number]

/** Horário com fuso obrigatório, guardado sempre em UTC: o mesmo instante tem um texto só. */
const Instant = z.iso
  .datetime({ offset: true, error: 'Informe data e hora com fuso.' })
  .transform((iso) => new Date(iso).toISOString())

const Kg = z.number('Peso inválido.').positive('O peso precisa ser maior que zero.').max(1000, 'Peso alto demais.')
const StepCount = z.number('Total de passos inválido.').int('Passos são um número inteiro.').min(0, 'Passos não podem ser negativos.')

/** Valida sem levar o valor recusado, nem a lista de problemas, para a mensagem de erro. */
export function parseSafely<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Registro inválido.')
  return parsed.data
}

const base = {
  id: z.uuid(),
  source: z.enum(RECORD_SOURCES),
  /** Id do registro na origem; nulo no manual e no total de passos, que é um agregado. */
  externalId: z.string().min(1).nullable(),
  /** Pacote de origem, só para mostrar. */
  sourceApp: z.string().min(1).nullable(),
  /** Medido por um aparelho ou estimado. Sem valor padrão: cada fonte tem de dizer. */
  basis: z.enum(['measured', 'estimated'], 'Diga se o valor foi medido ou estimado.'),
  /** Correção feita por você; a importação não altera mais o registro. */
  correctedAt: Instant.nullable(),
  deletedAt: Instant.nullable(),
  updatedAt: Instant,
}

interface Lifecycle {
  deletedAt: string | null
  revisions: readonly unknown[]
}

/** Valor nulo só existe em registro excluído, e excluído não guarda valor nem revisão. */
const valuesMatchDeletion = <K extends string>(...values: K[]) => (r: Lifecycle & Record<K, unknown>) =>
  r.deletedAt === null
    ? values.every((v) => r[v] !== null)
    : r.revisions.length === 0 && values.every((v) => r[v] === null)
const VALUES_ERROR = 'Só registro excluído fica sem valores, e ele não guarda nenhum.'

const externalIdMatchesSource = (r: { source: RecordSource; externalId: string | null }) =>
  (r.source === 'manual') === (r.externalId === null)
const EXTERNAL_ID_ERROR = 'Registro importado precisa do id de origem; o manual não tem.'

export const WeightRecordSchema = z
  .object({
    ...base,
    measuredAt: Instant.nullable(),
    kg: Kg.nullable(),
    revisions: z.array(z.object({ measuredAt: Instant, kg: Kg, replacedAt: Instant })),
  })
  .refine(valuesMatchDeletion('measuredAt', 'kg'), VALUES_ERROR)
  .refine(externalIdMatchesSource, EXTERNAL_ID_ERROR)
export type WeightRecord = z.infer<typeof WeightRecordSchema>

export const StepsRecordSchema = z
  .object({
    ...base,
    source: z.enum(['manual', 'health-connect']),
    externalId: z.null(),
    /** O dia fica mesmo no registro excluído. */
    day: z.iso.date('Dia inválido.'),
    timeZone: z.string().min(1),
    count: StepCount.nullable(),
    readAt: Instant.nullable(),
    revisions: z.array(z.object({ count: StepCount, replacedAt: Instant })),
  })
  .refine(valuesMatchDeletion('count', 'readAt'), VALUES_ERROR)
  .refine((r) => r.source === 'manual' || r.count !== 0, 'Zero passos no Health Connect é ausência de dado.')
export type StepsRecord = z.infer<typeof StepsRecordSchema>

const endsAfterStart = (w: { startedAt: string | null; endedAt: string | null }) =>
  w.startedAt === null || w.endedAt === null || w.endedAt > w.startedAt
const INTERVAL_ERROR = 'O fim precisa ser depois do início.'

export const WalkRecordSchema = z
  .object({
    ...base,
    source: z.enum(['manual', 'health-connect']),
    startedAt: Instant.nullable(),
    endedAt: Instant.nullable(),
    revisions: z.array(
      z.object({ startedAt: Instant, endedAt: Instant, replacedAt: Instant }).refine(endsAfterStart, INTERVAL_ERROR),
    ),
  })
  .refine(valuesMatchDeletion('startedAt', 'endedAt'), VALUES_ERROR)
  .refine(externalIdMatchesSource, EXTERNAL_ID_ERROR)
  .refine(endsAfterStart, INTERVAL_ERROR)
export type WalkRecord = z.infer<typeof WalkRecordSchema>

export type BodyRecord = WeightRecord | StepsRecord | WalkRecord

export const BodySettingsSchema = z.object({
  id: z.uuid(),
  /** Só a linha de meta do gráfico; não gera evento nem XP. */
  weightGoalKg: Kg.nullable(),
  /** Consentimento para importar; nulo = não importar. */
  healthConnectSince: Instant.nullable(),
  updatedAt: Instant,
})
export type BodySettings = z.infer<typeof BodySettingsSchema>
