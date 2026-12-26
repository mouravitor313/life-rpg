import type { KeyValueStore } from './outbox.ts'

/** Cofre do sistema: guarda textos curtos, cifrados pelo sistema operacional. */
export interface SecretVault {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  /** Apagar uma chave que não existe não é erro. */
  delete(key: string): Promise<void>
}

/** O formato que o cliente do Supabase espera em `auth.storage`. */
export interface SessionStorage {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
  removeItem(key: string): Promise<void>
}

/** Onde a sessão ficava antes do cofre, sem cifra. */
export type LegacyStorage = Pick<KeyValueStore, 'getItem'> & { removeItem(key: string): void }

/**
 * Tamanho de cada parte, em bytes UTF-8. A sessão passa do que um cofre aceita por valor:
 * o do Windows vai até 2560 bytes, e o expo-secure-store recomenda não passar de 2048.
 */
export const VAULT_CHUNK_BYTES = 2000

type Slot = 'a' | 'b'

function utf8Size(char: string): number {
  const code = char.codePointAt(0)!
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
}

/** Divide sem partir nenhum caractere ao meio. */
function split(value: string): string[] {
  const parts: string[] = []
  let part = ''
  let size = 0
  for (const char of value) {
    const bytes = utf8Size(char)
    if (size + bytes > VAULT_CHUNK_BYTES) {
      parts.push(part)
      part = ''
      size = 0
    }
    part += char
    size += bytes
  }
  parts.push(part)
  return parts
}

/**
 * Guarda a sessão no cofre, em partes. A chave principal só diz qual conjunto vale ("a:3" são
 * três partes no conjunto `a`). Cada gravação usa o outro conjunto e troca a chave principal no
 * fim, então fechar o app no meio não estraga a sessão anterior.
 *
 * Na primeira leitura, a sessão antiga passa para o cofre e a cópia sem cifra é apagada.
 */
export function createSessionStorage(options: {
  vault: SecretVault
  legacy: LegacyStorage
  /** Recebe só um aviso fixo, nunca o conteúdo da sessão. */
  warn: (message: string) => void
}): SessionStorage {
  const { vault, legacy, warn } = options
  /** Só quando o cofre recusa a gravação: a sessão vale até fechar o app, e nunca vai sem cifra. */
  const memory = new Map<string, string>()

  const partKey = (key: string, slot: Slot, index: number) => `${key}.${slot}.${index}`

  async function current(key: string): Promise<{ slot: Slot; count: number } | null> {
    const match = /^([ab]):(\d+)$/.exec((await vault.get(key)) ?? '')
    return match ? { slot: match[1] as Slot, count: Number(match[2]) } : null
  }

  async function read(key: string): Promise<string | null> {
    const head = await current(key)
    if (!head) return null
    let value = ''
    for (let i = 0; i < head.count; i++) {
      const part = await vault.get(partKey(key, head.slot, i))
      if (part === null) return null
      value += part
    }
    return value
  }

  /** Apaga da última para a primeira: se parar no meio, as que sobram ainda são encontradas. */
  async function clearSlot(key: string, slot: Slot): Promise<void> {
    let count = 0
    while ((await vault.get(partKey(key, slot, count))) !== null) count++
    while (count > 0) await vault.delete(partKey(key, slot, --count))
  }

  async function write(key: string, value: string): Promise<void> {
    const previous = (await current(key))?.slot ?? 'b'
    const next: Slot = previous === 'a' ? 'b' : 'a'
    await clearSlot(key, next)
    const parts = split(value)
    for (const [i, part] of parts.entries()) await vault.set(partKey(key, next, i), part)
    await vault.set(key, `${next}:${parts.length}`)
    await clearSlot(key, previous)
  }

  // Uma operação por vez, para uma leitura não encontrar as partes pela metade.
  let queue: Promise<unknown> = Promise.resolve()
  function inOrder<T>(step: () => Promise<T>): Promise<T> {
    const result = queue.then(step)
    queue = result.catch(() => undefined)
    return result
  }

  return {
    getItem: (key) =>
      inOrder(async () => {
        const kept = memory.get(key)
        if (kept !== undefined) return kept
        const old = legacy.getItem(key)
        try {
          const stored = await read(key)
          if (stored !== null) {
            if (old !== null) legacy.removeItem(key)
            return stored
          }
          if (old === null) return null
          await write(key, old)
          // Só apaga a cópia antiga depois de conferir que a nova está legível.
          if ((await read(key)) === old) legacy.removeItem(key)
          return old
        } catch {
          warn('Cofre do sistema indisponível: a sessão não foi lida ou migrada.')
          return old
        }
      }),

    setItem: (key, value) =>
      inOrder(async () => {
        try {
          await write(key, value)
          memory.delete(key)
        } catch {
          warn('Cofre do sistema indisponível: será preciso entrar de novo ao reabrir o app.')
          memory.set(key, value)
        }
        legacy.removeItem(key)
      }),

    removeItem: (key) =>
      inOrder(async () => {
        memory.delete(key)
        legacy.removeItem(key)
        await vault.delete(key)
        await clearSlot(key, 'a')
        await clearSlot(key, 'b')
      }),
  }
}
