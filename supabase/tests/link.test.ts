import { createServer, type RequestListener, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { Duplex } from 'node:stream'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isPublicAddress } from '../functions/ingest/address.ts'
import { fetchLink, LINK_MAX_BYTES, type Network, pageText } from '../functions/ingest/link.ts'

const PUBLIC = '93.184.215.14'
let server: Server | undefined
afterEach(() => {
  server?.closeAllConnections()
  server?.close()
})

/** Site falso: os nomes resolvem para endereços públicos, e a conexão cai no servidor local. */
async function site(listener: RequestListener, dns: Record<string, string[]> = {}) {
  server = createServer(listener)
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  const dialed: [string, number, string | null][] = []
  const network: Network = {
    resolve: async (host) => dns[host] ?? [PUBLIC],
    connect: async (address, wanted, tlsHost) => {
      dialed.push([address, wanted, tlsHost])
      const socket = connect(port, '127.0.0.1')
      socket.on('error', () => {})
      const { readable, writable } = Duplex.toWeb(socket) as unknown as { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }
      return { readable, writable, close: () => socket.destroy() }
    },
  }
  return { network, dialed }
}
/** Resposta escrita byte a byte, para o que o servidor do Node não deixa enviar. */
const raw = (network: Network, response: string | Uint8Array): Network => ({
  ...network,
  connect: async () => ({ readable: new Response(new Uint8Array(Buffer.from(response))).body!, writable: new WritableStream(), close() {} }),
})
const html: RequestListener = (_, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<p>olá</p>')

describe('endereços', () => {
  it('só os da internet pública passam', () => {
    for (const a of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
      '::1', '::', 'fe80::1', 'fd00:ec2::254', 'fc00::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', '2001::1', 'ff02::1', 'x', '']) {
      expect(isPublicAddress(a), a).toBe(false)
    }
    for (const a of [PUBLIC, '8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700::6810:1', '2001:4860:4860::8888']) expect(isPublicAddress(a), a).toBe(true)
  })

  it('recusa links locais, de metadados, com porta, credencial ou outro esquema, sem conectar', async () => {
    const { network, dialed } = await site(html, { 'interno.exemplo.com': [PUBLIC, '10.0.0.5'], 'local6.exemplo.com': ['::1'] })
    for (const url of ['http://localhost/', 'http://127.0.0.1/', 'http://0x7f.1/', 'http://2130706433/', 'http://[::1]/', 'http://[::ffff:7f00:1]/', 'http://169.254.169.254/latest/meta-data',
      'http://roteador/', 'http://localhost./', 'https://exemplo.com:8443/', 'http://u:s@exemplo.com/', 'ftp://exemplo.com/', 'file:///etc/passwd', 'http://interno.exemplo.com/', 'https://local6.exemplo.com/', 'nada']) {
      await expect(fetchLink(url, network), url).rejects.toMatchObject({ code: 'link_blocked' })
    }
    expect(dialed).toEqual([])
  })

  it('conecta no endereço conferido, com o nome no TLS', async () => {
    const { network, dialed } = await site(html)
    await fetchLink('https://exemplo.com/a', network)
    await fetchLink('http://exemplo.com/a', network)
    expect(dialed).toEqual([[PUBLIC, 443, 'exemplo.com'], [PUBLIC, 80, null]])
  })

  it('confere de novo a cada redirecionamento', async () => {
    let to = ''
    const { network, dialed } = await site((_, res) => res.writeHead(302, { location: to }).end(), { 'interno.exemplo.com': ['192.168.0.1'] })
    for (to of ['http://169.254.169.254/', 'http://interno.exemplo.com/', 'file:///etc/passwd', '//127.0.0.1/x']) {
      await expect(fetchLink('http://exemplo.com/', network), to).rejects.toMatchObject({ code: 'link_blocked' })
    }
    expect(dialed).toHaveLength(4)
    to = '/sempre'
    await expect(fetchLink('http://exemplo.com/', network)).rejects.toMatchObject({ code: 'link_unreachable' })
  })
})

