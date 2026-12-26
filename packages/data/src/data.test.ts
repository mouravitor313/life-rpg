import { createRegistry, defineModule, type LifeEvent, type XpEntry, type XpRule } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import { createEventStore, createOutbox, type EventRemote, type KeyValueStore } from './index.ts'

function memoryKv(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}

let seq = 0
function event(occurredAt = '2026-12-24T12:00:00.000Z'): LifeEvent {
  seq++
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    module: 't',
    type: 't.done',
    occurredAt,
    payload: {},
    source: 'manual',
  }
}

/** Servidor falso: guarda por id (como o upsert que ignora repetidos) e pode ficar offline. */
function fakeRemote() {
  const rows = new Map<string, LifeEvent>()
  const ledger = new Map<string, XpEntry>()
  const state = { offline: false, ledgerDown: false, pushes: 0, ledgerWrites: 0 }
  const key = (e: XpEntry) => `${e.eventId}|${e.rule}`
  const remote: EventRemote = {
    async list() {
      if (state.offline) throw new Error('sem rede')
      return [...rows.values()]
    },
    async push(events) {
      if (state.offline) throw new Error('sem rede')
      state.pushes++
      for (const e of events) if (!rows.has(e.id)) rows.set(e.id, e)
    },
    async listLedger() {
      if (state.offline || state.ledgerDown) throw new Error('sem ledger')
      return [...ledger.values()]
    },
    async upsertLedger(entries) {
      if (state.offline || state.ledgerDown) throw new Error('sem ledger')
      state.ledgerWrites++
      for (const e of entries) {
        if (!rows.has(e.eventId)) throw new Error('viola a chave estrangeira')
        ledger.set(key(e), e)
      }
    },
    async removeLedger(entries) {
      state.ledgerWrites++
      for (const e of entries) ledger.delete(key(e))
    },
  }
  return { remote, rows, ledger, state }
}

const registryWith = (xpRules: XpRule[]) =>
  createRegistry([
    defineModule({ id: 't', version: '0', events: { 't.done': { safeParse: (v: unknown) => ({ success: true, data: v }) } as never }, xpRules }),
  ])
const registry = registryWith([])
const capped = registryWith([{ id: 'r', on: 't.done', attribute: 'mente', xp: () => 10, dailyCap: 15 }])

describe('fila de saída', () => {
  it('mantém os eventos quando o envio falha e envia depois', async () => {
    const kv = memoryKv()
    let online = false
    const sent: LifeEvent[] = []
    const outbox = createOutbox(kv, async (batch) => {
      if (!online) throw new Error('sem rede')
      sent.push(...batch)
    })
    const a = event()
    const b = event()
    outbox.enqueue(a)
    outbox.enqueue(b)

    expect(await outbox.flush()).toEqual({ sent: 0, pending: 2, error: 'sem rede' })
    expect(outbox.pending()).toHaveLength(2)

    online = true
    expect(await outbox.flush()).toEqual({ sent: 2, pending: 0, error: null })
    expect(sent.map((e) => e.id)).toEqual([a.id, b.id])
    expect(outbox.pending()).toEqual([])
  })

  it('não enfileira o mesmo id duas vezes', () => {
    const outbox = createOutbox(memoryKv(), async () => {})
    const a = event()
    outbox.enqueue(a)
    outbox.enqueue(a)
    expect(outbox.pending()).toHaveLength(1)
  })

  it('preserva o que entrou na fila durante um envio', async () => {
    const kv = memoryKv()
    const late = event()
    let outbox: ReturnType<typeof createOutbox>
    outbox = createOutbox(kv, async () => {
      outbox.enqueue(late)
    })
    outbox.enqueue(event())
    expect(await outbox.flush()).toMatchObject({ sent: 1, pending: 1 })
    expect(outbox.pending().map((e) => e.id)).toEqual([late.id])
  })

  it('um envio pedido durante outro manda o que entrou depois', async () => {
    const sent: LifeEvent[] = []
    const outbox = createOutbox(memoryKv(), async (b) => void sent.push(...b))
    outbox.enqueue(event())
    const first = outbox.flush()
    outbox.enqueue(event())
    await Promise.all([first, outbox.flush()])
    expect(sent).toHaveLength(2)
    expect(outbox.pending()).toEqual([])
  })

  it('sobrevive a reinício: a fila vem do armazenamento', async () => {
    const kv = memoryKv()
    createOutbox(kv, async () => { throw new Error('x') }).enqueue(event())
    const sent: LifeEvent[] = []
    const reopened = createOutbox(kv, async (b) => void sent.push(...b))
    await reopened.flush()
    expect(sent).toHaveLength(1)
  })

  it('trata armazenamento corrompido como fila vazia', () => {
    const kv = memoryKv()
    kv.setItem('life-rpg.outbox', '{nao é json')
    expect(createOutbox(kv, async () => {}).pending()).toEqual([])
  })
})

