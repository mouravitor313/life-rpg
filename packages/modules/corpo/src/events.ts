import type { LifeEvent } from '@life-rpg/core'
import { currentEventId, stepsEventKey, voidId } from './ids.ts'
import {
  BODY_EVENT_VOIDED, corpo, STEP_MILESTONES, STEPS_DAILY, WALK_COMPLETED, WEIGHT_LOGGED,
} from './manifest.ts'
import { bodyDay } from './normalize.ts'
import type { BodyRecord, StepsRecord } from './records.ts'

const WALK_MIN_MS = 10 * 60_000

export interface EventsContext {
  /** Id do usuário da sessão. */
  ownerId: string
  /** `healthConnectSince` dos ajustes. */
  since: string | null
  now: Date
}

/** Um evento que o registro pode ter: `occurredAt` nulo quer dizer que não deve existir. */
interface Slot {
  type: string
  key: string
  payload: Record<string, unknown>
  occurredAt: string | null
}

function slotsOf(record: BodyRecord, now: Date): Slot[] {
  if ('day' in record) {
    const { day, count, readAt } = record
    const readToday = readAt !== null && day === bodyDay(now.toISOString()) && day === bodyDay(readAt)
    // 15:00Z é meio-dia em São Paulo: cai sempre no dia certo do teto de XP.
    const at = readToday ? readAt : `${day}T15:00:00.000Z`
    return STEP_MILESTONES.map((milestone) => ({
      type: STEPS_DAILY,
      key: stepsEventKey(day, milestone),
      payload: { day, milestone },
      occurredAt: count !== null && count >= milestone ? at : null,
    }))
  }
  const slot = { key: record.id, payload: { recordId: record.id } }
  if ('kg' in record) return [{ ...slot, type: WEIGHT_LOGGED, occurredAt: record.measuredAt }]
  const { startedAt, endedAt } = record
  const longEnough =
    startedAt !== null && endedAt !== null && Date.parse(endedAt) - Date.parse(startedAt) >= WALK_MIN_MS
  return [{ ...slot, type: WALK_COMPLETED, occurredAt: longEnough ? endedAt : null }]
}

/**
 * Eventos que faltam criar ou anular para este registro; vazio se já está certo. Chame ao
 * gravar o registro, mesmo que a releitura não o tenha mudado: isso repõe um evento perdido.
 * Não rode sobre a tabela inteira: um cache desatualizado anularia eventos do outro aparelho.
 *
 * `history` é o histórico completo, com os anulados. Em passos, `record` é o de `effectiveSteps`.
 */
export function eventsFor(
  record: BodyRecord, history: readonly LifeEvent[], { ownerId, since, now }: EventsContext,
): LifeEvent[] {
  const created: LifeEvent[] = []
  // Histórico importado não rende XP: só conta a partir do dia do consentimento.
  const counts = (at: string) =>
    record.source !== 'health-connect' || (since !== null && bodyDay(at) >= bodyDay(since))

  for (const { type, key, payload, occurredAt } of slotsOf(record, now)) {
    const id = currentEventId(ownerId, type, key, history)
    const existing = history.find((e) => e.id === id)
    const sameDay = existing && occurredAt !== null && bodyDay(existing.occurredAt) === bodyDay(occurredAt)
    if (sameDay) continue

    let undo: LifeEvent | null = null
    if (existing) {
      undo = {
        id: voidId(ownerId, id),
        module: corpo.id,
        type: BODY_EVENT_VOIDED,
        occurredAt: now.toISOString(),
        payload: { undoes: id },
        source: 'system',
      }
      created.push(undo)
    }
    if (occurredAt !== null && counts(occurredAt)) {
      created.push({
        id: undo ? currentEventId(ownerId, type, key, [...history, undo]) : id,
        module: corpo.id,
        type,
        occurredAt,
        payload,
        source: record.source === 'ble' ? 'import' : record.source,
      })
    }
  }
  return created
}

/**
 * O total que vale no dia: o digitado vence o do Health Connect, e os dois nunca se somam.
 * Se só houver registro excluído, devolve ele, para `eventsFor` anular os marcos.
 */
export function effectiveSteps(records: readonly StepsRecord[], day: string): StepsRecord | null {
  const ofDay = records.filter((r) => r.day === day)
  const live = ofDay.filter((r) => r.deletedAt === null)
  return live.find((r) => r.source === 'manual') ?? live[0] ?? ofDay[0] ?? null
}
