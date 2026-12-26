import { describe, expect, it } from 'vitest'
import { createTableStore, type KeyValueStore, type TableRemote } from './index.ts'

interface Item { id: string; name: string }

function setup() {
  const data = new Map<string, string>()
  const kv: KeyValueStore = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
  const rows = new Map<string, Item>()
  const state = { offline: false, onPush: () => {} }
  const remote: TableRemote<Item> = {
    async list() {
      if (state.offline) throw new Error('sem rede')
      return [...rows.values()]
    },
    async push(items) {
      if (state.offline) throw new Error('sem rede')
      state.onPush()
      for (const i of items) rows.set(i.id, i)
    },
  }
  const open = (namespace = 'u1') => createTableStore<Item>({ remote, kv, namespace, table: 't' })
  return { rows, state, open }
}

describe('tabela de módulo', () => {
  it('salva offline, sobrevive a reinício e envia no próximo sync', async () => {
    const { rows, state, open } = setup()
    state.offline = true
    expect(await open().save({ id: 'a', name: 'um' })).toMatchObject({ pending: 1, error: 'sem rede' })
    const reopened = open()
    expect(reopened.items()).toEqual([{ id: 'a', name: 'um' }])
    expect((await reopened.sync()).online).toBe(false)
    state.offline = false
    expect(await reopened.sync()).toMatchObject({ sent: 1, pending: 0, online: true, error: null })
    expect(rows.get('a')?.name).toBe('um')
  })

  it('várias edições offline enviam só a última versão', async () => {
    const { rows, state, open } = setup()
    const store = open()
    state.offline = true
    await store.save({ id: 'a', name: 'um' })
    await store.save({ id: 'a', name: 'dois' })
    expect(store.pendingCount()).toBe(1)
    state.offline = false
    await store.sync()
    expect(rows.get('a')?.name).toBe('dois')
  })

  it('edição feita durante um envio não se perde', async () => {
    const { rows, state, open } = setup()
    const store = open()
    let second: Promise<unknown> | undefined
    state.onPush = () => {
      state.onPush = () => {}
      second = store.save({ id: 'a', name: 'dois' })
    }
    await store.save({ id: 'a', name: 'um' })
    await second
    expect(store.items()).toEqual([{ id: 'a', name: 'dois' }])
    expect(rows.get('a')?.name).toBe('dois')
    expect(store.pendingCount()).toBe(0)
  })

  it('traz mudanças de outro aparelho e separa contas', async () => {
    const { rows, open } = setup()
    rows.set('b', { id: 'b', name: 'outro' })
    const store = open()
    await store.sync()
    expect(store.items()).toEqual([{ id: 'b', name: 'outro' }])
    expect(open('u2').items()).toEqual([])
    store.clear()
    expect(store.items()).toEqual([])
  })
})