describe('loja de eventos', () => {
  it('grava online: vai ao servidor e continua visível', async () => {
    const { remote, rows } = fakeRemote()
    const store = createEventStore({ remote, kv: memoryKv(), registry, namespace: 'u1' })
    const a = event()
    expect(await store.record(a)).toMatchObject({ sent: 1, error: null })
    expect(rows.has(a.id)).toBe(true)
    expect(store.events().map((e) => e.id)).toEqual([a.id])
    expect(store.pendingCount()).toBe(0)
  })

  it('grava vários eventos de uma vez, ou nenhum se um for inválido', async () => {
    const { remote, rows } = fakeRemote()
    const store = createEventStore({ remote, kv: memoryKv(), registry, namespace: 'u1' })
    expect(await store.record(event(), event())).toMatchObject({ sent: 2, pending: 0 })
    await expect(store.record(event(), { ...event(), type: 'nao.existe' })).rejects.toThrow()
    expect(rows.size).toBe(2)
    expect(store.pendingCount()).toBe(0)
  })

  it('grava offline: aparece na tela, fica pendente e sobe no próximo sync', async () => {
    const { remote, rows, state } = fakeRemote()
    const store = createEventStore({ remote, kv: memoryKv(), registry, namespace: 'u1' })
    state.offline = true
    const a = event()
    expect((await store.record(a)).error).toBe('sem rede')
    expect(store.events().map((e) => e.id)).toEqual([a.id])
    expect(store.pendingCount()).toBe(1)
    expect((await store.sync()).online).toBe(false)

    state.offline = false
    expect(await store.sync()).toMatchObject({ sent: 1, pending: 0, online: true, error: null })
    expect(rows.has(a.id)).toBe(true)
    expect(store.events()).toHaveLength(1)
  })

  it('sync traz eventos criados em outro aparelho, em ordem de tempo', async () => {
    const { remote, rows } = fakeRemote()
    const store = createEventStore({ remote, kv: memoryKv(), registry, namespace: 'u1' })
    const mine = event('2026-12-24T12:00:00.000Z')
    await store.record(mine)
    const other = event('2026-12-23T08:00:00.000Z')
    rows.set(other.id, other)
    await store.sync()
    expect(store.events().map((e) => e.id)).toEqual([other.id, mine.id])
  })

  it('recusa evento inválido sem enfileirar', async () => {
    const { remote, state } = fakeRemote()
    const store = createEventStore({ remote, kv: memoryKv(), registry, namespace: 'u1' })
    await expect(store.record({ ...event(), type: 'outro.tipo' })).rejects.toThrow(/desconhecido/)
    expect(store.pendingCount()).toBe(0)
    expect(state.pushes).toBe(0)
  })

  it('separa contas pelo namespace e limpa só a própria', async () => {
    const kv = memoryKv()
    const { remote, state } = fakeRemote()
    state.offline = true
    const u1 = createEventStore({ remote, kv, registry, namespace: 'u1' })
    const u2 = createEventStore({ remote, kv, registry, namespace: 'u2' })
    await u1.record(event())
    expect(u2.events()).toEqual([])
    await u2.record(event())
    u1.clear()
    expect(u1.events()).toEqual([])
    expect(u2.events()).toHaveLength(1)
  })
})

