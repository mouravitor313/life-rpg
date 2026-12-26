import { scoreEvents, type LifeEvent, type ModuleRegistry, type XpEntry } from '@life-rpg/core'

export interface LedgerDiff {
  /** Lançamentos que faltam no servidor ou estão com valor antigo. */
  upsert: XpEntry[]
  /** Lançamentos que as regras atuais não geram mais. */
  remove: XpEntry[]
}

const keyOf = (e: XpEntry) => `${e.eventId}|${e.rule}`

const sameEntry = (a: XpEntry, b: XpEntry) =>
  a.attribute === b.attribute &&
  a.amount === b.amount &&
  Date.parse(a.occurredAt) === Date.parse(b.occurredAt)

/**
 * Compara o ledger do servidor com o que o motor de XP calcula a partir dos eventos.
 *
 * Só remove lançamento de evento que este aparelho conhece e cujo tipo está no registro:
 * - evento desconhecido pode ter acabado de chegar de outro aparelho;
 * - tipo desconhecido é de módulo desligado ou de uma versão mais nova do app.
 */
export function diffLedger(
  events: readonly LifeEvent[],
  remote: readonly XpEntry[],
  registry: ModuleRegistry,
): LedgerDiff {
  const expected = new Map(scoreEvents(events, registry).map((e) => [keyOf(e), e]))
  const current = new Map(remote.map((e) => [keyOf(e), e]))
  const knownTypes = new Set(registry.modules.flatMap((m) => Object.keys(m.events)))
  const scorable = new Set(events.filter((e) => knownTypes.has(e.type)).map((e) => e.id))

  return {
    upsert: [...expected].flatMap(([key, entry]) => {
      const existing = current.get(key)
      return existing && sameEntry(existing, entry) ? [] : [entry]
    }),
    remove: [...current].flatMap(([key, entry]) =>
      !expected.has(key) && scorable.has(entry.eventId) ? [entry] : [],
    ),
  }
}
