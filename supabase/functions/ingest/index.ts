import { createHandler } from './handler.ts'
import type { Network } from './link.ts'

/** Só o que é usado do runtime; os testes rodam no Node e não importam este arquivo. */
declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (req: Request) => Promise<Response>): void
  resolveDns(host: string, type: 'A' | 'AAAA'): Promise<string[]>
  connect(options: { hostname: string; port: number }): Promise<DenoConn>
  startTls(conn: DenoConn, options: { hostname: string }): Promise<DenoConn>
}
interface DenoConn {
  readable: ReadableStream<Uint8Array>
  writable: WritableStream<Uint8Array>
  close(): void
}
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void }

function closeQuietly(conn: DenoConn) {
  try {
    conn.close()
  } catch {
    // Já estava fechada.
  }
}

const network: Network = {
  async resolve(host) {
    // Quase todo site tem só um dos dois tipos; a falta do outro chega como erro.
    const found = await Promise.allSettled([Deno.resolveDns(host, 'A'), Deno.resolveDns(host, 'AAAA')])
    return found.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  },
  async connect(address, port, tlsHost) {
    const tcp = await Deno.connect({ hostname: address, port })
    const conn = tlsHost === null ? tcp : await Deno.startTls(tcp, { hostname: tlsHost })
    return { readable: conn.readable, writable: conn.writable, close: () => closeQuietly(conn) }
  },
}

/** Os dois nomes vêm prontos no ambiente do Supabase; o segundo é o das chaves antigas. */
function publishableKey(): string {
  const keys = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}') as Record<string, string>
  return keys['default'] ?? Deno.env.get('SUPABASE_ANON_KEY') ?? ''
}

Deno.serve(
  createHandler({
    supabaseUrl: Deno.env.get('SUPABASE_URL')!,
    publishableKey: publishableKey(),
    network,
    keepAlive: (work) => EdgeRuntime.waitUntil(work),
  }),
)
