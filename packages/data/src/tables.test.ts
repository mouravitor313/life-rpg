import { createRegistry, defineModule, type LifeEvent } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import {
  commitChange, commitMany, createEventStore, createTableGroup, type EventRemote, type KeyValueStore, type TableRemote, type TableSpec,
} from './index.ts'

interface Book { id: string; title: string }
interface Walk { id: string; steps: number }

const books: TableSpec<Book, Book> = { table: 'midia_books', columns: '*', toRow: (b) => b, fromRow: (r) => r }
const walks: TableSpec<Walk, Walk> = { table: 'corpo_walks', columns: '*', toRow: (w) => w, fromRow: (r) => r }

function setup() {
  const data = new Map<string, string>()
  const kv: KeyValueStore = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
  const down = new Set<string>()
  const rows: Record<string, Map<string, { id: string }>> = { midia_books: new Map(), corpo_walks: new Map() }
  const remote = ({ table }: { table: string }): TableRemote<{ id: string }> => {
    const check = () => {
      if (down.has(table)) throw new Error(`${table} fora do ar`)
    }
    return {
      async list() {
        check()
        return [...rows[table]!.values()]
      },
      async push(items) {
        check()
        for (const i of items) rows[table]!.set(i.id, i)
      },
      async removeAll() {
        check()
        rows[table]!.clear()
      },
    }
  }
  const open = () => createTableGroup({ books, walks }, { remote, kv, namespace: 'u1' })
  return { data, kv, down, rows, open }
}

describe('grupo de tabelas', () => {
  it('lê o cache e a fila nas chaves que os apps já usam', () => {
    const { data, open } = setup()
    data.set('life-rpg.u1.midia_books', JSON.stringify([{ id: 'a', title: 'salvo' }]))
    data.set('life-rpg.u1.midia_books.outbox', JSON.stringify([{ id: 'b', title: 'na fila' }]))
    const group = open()
    expect(group.items()).toEqual({ books: [{ id: 'a', title: 'salvo' }, { id: 'b', title: 'na fila' }], walks: [] })
    expect(group.pendingCount()).toBe(1)
  })

  it('cada item vai para a sua tabela, e as pendências somam', async () => {
    const { down, rows, open } = setup()
    const group = open()
    down.add('midia_books').add('corpo_walks')
    await group.save('books', { id: 'a', title: 'um' })
    await group.save('walks', { id: 'a', steps: 10 })
    expect(group.pendingCount()).toBe(2)
    down.clear()
    expect((await group.sync()).map((r) => r.sent)).toEqual([1, 1])
    expect(rows['midia_books']!.get('a')).toEqual({ id: 'a', title: 'um' })
    expect(rows['corpo_walks']!.get('a')).toEqual({ id: 'a', steps: 10 })
    expect(group.pendingCount()).toBe(0)
  })

  it('uma tabela fora do ar não impede as outras', async () => {
    const { down, rows, open } = setup()
    rows['corpo_walks']!.set('w', { id: 'w', steps: 5 } as Walk)
    down.add('midia_books')
    const group = open()
    const results = await group.sync()
    expect(results.map((r) => r.online)).toEqual([false, true])
    expect(results[0]!.error).toBe('midia_books fora do ar')
    expect(group.items().walks).toEqual([{ id: 'w', steps: 5 }])
  })

  it('limpar apaga cache e fila de todas', async () => {
    const { down, open } = setup()
    const group = open()
    await group.save('books', { id: 'a', title: 'um' })
    down.add('corpo_walks')
    await group.save('walks', { id: 'a', steps: 1 })
    group.clear()
    expect(group.items()).toEqual({ books: [], walks: [] })
    expect(group.pendingCount()).toBe(0)
  })
})

