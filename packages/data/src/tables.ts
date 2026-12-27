import type { LifeEvent } from '@life-rpg/core'
import type { FlushResult, KeyValueStore } from './outbox.ts'
import type { EventStore, RecordResult, SyncResult } from './store.ts'
import { createTableStore, type TableRemote, type TableSpec, type TableStore } from './table.ts'

/** Tabelas dos módulos ligados, cada uma com o nome que o app usa para ela. `ItemOf` recupera o tipo de cada item. */
export type TableSpecs = Record<string, TableSpec<any, any, any>>

export type ItemOf<Spec> = Spec extends { fromRow(row: never): infer T } ? T : never
export type TableData<S extends TableSpecs> = { [K in keyof S]: ItemOf<S[K]>[] }

/** Todas as tabelas tratadas como uma só. */
export interface TableGroup<S extends TableSpecs> {
  items(): TableData<S>
  pendingCount(): number
  /** Grava localmente na hora e tenta enviar. */
  save<K extends keyof S>(name: K, item: ItemOf<S[K]>): Promise<FlushResult>
  /** Como `save`, para vários itens da mesma tabela: uma gravação local e um envio só. */
  saveMany<K extends keyof S>(name: K, items: readonly ItemOf<S[K]>[]): Promise<FlushResult>
  /**
   * Apaga de fato as linhas do usuário nestas tabelas, no servidor e no aparelho, uma por vez e
   * na ordem dada. Para no primeiro erro, sem mexer nas seguintes; repetir é seguro.
   */
  removeAll(names: readonly (keyof S)[]): Promise<void>
  /** Um resultado por tabela, na ordem da lista. */
  sync(): Promise<SyncResult[]>
  clear(): void
}

export interface TableGroupOptions {
  remote(spec: TableSpecs[string]): TableRemote<{ id: string }>
  kv: KeyValueStore
  /** Prefixo das chaves; use o id do usuário para não misturar contas. */
  namespace: string
}

export function createTableGroup<S extends TableSpecs>(
  specs: S,
  { remote, kv, namespace }: TableGroupOptions,
): TableGroup<S> {
  // A chave local vem de `spec.table`, e não do nome na lista: renomear na lista não perde dados.
  const stores = new Map<keyof S, TableStore<{ id: string }>>(
    Object.entries(specs).map(([name, spec]) => [
      name,
      createTableStore({ remote: remote(spec), kv, namespace, table: spec.table }),
    ]),
  )
  const all = [...stores.values()]

  return {
    items: () => Object.fromEntries([...stores].map(([name, store]) => [name, store.items()])) as TableData<S>,
    pendingCount: () => all.reduce((total, store) => total + store.pendingCount(), 0),
    save: (name, item) => stores.get(name)!.save(item as { id: string }),
    saveMany: (name, items) => stores.get(name)!.saveMany(items as readonly { id: string }[]),
    async removeAll(names) {
      for (const name of names) await stores.get(name)!.removeAll()
    },
    sync: () => Promise.all(all.map((store) => store.sync())),
    clear: () => all.forEach((store) => store.clear()),
  }
}

/**
 * Grava o estado de um módulo junto com os eventos que a mudança gerou. As duas gravações
 * locais acontecem já nesta chamada; a promessa espera só a rede.
 */
export function commitChange(
  store: EventStore,
  save: () => Promise<FlushResult>,
  created: readonly LifeEvent[],
): Promise<[FlushResult, RecordResult | null]> {
  // Esses eventos têm id derivado do fato: o que já está registrado não vai de novo.
  const known = new Set(store.events().map((e) => e.id))
  const fresh = created.filter((e) => !known.has(e.id))
  return Promise.all([save(), fresh.length > 0 ? store.record(...fresh) : null])
}

/** O que gravar de uma vez: registros de uma tabela e os eventos que eles geraram. */
export interface ChangePlan<T> {
  records: readonly T[]
  events: readonly LifeEvent[]
}

/**
 * Como `commitChange`, para vários registros. `plan` recebe o que está no aparelho neste instante,
 * e não o que a tela mostrava. Quando a promessa se cumpre, tudo já está gravado no aparelho; se
 * algo não foi, ela falha. `sending` acompanha a rede, e é nulo se não havia o que gravar.
 */
export async function commitMany<S extends TableSpecs, K extends keyof S>(
  store: EventStore,
  group: TableGroup<S>,
  name: K,
  plan: (data: TableData<S>, history: readonly LifeEvent[]) => ChangePlan<ItemOf<S[K]>>,
): Promise<{ sending: ReturnType<typeof commitChange> | null }> {
  const { records, events } = plan(group.items(), store.events())
  if (records.length === 0 && events.length === 0) return { sending: null }
  const sending = commitChange(store, () => group.saveMany(name, records), events)
  const known = new Set(store.events().map((e) => e.id))
  if (events.some((e) => !known.has(e.id))) {
    await sending // traz o motivo da recusa
    throw new Error('Os eventos não foram gravados no aparelho.')
  }
  return { sending }
}
