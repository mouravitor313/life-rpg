import { describe, expect, it } from 'vitest'
import { createSessionStorage as create, VAULT_CHUNK_BYTES, type LegacyStorage, type SecretVault } from './vault.ts'

const KEY = 'sb-teste-auth-token'
const createSessionStorage = (options: { vault: SecretVault; legacy: LegacyStorage }) =>
  create({ ...options, warn: () => undefined })
/** Tamanho em UTF-8. Lança erro se o texto tiver um caractere partido ao meio. */
const bytes = (text: string) => encodeURIComponent(text).replace(/%../g, 'x').length

/** Cofre em memória com o limite do Windows. `failAt` derruba a enésima gravação. */
function fakeVault() {
  const data = new Map<string, string>()
  const state = { failAt: 0, down: false }
  const vault: SecretVault = {
    async get(key) {
      if (state.down) throw new Error('fora do ar')
      return data.get(key) ?? null
    },
    async set(key, value) {
      if (state.down || (state.failAt > 0 && --state.failAt === 0)) throw new Error('fora do ar')
      if (bytes(value) > 2560) throw new Error('valor grande demais')
      data.set(key, value)
    },
    async delete(key) {
      if (state.down) throw new Error('fora do ar')
      data.delete(key)
    },
  }
  return { vault, data, state }
}

function fakeLegacy(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => void data.delete(key),
  }
}

const session = (size: number, mark = 'x') => JSON.stringify({ sintetica: mark.repeat(size) })

describe('sessão no cofre', () => {
  it('guarda em partes uma sessão maior que o limite e a lê ao reabrir', async () => {
    const { vault, data } = fakeVault()
    const value = session(7000)
    await createSessionStorage({ vault, legacy: fakeLegacy() }).setItem(KEY, value)
    expect(Math.max(...[...data.values()].map(bytes))).toBeLessThanOrEqual(VAULT_CHUNK_BYTES)
    expect(await createSessionStorage({ vault, legacy: fakeLegacy() }).getItem(KEY)).toBe(value)
  })

  it('conta bytes e não parte acentos nem emojis', async () => {
    const { vault, data } = fakeVault()
    const storage = createSessionStorage({ vault, legacy: fakeLegacy() })
    const value = session(1500, 'aé🎲')
    await storage.setItem(KEY, value)
    expect(Math.max(...[...data.values()].map(bytes))).toBeLessThanOrEqual(VAULT_CHUNK_BYTES)
    expect(await storage.getItem(KEY)).toBe(value)
  })

  it('não deixa partes antigas quando a sessão encolhe, e sair apaga tudo', async () => {
    const { vault, data } = fakeVault()
    const storage = createSessionStorage({ vault, legacy: fakeLegacy() })
    await storage.setItem(KEY, session(9000))
    await storage.setItem(KEY, session(10))
    expect(data.size).toBe(2)
    expect(await storage.getItem(KEY)).toBe(session(10))
    await storage.removeItem(KEY)
    expect(data.size).toBe(0)
    expect(await storage.getItem(KEY)).toBeNull()
  })

  it('migra a sessão antiga e apaga a cópia sem cifra', async () => {
    const { vault } = fakeVault()
    const legacy = fakeLegacy({ [KEY]: session(5000), 'life-rpg:outbox': '[]' })
    expect(await createSessionStorage({ vault, legacy }).getItem(KEY)).toBe(session(5000))
    expect([...legacy.data.keys()]).toEqual(['life-rpg:outbox'])
    expect(await createSessionStorage({ vault, legacy }).getItem(KEY)).toBe(session(5000))
  })

  it('com sessão no cofre, ignora e apaga a cópia antiga', async () => {
    const { vault } = fakeVault()
    await createSessionStorage({ vault, legacy: fakeLegacy() }).setItem(KEY, session(10, 'n'))
    const legacy = fakeLegacy({ [KEY]: session(10, 'v') })
    expect(await createSessionStorage({ vault, legacy }).getItem(KEY)).toBe(session(10, 'n'))
    expect(legacy.data.size).toBe(0)
  })

  it('se a migração falha, mantém a cópia antiga e tenta de novo depois', async () => {
    const { vault, state } = fakeVault()
    const legacy = fakeLegacy({ [KEY]: session(5000) })
    state.failAt = 2
    expect(await createSessionStorage({ vault, legacy }).getItem(KEY)).toBe(session(5000))
    expect(legacy.data.size).toBe(1)
    expect(await createSessionStorage({ vault, legacy }).getItem(KEY)).toBe(session(5000))
    expect(legacy.data.size).toBe(0)
  })

  it('gravação interrompida preserva a sessão anterior', async () => {
    const { vault, data, state } = fakeVault()
    const legacy = fakeLegacy()
    await createSessionStorage({ vault, legacy }).setItem(KEY, session(5000, 'a'))
    state.failAt = 3
    await createSessionStorage({ vault, legacy }).setItem(KEY, session(5000, 'b'))
    const reopened = createSessionStorage({ vault, legacy })
    expect(await reopened.getItem(KEY)).toBe(session(5000, 'a'))
    await reopened.removeItem(KEY)
    expect(data.size).toBe(0)
  })

  it('cofre fora do ar: a sessão vale só na memória, sem cópia sem cifra', async () => {
    const { vault, state } = fakeVault()
    const legacy = fakeLegacy()
    state.down = true
    const storage = createSessionStorage({ vault, legacy })
    await storage.setItem(KEY, session(10))
    expect(await storage.getItem(KEY)).toBe(session(10))
    expect(legacy.data.size).toBe(0)
    expect(await createSessionStorage({ vault, legacy }).getItem(KEY)).toBeNull()
  })

  it('operações simultâneas acontecem em ordem', async () => {
    const { vault } = fakeVault()
    const storage = createSessionStorage({ vault, legacy: fakeLegacy() })
    const steps = [
      storage.setItem(KEY, session(5000, 'a')),
      storage.getItem(KEY),
      storage.setItem(KEY, session(5000, 'b')),
      storage.getItem(KEY),
    ]
    const results = await Promise.all(steps)
    expect(results[1]).toBe(session(5000, 'a'))
    expect(results[3]).toBe(session(5000, 'b'))
  })
})
