import type { LifeEvent } from '@life-rpg/core'

/** Armazenamento chave-valor síncrono. `localStorage` serve, no navegador e no Expo. */
export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function readJson<T>(kv: KeyValueStore, key: string, fallback: T): T {
  const raw = kv.getItem(key)
  if (raw === null) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export interface FlushResult {
  sent: number
  pending: number
  error: string | null
}

export interface Outbox {
  enqueue(event: LifeEvent): void
  pending(): LifeEvent[]
  /** Envia o que está na fila. Em caso de erro nada é perdido: fica para a próxima. */
  flush(): Promise<FlushResult>
}

/**
 * Fila de saída: o evento é gravado localmente antes de qualquer tentativa de rede.
 * Como o id vem do cliente e o servidor ignora ids repetidos, reenviar é seguro.
 */
export function createOutbox(
  kv: KeyValueStore,
  push: (events: LifeEvent[]) => Promise<void>,
  key = 'life-rpg.outbox',
): Outbox {
  // Um envio por vez. Quem chama durante um envio espera e manda o que entrou depois.
  let queue: Promise<unknown> = Promise.resolve()

  const read = () => readJson<LifeEvent[]>(kv, key, [])
  const write = (events: LifeEvent[]) => kv.setItem(key, JSON.stringify(events))

  async function run(): Promise<FlushResult> {
    const batch = read()
    if (batch.length === 0) return { sent: 0, pending: 0, error: null }
    try {
      await push(batch)
    } catch (e) {
      return { sent: 0, pending: read().length, error: e instanceof Error ? e.message : String(e) }
    }
    // Remove só o que foi enviado: eventos enfileirados durante o envio continuam na fila.
    const sentIds = new Set(batch.map((e) => e.id))
    const rest = read().filter((e) => !sentIds.has(e.id))
    write(rest)
    return { sent: batch.length, pending: rest.length, error: null }
  }

  return {
    enqueue(event) {
      const queue = read()
      if (queue.some((e) => e.id === event.id)) return
      write([...queue, event])
    },
    pending: read,
    flush() {
      const result = queue.then(run)
      queue = result.catch(() => {})
      return result
    },
  }
}
