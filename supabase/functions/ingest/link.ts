import { isIPv4, isPublicAddress } from './address.ts'
import { IngestError } from './errors.ts'

export const LINK_MAX_BYTES = 10 * 1024 * 1024
export const LINK_TIMEOUT_MS = 20_000
const MAX_REDIRECTS = 5
const MAX_HEAD_BYTES = 64 * 1024

export interface Connection {
  readable: ReadableStream<Uint8Array>
  writable: WritableStream<Uint8Array>
  close(): void
}

/** A rede. Os testes trocam por um servidor local. */
export interface Network {
  resolve(host: string): Promise<string[]>
  /** Conecta no endereço dado. Com `tlsHost`, usa TLS e confere o certificado desse nome. */
  connect(address: string, port: number, tlsHost: string | null): Promise<Connection>
}

export interface Page {
  type: string
  charset: string | null
  body: Uint8Array
}

/**
 * Baixa o link sem deixar a função alcançar endereços internos. O endereço é conferido e a conexão
 * vai para esse mesmo endereço: com `fetch`, o nome seria resolvido outra vez e poderia apontar para
 * outro lugar. O runtime não oferece `fetch` com endereço fixo, então o HTTP/1.1 é lido aqui.
 */
export async function fetchLink(link: string, network: Network, timeoutMs = LINK_TIMEOUT_MS): Promise<Page> {
  const deadline = Date.now() + timeoutMs
  let current: Connection | null = null
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true
      current?.close()
      reject(new IngestError('link_timeout'))
    }, timeoutMs)
  })

  async function follow(): Promise<Page> {
    let url = link
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const target = parse(url)
      const address = await pickAddress(target.hostname, network)
      if (expired) throw new IngestError('link_timeout')
      const secure = target.protocol === 'https:'
      const connection = await network.connect(address, secure ? 443 : 80, secure ? target.hostname : null)
      current = connection
      if (expired) connection.close()
      try {
        const next = await request(connection, target, deadline)
        if (typeof next !== 'string') return next
        url = next
      } finally {
        connection.close()
      }
    }
    throw new IngestError('link_unreachable')
  }

  try {
    return await Promise.race([follow(), timeout])
  } catch (e) {
    if (e instanceof IngestError) throw e
    throw new IngestError('link_unreachable')
  } finally {
    clearTimeout(timer)
  }
}

/** Só HTTP e HTTPS, nas portas padrão e sem usuário e senha no endereço. */
function parse(link: string): URL {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    throw new IngestError('link_blocked')
  }
  // `port` fica vazia quando é a padrão do esquema.
  if (!/^https?:$/.test(url.protocol) || url.port !== '' || url.username || url.password) throw new IngestError('link_blocked')
  return url
}

async function pickAddress(host: string, network: Network): Promise<string> {
  // O `URL` já converteu formas como 0x7f.1 e 2130706433 em 127.0.0.1.
  const literal = host.startsWith('[') ? host.slice(1, -1) : isIPv4(host) ? host : null
  if (literal === null && !host.replace(/\.$/, '').includes('.')) throw new IngestError('link_blocked') // localhost, nomes de rede interna
  const addresses = literal ? [literal] : await network.resolve(host)
  if (addresses.length === 0) throw new IngestError('link_unreachable')
  // Um endereço interno entre os públicos já é motivo para recusar.
  if (!addresses.every(isPublicAddress)) throw new IngestError('link_blocked')
  return addresses[0]!
}

/** Faz o GET e devolve a página ou, em redirecionamento, o próximo endereço. */
async function request(connection: Connection, url: URL, deadline: number): Promise<Page | string> {
  const writer = connection.writable.getWriter()
  await writer.write(
    new TextEncoder().encode(
      `GET ${url.pathname}${url.search} HTTP/1.1\r\nHost: ${url.host}\r\nUser-Agent: Mozilla/5.0 (compatible; ingest/1.0)\r\n` +
        'Accept: text/html,application/xhtml+xml,application/pdf,text/plain;q=0.8\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n',
    ),
  )
  writer.releaseLock()

  const source = new Source(connection.readable.getReader(), deadline)
  let head = await readHead(source)
  while (head.status >= 100 && head.status < 200) head = await readHead(source)
  const { status, headers } = head

  if ([301, 302, 303, 307, 308].includes(status)) {
    const location = headers.get('location')
    if (!location) throw new IngestError('link_unreachable')
    return new URL(location, url).href
  }
  if (status !== 200) throw new IngestError('link_status')

  const contentType = headers.get('content-type') ?? ''
  const type = contentType.split(';')[0]!.trim().toLowerCase()
  if (!['text/html', 'application/xhtml+xml', 'application/pdf', 'text/plain'].includes(type)) throw new IngestError('link_type')

  const body = headers.get('transfer-encoding')?.toLowerCase().includes('chunked')
    ? readChunked(source)
    : readPlain(source, contentLength(headers))
  return {
    type,
    charset: /charset="?([^";\s]+)/i.exec(contentType)?.[1] ?? null,
    body: await collect(decode(body, headers.get('content-encoding') ?? null)),
  }
}