describe('download', () => {
  it('segue redirecionamento relativo e manda o Host e o caminho certos', async () => {
    const seen: string[] = []
    const { network } = await site((req, res) => {
      seen.push(`${req.headers.host}${req.url}`)
      if (req.url === '/a?x=1') res.writeHead(301, { location: '../b' }).end()
      else html(req, res)
    })
    expect(pageText(await fetchLink('http://exemplo.com/a?x=1#parte', network))).toBe('<p>olá</p>')
    expect(seen).toEqual(['exemplo.com/a?x=1', 'exemplo.com/b'])
  })

  it('lê em partes, comprimido e em outra codificação', async () => {
    const { network } = await site((req, res) => {
      if (req.url === '/partes') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.write('um ')
        setTimeout(() => res.end('dois'), 20)
      } else if (req.url === '/gzip') res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }).end(gzipSync('comprimido'))
      else res.writeHead(200, { 'content-type': 'text/html' }).end(Buffer.from('<meta charset="iso-8859-1">ação', 'latin1'))
    })
    expect(pageText(await fetchLink('http://exemplo.com/partes', network))).toBe('um dois')
    expect(pageText(await fetchLink('http://exemplo.com/gzip', network))).toBe('comprimido')
    expect(pageText(await fetchLink('http://exemplo.com/latin', network))).toContain('ação')
  })

  it('limita o tamanho declarado, o real e o descomprimido', async () => {
    const big = Buffer.alloc(LINK_MAX_BYTES + 1, 'a')
    const { network } = await site((req, res) => {
      const type = { 'content-type': 'text/html' }
      if (req.url === '/declarado') res.writeHead(200, { ...type, 'content-length': big.length }).end(big)
      else if (req.url === '/partes') res.writeHead(200, { ...type, 'transfer-encoding': 'chunked' }).end(big)
      else res.writeHead(200, { ...type, 'content-encoding': 'gzip' }).end(gzipSync(big))
    })
    for (const path of ['declarado', 'partes', 'gzip']) {
      await expect(fetchLink(`http://exemplo.com/${path}`, network), path).rejects.toMatchObject({ code: 'too_large' })
    }
  })

  it('tamanho declarado inválido é recusado', async () => {
    const { network } = await site(html)
    for (const length of ['0.5', '1e1', '0x5', '-1', 'NaN', '', '5, 5', '+5']) {
      const reply = raw(network, `HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: ${length}\r\n\r\nolá, mundo`)
      await expect(fetchLink('http://exemplo.com/', reply), length).rejects.toMatchObject({ code: 'link_unreachable' })
    }
  })

  it('o prazo vale mesmo com dados chegando sem pausa', async () => {
    const { network } = await site(html)
    let reads = 0
    const endless = new TextEncoder().encode('HTTP/1.1 100 Continue\r\n\r\n')
    // Sempre há dado pronto, então o temporizador não tem vez: quem encerra é o relógio.
    const now = vi.spyOn(Date, 'now').mockImplementation(() => ++reads)
    const readable = new ReadableStream<Uint8Array>({ pull: (controller) => controller.enqueue(endless) })
    const result = fetchLink('http://exemplo.com/', { ...network, connect: async () => ({ readable, writable: new WritableStream(), close() {} }) }, 5000)
    await expect(result).rejects.toMatchObject({ code: 'link_timeout' })
    now.mockRestore()
    expect(reads).toBeGreaterThan(5000)
  })

  it('cabeçalho com acento não derruba a página, e o redirecionamento o entende', async () => {
    const { network } = await site(html)
    const page = await fetchLink('http://exemplo.com/', raw(network, 'HTTP/1.1 200 OK\r\nX-Autor: É assim\r\nContent-Type: text/html\r\nContent-Length: 2\r\n\r\noi'))
    expect(pageText(page)).toBe('oi')
    const paths: string[] = []
    const redirect: Network = {
      ...network,
      connect: async () => ({
        readable: new Response('HTTP/1.1 302 Found\r\nLocation: /p/ação\r\n\r\n').body!,
        writable: new WritableStream({ write: (chunk) => void paths.push(new TextDecoder().decode(chunk).split(' ')[1]!) }),
        close() {},
      }),
    }
    await fetchLink('http://exemplo.com/', redirect).catch(() => {})
    expect(paths[1]).toBe('/p/a%C3%A7%C3%A3o')
  })

  it('erro do site, tipo errado, queda no meio e demora', async () => {
    const { network } = await site((req, res) => {
      if (req.url === '/404') res.writeHead(404).end()
      else if (req.url === '/zip') res.writeHead(200, { 'content-type': 'application/zip' }).end('x')
      else if (req.url === '/queda') {
        res.writeHead(200, { 'content-type': 'text/html', 'content-length': 100 })
        res.write('metade')
        setTimeout(() => res.destroy(), 20)
      }
    })
    for (const [path, code] of [['404', 'link_status'], ['zip', 'link_type'], ['queda', 'link_unreachable'], ['lento', 'link_timeout']]) {
      await expect(fetchLink(`http://exemplo.com/${path}`, network, 300), path).rejects.toMatchObject({ code })
    }
    network.resolve = async () => []
    await expect(fetchLink('http://nao-existe.exemplo.com/', network)).rejects.toMatchObject({ code: 'link_unreachable' })
  })
})
