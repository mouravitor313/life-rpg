import { scoreEvents, undoneId, type LifeEvent, type ModuleRegistry, type XpEntry } from '@life-rpg/core'
import { diffLedger } from './ledger.ts'
import { createOutbox, readJson, type FlushResult, type KeyValueStore } from './outbox.ts'

/** O que a loja precisa do servidor. A implementação real está em `remote.ts`. */
export interface EventRemote {
  list(): Promise<LifeEvent[]>
  push(events: LifeEvent[]): Promise<void>
  listLedger(): Promise<XpEntry[]>
  /** Grava ou corrige lançamentos, pela chave (evento, regra). */
  upsertLedger(entries: XpEntry[]): Promise<void>
  removeLedger(entries: XpEntry[]): Promise<void>
}

export interface RecordResult extends FlushResult {
  /** O evento foi salvo, mas o XP não chegou ao `xp_ledger`; o próximo sync corrige. */
  ledgerError: string | null
}

export interface SyncResult extends FlushResult {
  /** Falso quando o servidor não respondeu e a tela mostra só o cache local. */
  online: boolean
}

export interface EventStore {
  /** Eventos conhecidos: cache do servidor mais o que ainda está na fila. */
  events(): LifeEvent[]
  pendingCount(): number
  /** Valida, grava localmente e tenta enviar. Se algum evento for inválido, lança erro e não grava nenhum. */
  record(...events: LifeEvent[]): Promise<RecordResult>
  /** Envia a fila, baixa o estado do servidor e acerta o `xp_ledger` com as regras atuais. */
  sync(): Promise<SyncResult>
  /** Apaga cache e fila locais (ao sair da conta). */
  clear(): void
}

export interface EventStoreOptions {
  remote: EventRemote
  kv: KeyValueStore
  registry: ModuleRegistry
  /** Prefixo das chaves; use o id do usuário para não misturar contas. */
  namespace: string
}

export function createEventStore({ remote, kv, registry, namespace }: EventStoreOptions): EventStore {
  const cacheKey = `life-rpg.${namespace}.events`
  const outboxKey = `life-rpg.${namespace}.outbox`
  const outbox = createOutbox(kv, (events) => remote.push(events), outboxKey)

  const cached = () => readJson<LifeEvent[]>(kv, cacheKey, [])

  function merged(): LifeEvent[] {
    const byId = new Map<string, LifeEvent>()
    for (const e of cached()) byId.set(e.id, e)
    for (const e of outbox.pending()) byId.set(e.id, e)
    return [...byId.values()].sort(
      (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id.localeCompare(b.id),
    )
  }

  /** Deixa o `xp_ledger` igual ao que as regras atuais geram a partir destes eventos. */
  async function reconcile(events: readonly LifeEvent[]): Promise<void> {
    const diff = diffLedger(events, await remote.listLedger(), registry)
    if (diff.upsert.length > 0) await remote.upsertLedger(diff.upsert)
    if (diff.remove.length > 0) await remote.removeLedger(diff.remove)
  }

  async function ledgerStep(step: () => Promise<void>): Promise<string | null> {
    try {
      await step()
      return null
    } catch (e) {
      return `XP não gravado no banco: ${e instanceof Error ? e.message : String(e)}`
    }
  }

  return {
    events: merged,
    pendingCount: () => outbox.pending().length,

    async record(...input) {
      const valid = input.map((event) => {
        const checked = registry.validate(event)
        if (!checked.ok) throw new Error(checked.error)
        return checked.event
      })
      for (const event of valid) outbox.enqueue(event)
      const queued = outbox.pending()
      const result = await outbox.flush()
      const stillPending = new Set(outbox.pending().map((e) => e.id))
      const sent = queued.filter((e) => !stillPending.has(e.id))
      if (sent.length === 0) return { ...result, ledgerError: null }

      // Enviados (inclusive os que esperavam na fila): entram no cache, para continuar visíveis.
      const known = new Map(cached().map((e) => [e.id, e]))
      for (const e of sent) known.set(e.id, e)
      const events = [...known.values()]
      kv.setItem(cacheKey, JSON.stringify(events))

      // Desfazer tira XP já gravado e pode devolver teto a outros eventos do dia.
      if (sent.some((e) => undoneId(e) !== null)) {
        return { ...result, ledgerError: await ledgerStep(() => reconcile(events)) }
      }

      // Pontua com o histórico todo, por causa do teto diário, mas grava só o que é novo.
      const sentIds = new Set(sent.map((e) => e.id))
      const entries = scoreEvents(events, registry).filter((e) => sentIds.has(e.eventId))
      const ledgerError =
        entries.length === 0 ? null : await ledgerStep(() => remote.upsertLedger(entries))
      return { ...result, ledgerError }
    },

    async sync() {
      const flushed = await outbox.flush()
      try {
        const remoteEvents = await remote.list()
        kv.setItem(cacheKey, JSON.stringify(remoteEvents))
        const ledgerError = await ledgerStep(() => reconcile(remoteEvents))
        return { ...flushed, online: true, error: flushed.error ?? ledgerError }
      } catch (e) {
        return {
          ...flushed,
          online: false,
          error: flushed.error ?? (e instanceof Error ? e.message : String(e)),
        }
      }
    },

    clear() {
      kv.setItem(cacheKey, '[]')
      kv.setItem(outboxKey, '[]')
    },
  }
}