describe('lote e exclusão no grupo', () => {
  it('o lote vai para a tabela certa', async () => {
    const { rows, open } = setup()
    await open().saveMany('walks', [{ id: 'a', steps: 1 }, { id: 'b', steps: 1 }])
    expect(rows['corpo_walks']!.size).toBe(2)
    expect(rows['midia_books']!.size).toBe(0)
  })

  it('apaga só as tabelas pedidas e para na que falhar', async () => {
    const { down, rows, open } = setup()
    const group = open()
    await group.save('books', { id: 'a', title: 'um' })
    await group.save('walks', { id: 'a', steps: 1 })
    down.add('corpo_walks')
    await expect(group.removeAll(['walks', 'books'])).rejects.toThrow('fora do ar')
    expect(group.items()).toMatchObject({ books: [{ id: 'a' }], walks: [{ id: 'a' }] })
    down.clear()
    await group.removeAll(['walks'])
    expect(group.items()).toMatchObject({ books: [{ id: 'a' }], walks: [] })
    expect(rows['corpo_walks']!.size).toBe(0)
  })
})

describe('estado e eventos juntos', () => {
  const event = (n: number): LifeEvent => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    module: 't', type: 't.done', occurredAt: '2026-12-26T12:00:00.000Z', payload: {}, source: 'manual',
  })

  function withEvents() {
    const base = setup()
    const sent: string[] = []
    const remote: EventRemote = {
      list: async () => [],
      push: async (events) => void sent.push(...events.map((e) => e.id)),
      listLedger: async () => [],
      upsertLedger: async () => {},
      removeLedger: async () => {},
    }
    const anything = { safeParse: (data: unknown) => ({ success: true, data }) } as never
    const registry = createRegistry([defineModule({ id: 't', version: '1.0.0', events: { 't.done': anything }, xpRules: [] })])
    return { ...base, sent, group: base.open(), store: createEventStore({ remote, kv: base.kv, registry, namespace: 'u1' }) }
  }

  it('grava os dois no aparelho antes de esperar a rede', async () => {
    const { group, store } = withEvents()
    const committing = commitChange(store, () => group.save('books', { id: 'a', title: 'um' }), [event(1)])
    expect(group.items().books).toHaveLength(1)
    expect(store.events().map((e) => e.id)).toEqual([event(1).id])
    const [saved, recorded] = await committing
    expect(saved.error).toBeNull()
    expect(recorded).toMatchObject({ error: null, ledgerError: null })
  })

  it('não reenvia evento já registrado e aceita mudança sem evento', async () => {
    const { group, store, sent } = withEvents()
    const save = () => group.save('books', { id: 'a', title: 'um' })
    await commitChange(store, save, [event(1)])
    await commitChange(store, save, [event(1), event(2)])
    expect(sent).toEqual([event(1).id, event(2).id])
    expect((await commitChange(store, save, [event(2)]))[1]).toBeNull()
    expect((await commitChange(store, save, []))[1]).toBeNull()
  })

  it('em lote, planeja com o que está no aparelho e não espera a rede', async () => {
    const { group, store, sent } = withEvents()
    await group.save('books', { id: 'a', title: 'um' })
    const { sending } = await commitMany(store, group, 'books', ({ books: [first] }, history) => ({
      records: [{ id: 'a', title: `${first!.title} e ${history.length}` }, { id: 'b', title: 'dois' }],
      events: [event(1), event(2)],
    }))
    expect(group.items().books).toEqual([{ id: 'a', title: 'um e 0' }, { id: 'b', title: 'dois' }])
    expect(store.events()).toHaveLength(2)
    expect((await sending)![0]).toMatchObject({ sent: 2, error: null })
    expect(sent).toHaveLength(2)
    expect(await commitMany(store, group, 'books', () => ({ records: [], events: [] }))).toEqual({ sending: null })
  })

  it('em lote, falha se o evento não foi gravado no aparelho', async () => {
    const { group, store } = withEvents()
    const unknown = { ...event(1), type: 't.desconhecido' }
    await expect(commitMany(store, group, 'books', () => ({ records: [], events: [unknown] }))).rejects.toThrow()
    expect(store.events()).toEqual([])
  })
})
