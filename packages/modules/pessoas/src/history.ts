import type { LifeEvent } from '@life-rpg/core'
import { KIND_LABELS, type Interaction, type InteractionKind } from './interaction.ts'
import { dayNumber, dayOf, PERSON_INTERACTION } from './manifest.ts'
import type { Person } from './person.ts'

export interface HistoryEntry {
  id: string
  /** Nulo quando o evento chegou a este aparelho antes do detalhe. */
  kind: InteractionKind | null
  occurredAt: string
  /** Dia local, AAAA-MM-DD. */
  day: string
}

/** Interações de cada pessoa, da mais recente para a mais antiga. Recebe só os eventos que valem. */
export function historyByPerson(
  events: readonly LifeEvent[],
  interactions: readonly Interaction[],
): Map<string, HistoryEntry[]> {
  const kinds = new Map(interactions.map((i) => [i.id, i.kind]))
  const result = new Map<string, HistoryEntry[]>()
  for (const e of events) {
    if (e.type !== PERSON_INTERACTION) continue
    const personId = e.payload['personId'] as string
    const entries = result.get(personId) ?? []
    entries.push({ id: e.id, kind: kinds.get(e.id) ?? null, occurredAt: e.occurredAt, day: dayOf(e.occurredAt) })
    result.set(personId, entries)
  }
  for (const entries of result.values()) entries.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
  return result
}

export const kindLabel = (kind: InteractionKind | null) => (kind === null ? 'Interação' : KIND_LABELS[kind])

export function describeLast(entries: readonly HistoryEntry[], now: Date): string {
  const last = entries[0]
  if (!last) return 'nenhuma interação ainda'
  const days = dayNumber(dayOf(now.toISOString())) - dayNumber(last.day)
  if (days <= 0) return 'última interação hoje'
  return days === 1 ? 'última interação ontem' : `última interação há ${days} dias`
}

/** Texto do evento no histórico geral, ou nulo se não for deste módulo. O nome vem da tabela, só no aparelho. */
export function describePersonEvent(
  event: LifeEvent,
  people: readonly Person[],
  interactions: readonly Interaction[],
): string | null {
  if (event.type !== PERSON_INTERACTION) return null
  const name = people.find((p) => p.id === event.payload['personId'])?.name
  const label = kindLabel(interactions.find((i) => i.id === event.id)?.kind ?? null)
  return name ? `${label} com ${name}` : label
}

/** A interação deste tipo registrada hoje, se houver. */
export const doneToday = (entries: readonly HistoryEntry[], kind: InteractionKind, now: Date) =>
  entries.find((e) => e.kind === kind && e.day === dayOf(now.toISOString()))
