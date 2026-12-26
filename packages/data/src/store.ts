import type { LifeEvent, ModuleRegistry } from '@life-rpg/core'
import { createOutbox, readJson, type FlushResult, type KeyValueStore } from './outbox.ts'

/** O que a loja precisa do servidor. A implementação real está em `remote.ts`. */
export interface EventRemote {
  list(): Promise<LifeEvent[]>
  push(events: LifeEvent[]): Promise<void>
}

export interface SyncResult extends FlushResult {
  /** Falso quando o servidor não respondeu e a tela mostra só o cache local. */
  online: boolean
}

export interface EventStore {
  /** Eventos conhecidos: cache do servidor mais o que ainda está na fila. */
  events(): LifeEvent[]
  pendingCount(): number
  /** Valida, grava localmente e tenta enviar. Lança erro se o evento for inválido. */
  record(event: LifeEvent): Promise<FlushResult>
  /** Envia a fila e baixa o estado do servidor. */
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

  return {
    events: merged,
    pendingCount: () => outbox.pending().length,

    async record(event) {
      const checked = registry.validate(event)
      if (!checked.ok) throw new Error(checked.error)
      outbox.enqueue(checked.event)
      const result = await outbox.flush()
      if (result.error === null) {
        // Enviado: passa a fazer parte do cache, para continuar visível sem rede.
        const sent = new Map(cached().map((e) => [e.id, e]))
        sent.set(checked.event.id, checked.event)
        kv.setItem(cacheKey, JSON.stringify([...sent.values()]))
      }
      return result
    },

    async sync() {
      const flushed = await outbox.flush()
      try {
        const remoteEvents = await remote.list()
        kv.setItem(cacheKey, JSON.stringify(remoteEvents))
        return { ...flushed, online: true }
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