describe('ledger de XP', () => {
  const open = (r: ReturnType<typeof fakeRemote>, reg = capped, kv = memoryKv()) =>
    createEventStore({ remote: r.remote, kv, registry: reg, namespace: 'u1' })
  const amounts = (r: ReturnType<typeof fakeRemote>) => [...r.ledger.values()].map((e) => e.amount)

  it('grava o XP junto com o evento, respeitando o teto diário', async () => {
    const r = fakeRemote()
    const store = open(r)
    await store.record(event('2026-12-24T12:00:00.000Z'))
    await store.record(event('2026-12-24T13:00:00.000Z'))
    await store.record(event('2026-12-24T14:00:00.000Z'))
    expect(amounts(r)).toEqual([10, 5])
  })

  it('preenche o ledger de eventos antigos e não regrava o que já está certo', async () => {
    const r = fakeRemote()
    const old = event()
    r.rows.set(old.id, old)
    const store = open(r)
    expect((await store.sync()).error).toBeNull()
    expect(amounts(r)).toEqual([10])
    expect(r.state.ledgerWrites).toBe(1)
    await store.sync()
    expect(r.state.ledgerWrites).toBe(1)
  })

  it('desfazer tira o XP do banco na hora e devolve o teto aos outros eventos do dia', async () => {
    const { remote, ledger } = fakeRemote()
    const store = createEventStore({ remote, kv: memoryKv(), registry: capped, namespace: 'u' })
    const [a, b] = [event('2026-12-24T12:00:00.000Z'), event('2026-12-24T13:00:00.000Z')]
    await store.record(a, b)
    expect([...ledger.values()].map((e) => e.amount)).toEqual([10, 5])
    await store.record({ ...event('2026-12-24T14:00:00.000Z'), payload: { undoes: a.id } })
    expect([...ledger.values()]).toMatchObject([{ eventId: b.id, amount: 10 }])
  })

  it('evento que chega atrasado redistribui o teto do dia', async () => {
    const r = fakeRemote()
    const store = open(r)
    await store.record(event('2026-12-24T13:00:00.000Z'))
    await store.record(event('2026-12-24T14:00:00.000Z'))
    const late = event('2026-12-24T12:00:00.000Z')
    r.rows.set(late.id, late)
    await store.sync()
    expect(amounts(r).reduce((a, b) => a + b, 0)).toBe(15)
    expect(r.ledger.get(`${late.id}|t/r`)?.amount).toBe(10)
  })

  it('mudar ou remover uma regra recalcula o histórico', async () => {
    const r = fakeRemote()
    await open(r).record(event())
    await open(r, registryWith([{ id: 'r', on: 't.done', attribute: 'vigor', xp: () => 30 }])).sync()
    expect([...r.ledger.values()]).toMatchObject([{ attribute: 'vigor', amount: 30 }])
    await open(r, registry).sync()
    expect(r.ledger.size).toBe(0)
  })

  it('não apaga XP de evento ou módulo que este aparelho não conhece', async () => {
    const r = fakeRemote()
    const foreign = { ...event(), module: 'novo', type: 'novo.feito' }
    r.rows.set(foreign.id, foreign)
    const entry = { rule: 'novo/x', attribute: 'vigor', amount: 7, occurredAt: foreign.occurredAt } as const
    r.ledger.set('a', { ...entry, eventId: foreign.id })
    r.ledger.set('b', { ...entry, eventId: 'ainda-nao-listado' })
    await open(r).sync()
    expect(r.ledger.size).toBe(2)
  })

  it('falha do ledger não perde o evento e o próximo sync corrige', async () => {
    const r = fakeRemote()
    const store = open(r)
    r.state.ledgerDown = true
    const result = await store.record(event())
    expect(result).toMatchObject({ sent: 1, pending: 0, error: null })
    expect(result.ledgerError).toContain('sem ledger')
    expect(await store.sync()).toMatchObject({ online: true, error: expect.stringContaining('sem ledger') })
    r.state.ledgerDown = false
    expect((await store.sync()).error).toBeNull()
    expect(amounts(r)).toEqual([10])
  })

  it('ao voltar a rede, registrar um evento mantém visível e pontua o que estava na fila', async () => {
    const r = fakeRemote()
    const store = open(r)
    r.state.offline = true
    await store.record(event('2026-12-23T12:00:00.000Z'))
    r.state.offline = false
    await store.record(event('2026-12-24T12:00:00.000Z'))
    expect(store.events()).toHaveLength(2)
    expect(amounts(r)).toEqual([10, 10])
  })
})