/**
 * PROBLEMA: `Number()` aceitava tamanhos como `0.5`. A leitura pedia meio byte, recebia uma parte vazia e
 *   repetia para sempre sem devolver o controle, então nem o prazo do link disparava.
 * SOLUÇÃO: aceitar só dígitos. `Source.read` também confere o prazo pelo relógio e recusa leitura que não avança.
 * PROVA: teste "tamanho declarado inválido é recusado", em `supabase/tests/link.test.ts`.
 * FONTES: RFC 9110 §8.6 (`Content-Length = 1*DIGIT`), https://www.rfc-editor.org/rfc/rfc9110#section-8.6
 */
function contentLength(headers: Map<string, string>): number | null {
  const declared = headers.get('content-length')
  if (declared === undefined) return null
  if (!/^\d+$/.test(declared)) throw new IngestError('link_unreachable')
  return Number(declared)
}

/** Leitura em sequência, com sobra guardada entre uma e outra. */
class Source {
  #rest: Uint8Array = new Uint8Array(0)
  readonly #reader: ReadableStreamDefaultReader<Uint8Array>
  readonly #deadline: number
  constructor(reader: ReadableStreamDefaultReader<Uint8Array>, deadline: number) {
    this.#reader = reader
    this.#deadline = deadline
  }

  /** Até `max` bytes, ou nulo no fim da conexão. */
  async read(max: number): Promise<Uint8Array | null> {
    // O temporizador não roda enquanto houver dados já recebidos; o relógio vale sempre.
    if (Date.now() > this.#deadline) throw new IngestError('link_timeout')
    if (!(max >= 1)) throw new IngestError('link_unreachable')
    while (this.#rest.length === 0) {
      const { done, value } = await this.#reader.read()
      if (done) return null
      this.#rest = value
    }
    const part = this.#rest.subarray(0, max)
    this.#rest = this.#rest.subarray(part.length)
    return part
  }

  async line(): Promise<string> {
    const bytes: number[] = []
    for (;;) {
      const byte = (await this.read(1))?.[0]
      if (byte === undefined || bytes.length > MAX_HEAD_BYTES) throw new IngestError('link_unreachable')
      if (byte === 10) return new TextDecoder().decode(new Uint8Array(bytes)).replace(/\r$/, '')
      bytes.push(byte)
    }
  }
}

async function readHead(source: Source): Promise<{ status: number; headers: Map<string, string> }> {
  const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(await source.line())?.[1])
  if (!status) throw new IngestError('link_unreachable')
  // Um `Headers` recusaria valores com acento, e o site inteiro falharia por um cabeçalho que nem é usado.
  const headers = new Map<string, string>()
  let size = 0
  for (let line = await source.line(); line !== ''; line = await source.line()) {
    size += line.length
    if (size > MAX_HEAD_BYTES) throw new IngestError('link_unreachable')
    const colon = line.indexOf(':')
    if (colon < 1) continue
    const name = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()
    headers.set(name, headers.has(name) ? `${headers.get(name)}, ${value}` : value)
  }
  return { status, headers }
}

async function* readPlain(source: Source, length: number | null): AsyncGenerator<Uint8Array> {
  if (length !== null && length > LINK_MAX_BYTES) throw new IngestError('too_large')
  let left = length ?? Infinity
  while (left > 0) {
    const part = await source.read(left)
    if (!part) {
      if (length === null) return // sem tamanho declarado, o corpo vai até a conexão fechar
      throw new IngestError('link_unreachable')
    }
    left -= part.length
    yield part
  }
}

async function* readChunked(source: Source): AsyncGenerator<Uint8Array> {
  for (;;) {
    const declared = (await source.line()).split(';')[0]!.trim()
    if (!/^[0-9a-f]{1,8}$/i.test(declared)) throw new IngestError('link_unreachable')
    const size = parseInt(declared, 16)
    if (size === 0) return
    yield* readPlain(source, size)
    await source.line()
  }
}

/** Pedimos sem compressão, mas há servidor que comprime assim mesmo. */
async function* decode(body: AsyncGenerator<Uint8Array>, encoding: string | null): AsyncGenerator<Uint8Array> {
  const format = encoding?.trim().toLowerCase() || 'identity'
  if (format === 'identity') return yield* body
  if (format !== 'gzip' && format !== 'deflate') throw new IngestError('link_type')
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      const { done, value } = await body.next()
      if (done) controller.close()
      else controller.enqueue(new Uint8Array(value))
    },
  }).pipeThrough(new DecompressionStream(format))
  const reader = stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    yield value
  }
}

/** O limite vale para o que sai da descompressão. */
async function collect(body: AsyncGenerator<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of body) {
    size += part.length
    if (size > LINK_MAX_BYTES) throw new IngestError('too_large')
    parts.push(part)
  }
  const all = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    all.set(part, offset)
    offset += part.length
  }
  return all
}

/** Texto da página, na codificação do cabeçalho ou da `<meta>`; na falta, UTF-8. */
export function pageText({ body, charset }: Page): string {
  const declared = charset ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(body.subarray(0, 2048)))?.[1]
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(body)
  } catch {
    return new TextDecoder().decode(body)
  }
}
