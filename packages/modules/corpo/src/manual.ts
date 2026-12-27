import type { LifeEvent } from '@life-rpg/core'
import { effectiveSteps, eventsFor, type EventsContext } from './events.ts'
import { bodyTime, instantAt, kgText, parseBodyDay, parseKg, parseStepCount } from './format.ts'
import { settingsId } from './ids.ts'
import { bodyDay, normalizeSteps, normalizeWeight } from './normalize.ts'
import { BodySettingsSchema, parseSafely, type BodySettings, type StepsRecord, type WeightRecord } from './records.ts'
import { applyManual, deleteRecord } from './revise.ts'

/** O que gravar junto, com `life.commit`. */
export interface BodyChange<T> {
  record: T
  events: LifeEvent[]
}

/** `history` é o histórico completo, com os eventos anulados (`life.history()`). */
export interface ManualContext extends EventsContext {
  history: readonly LifeEvent[]
}

/** Campos do formulário, do jeito que foram digitados. */
export interface WeightDraft { kg: string; day: string; time: string }
export interface StepsDraft { count: string; day: string }

const nowFields = (now: Date) => ({ day: bodyDay(now.toISOString()), time: bodyTime(now.toISOString()) })

export function draftOfWeight(record: WeightRecord | null, now: Date): WeightDraft {
  if (record === null || record.measuredAt === null || record.kg === null) return { kg: '', ...nowFields(now) }
  return { kg: kgText(record.kg), day: bodyDay(record.measuredAt), time: bodyTime(record.measuredAt) }
}

export const draftOfSteps = (record: StepsRecord | null, now: Date): StepsDraft => ({
  count: record?.count == null ? '' : String(record.count),
  day: record?.day ?? nowFields(now).day,
})

/** Registra ou corrige uma pesagem. `id` é o do registro ou o que nasceu com o formulário. */
export function saveWeight(
  draft: WeightDraft, id: string, weights: readonly WeightRecord[], ctx: ManualContext,
): BodyChange<WeightRecord> {
  const current = weights.find((w) => w.id === id)
  const value = parseKg(draft.kg)
  const day = parseBodyDay(draft.day)
  let measuredAt = instantAt(day, draft.time)
  // O campo não mostra os segundos: sem mexer no horário, vale o original, e não uma mudança falsa.
  if (current?.measuredAt && instantAt(bodyDay(current.measuredAt), bodyTime(current.measuredAt)) === measuredAt) {
    measuredAt = current.measuredAt
  }
  if (measuredAt > ctx.now.toISOString()) throw new Error('O horário da pesagem ainda não chegou.')
  const typed = normalizeWeight(
    { source: 'manual', id, measuredAt, value, unit: 'kg', basis: current?.basis ?? 'measured' }, ctx,
  )!
  const record = applyManual(current, typed, ctx.now)
  return { record, events: eventsFor(record, ctx.history, ctx) }
}

export function removeWeight(record: WeightRecord, ctx: ManualContext): BodyChange<WeightRecord> {
  const removed = deleteRecord(record, ctx.now)
  return { record: removed, events: eventsFor(removed, ctx.history, ctx) }
}

/** Os marcos são os do total que passa a valer no dia, que pode ser o da outra fonte. */
function stepsChange(record: StepsRecord, steps: readonly StepsRecord[], ctx: ManualContext): BodyChange<StepsRecord> {
  const after = [...steps.filter((s) => s.id !== record.id), record]
  return { record, events: eventsFor(effectiveSteps(after, record.day) ?? record, ctx.history, ctx) }
}

/**
 * Registra o total do dia ou, com `correcting`, corrige aquele registro sem trocar a origem.
 * O total digitado tem um registro só por dia: digitar de novo revisa o anterior.
 */
export function saveSteps(
  draft: StepsDraft, correcting: StepsRecord | null, steps: readonly StepsRecord[], ctx: ManualContext,
): BodyChange<StepsRecord> {
  const count = parseStepCount(draft.count)
  const day = correcting?.day ?? parseBodyDay(draft.day)
  if (day > bodyDay(ctx.now.toISOString())) throw new Error('Esse dia ainda não chegou.')
  if (correcting && correcting.source !== 'manual' && count === 0) {
    throw new Error('No Health Connect, zero quer dizer sem dado. Exclua o registro ou digite um total manual.')
  }
  const typed = normalizeSteps(
    { source: 'manual', day, count, readAt: ctx.now.toISOString(), basis: correcting?.basis ?? 'measured' }, ctx,
  )!
  const id = correcting?.id ?? typed.id
  const record = applyManual(steps.find((s) => s.id === id), { ...typed, id }, ctx.now)
  return stepsChange(record, steps, ctx)
}

export const removeSteps = (record: StepsRecord, steps: readonly StepsRecord[], ctx: ManualContext) =>
  stepsChange(deleteRecord(record, ctx.now), steps, ctx)

/**
 * Ajustes que servem de base para mudar a meta: os deste aparelho ou, se faltam, os do servidor.
 *
 * PROBLEMA: a linha guarda também o aceite do Health Connect. Sem ela no aparelho, criar outra
 * gravava o aceite como nulo e parava a importação; "em dia" não prova que a leitura funcionou,
 * porque um envio também põe a tela em dia.
 * SOLUÇÃO: ler a linha do servidor antes de criar; se a leitura falhar, não gravar.
 * PROVA: "sem ajustes no aparelho", em `history.test.ts`.
 * FONTES: review do PR 77 (https://github.com/mouravitor313/life-rpg/pull/77); `BodySettings` no ADR do Corpo.
 */
export async function settingsToEdit(
  local: BodySettings | undefined, readRemote: () => Promise<readonly BodySettings[]>,
): Promise<BodySettings | undefined> {
  if (local) return local
  try {
    return (await readRemote())[0]
  } catch {
    throw new Error('Não deu para ler seus ajustes. Conecte-se e tente de novo.')
  }
}

/** Muda só a meta; texto vazio tira a meta. Não gera evento. */
export function saveWeightGoal(
  text: string, current: BodySettings | undefined, { ownerId, now }: { ownerId: string; now: Date },
): BodySettings {
  return parseSafely(BodySettingsSchema, {
    id: settingsId(ownerId),
    healthConnectSince: null,
    ...current,
    weightGoalKg: text.trim() === '' ? null : parseKg(text),
    updatedAt: now.toISOString(),
  })
}
