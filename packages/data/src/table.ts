import type { SupabaseClient } from '@supabase/supabase-js'
import { readJson, type FlushResult, type KeyValueStore } from './outbox.ts'
import type { SyncResult } from './store.ts'

/** Tabela de um módulo: o módulo descreve as colunas e a conversão; aqui fica o transporte. */
export interface TableSpec<T, Row> {
  table: string
  columns: string
  toRow(item: T): Row
  fromRow(row: Row): T
}

export interface TableRemote<T> {
  list(): Promise<T[]>
  /** Insere ou substitui pela chave `id`. */
  push(items: T[]): Promise<void>
}

/** Estado editável de um módulo, gravado primeiro no aparelho. A última escrita vence. */
export interface TableStore<T> {
  items(): T[]
  pendingCount(): number
  /** Grava localmente na hora e tenta enviar. */
  save(item: T): Promise<FlushResult>
  sync(): Promise<SyncResult>
  clear(): void
}

const PAGE = 1000

export function createSupabaseTable<T, Row extends object>(client: SupabaseClient, spec: TableSpec<T, Row>): TableRemote<T> {
  return {
    async list() {
      const all: T[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await client
          .from(spec.table)
          .select(spec.columns)
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1)
        if (error) throw new Error(error.message)
        const rows = (data ?? []) as unknown as Row[]
        all.push(...rows.map(spec.fromRow))
        if (rows.length < PAGE) return all
      }
    },
    async push(items) {
      if (items.length === 0) return
      const rows = items.map(spec.toRow) as Record<string, unknown>[]
      const { error } = await client.from(spec.table).upsert(rows, { onConflict: 'id' })
      if (error) throw new Error(error.message)
    },
  }
}

export interface TableStoreOptions<T> {
  remote: TableRemote<T>
  kv: KeyValueStore
  /** Prefixo das chaves; use o id do usuário para não misturar contas. */
  namespace: string
  table: string
}

export function createTableStore<T extends { id: string }>({
  remote,
  kv,
  namespace,
  table,
}: TableStoreOptions<T>): TableStore<T> {
  const cacheKey = `life-rpg.${namespace}.${table}`
  const pendingKey = `${cacheKey}.outbox`

  const cached = () => readJson<T[]>(kv, cacheKey, [])
  const pending = () => readJson<T[]>(kv, pendingKey, [])
  const write = (key: string, items: T[]) => kv.setItem(key, JSON.stringify(items))
  const overlay = (base: T[], changes: T[]) => [
    ...new Map([...base, ...changes].map((item) => [item.id, item])).values(),
  ]

  // Uma operação de rede por vez: um envio não pode cruzar com uma leitura já em curso.
  let queue: Promise<unknown> = Promise.resolve()
  function exclusive<R>(run: () => Promise<R>): Promise<R> {
    const result = queue.then(run)
    queue = result.catch(() => {})
    return result
  }

  async function flush(): Promise<FlushResult> {
    const batch = pending()
    if (batch.length === 0) return { sent: 0, pending: 0, error: null }
    try {
      await remote.push(batch)
    } catch (e) {
      return { sent: 0, pending: pending().length, error: e instanceof Error ? e.message : String(e) }
    }
    // Um item editado de novo durante o envio continua na fila com a versão nova.
    const sent = new Set(batch.map((item) => JSON.stringify(item)))
    const rest = pending().filter((item) => !sent.has(JSON.stringify(item)))
    write(cacheKey, overlay(cached(), batch))
    write(pendingKey, rest)
    return { sent: batch.length, pending: rest.length, error: null }
  }

  return {
    items: () => overlay(cached(), pending()),
    pendingCount: () => pending().length,
    save(item) {
      write(pendingKey, overlay(pending(), [item]))
      return exclusive(flush)
    },
    sync: () =>
      exclusive(async () => {
        const flushed = await flush()
        try {
          write(cacheKey, await remote.list())
          return { ...flushed, online: true }
        } catch (e) {
          const error = flushed.error ?? (e instanceof Error ? e.message : String(e))
          return { ...flushed, online: false, error }
        }
      }),
    clear() {
      write(cacheKey, [])
      write(pendingKey, [])
    },
  }
}
