import type { LifeEvent } from '@life-rpg/core'
import { effectiveSteps, eventsFor, type EventsContext } from './events.ts'
import { bodyDay } from './normalize.ts'
import type { BodyRecord, StepsRecord } from './records.ts'

/** O que vai para `revisions` quando é substituído. */
function measures(record: BodyRecord) {
  if ('day' in record) return { count: record.count }
  if ('kg' in record) return { measuredAt: record.measuredAt, kg: record.kg }
  return { startedAt: record.startedAt, endedAt: record.endedAt }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Põe os valores de `next` em `current`, sem trocar a origem. */
function replaceMeasures<T extends BodyRecord>(current: T, next: T, now: Date, keepOld: boolean): T {
  const replacedAt = now.toISOString()
  return {
    ...current,
    ...measures(next),
    ...('day' in next && { readAt: next.readAt }),
    basis: next.basis,
    revisions: keepOld ? [...current.revisions, { ...measures(current), replacedAt }] : current.revisions,
    updatedAt: replacedAt,
  }
}

function assertSameRecord(current: BodyRecord, next: BodyRecord) {
  if (current.id !== next.id) throw new Error('São registros diferentes.')
}

/**
 * O que gravar quando a fonte entrega `incoming` (já normalizado). Devolve o próprio `current`
 * quando não há o que gravar: conteúdo igual, corrigido por você ou excluído.
 */
export function applyImport<T extends BodyRecord>(current: T | undefined, incoming: T, now: Date): T {
  if (!current) return incoming
  assertSameRecord(current, incoming)
  if (current.deletedAt !== null || current.correctedAt !== null) return current
  const changed = !same(measures(current), measures(incoming))
  if (!changed && current.basis === incoming.basis && current.sourceApp === incoming.sourceApp) return current
  // O total de hoje muda a toda hora: só vira revisão se a leitura anterior já era de um dia encerrado.
  const settled = !('day' in current) || (current.readAt !== null && bodyDay(current.readAt) > current.day)
  return { ...replaceMeasures(current, incoming, now, changed && settled), sourceApp: incoming.sourceApp }
}

/**
 * O que gravar quando você digita ou corrige. `typed` vem de `normalizeWeight`, `normalizeSteps`
 * ou `normalizeWalk` com `source: 'manual'`; para corrigir, use `id: current.id`, também em
 * registro importado, que continua com a sua origem. Sem mudança, devolve o próprio `current`.
 */
export function applyManual<T extends BodyRecord>(current: T | undefined, typed: T, now: Date): T {
  if (!current) return typed
  assertSameRecord(current, typed)
  if (current.deletedAt !== null) {
    // O total manual tem um id só por dia: digitar de novo depois de excluir é um total novo.
    if ('day' in current) return typed
    throw new Error('Registro excluído não pode ser corrigido.')
  }
  if (same(measures(current), measures(typed)) && current.basis === typed.basis) return current
  const changed = !same(measures(current), measures(typed))
  return { ...replaceMeasures(current, typed, now, changed), correctedAt: now.toISOString() }
}

/** Exclusão feita por você: some a medida, fica a marca. */
export function deleteRecord<T extends BodyRecord>(record: T, now: Date): T {
  if (record.deletedAt !== null) return record
  const at = now.toISOString()
  const empty = Object.fromEntries(Object.keys(measures(record)).map((name) => [name, null]))
  return { ...record, ...empty, ...('day' in record && { readAt: null }), revisions: [], deletedAt: at, updatedAt: at }
}

/** Aviso explícito de exclusão vindo da origem. Registro corrigido por você não é alterado. */
export function deleteImported<T extends BodyRecord>(record: T, now: Date): T {
  return record.correctedAt === null ? deleteRecord(record, now) : record
}

/**
 * Importação em lote: os registros a gravar e os eventos a registrar, na mesma ação. Repetir a
 * mesma leitura dá listas vazias. `stored` são os registros da tabela (em passos, os das duas
 * fontes) e `history`, o histórico completo de eventos.
 */
export function planImport<T extends BodyRecord>(
  stored: readonly T[], incoming: readonly T[], history: readonly LifeEvent[], ctx: EventsContext,
): { records: T[]; events: LifeEvent[] } {
  const byId = new Map(stored.map((r) => [r.id, r]))
  const changed = new Set<string>()
  for (const item of incoming) {
    const current = byId.get(item.id)
    const next = applyImport(current, item, ctx.now)
    if (next === current) continue
    byId.set(next.id, next)
    changed.add(next.id)
  }

  const all = [...byId.values()]
  const steps = all.filter((r): r is T & StepsRecord => 'day' in r)
  // Todos os lidos, e não só os que mudaram: repõe um evento perdido se o app fechou no meio.
  const read = new Set(incoming.map((r) => r.id))
  const events = all
    .filter((r) => read.has(r.id))
    .flatMap((r) => eventsFor(('day' in r && effectiveSteps(steps, r.day)) || r, history, ctx))
  return { records: all.filter((r) => changed.has(r.id)), events }
}
