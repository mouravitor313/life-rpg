import { extractionState, extractionsTable, filePath, libraryTable, type LibraryItem } from '@life-rpg/module-estudos'
import { readFileSync } from 'node:fs'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHandler, PDF_MAX_BYTES } from '../functions/ingest/handler.ts'
import type { Network } from '../functions/ingest/link.ts'
import { createDatabase, OWNER, STRANGER } from './database.ts'
import { fakePdf } from './pdf.ts'

const PDF_ID = '3f2b8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b'
const LINK_ID = '4a3b8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b'
const VIDEO_ID = '5b4c8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b'
const attempt = (n: number) => `9b8a7c6d-5e4f-4a3b-9c2d-${String(n).padStart(12, '0')}`
const TOKENS: Record<string, string> = { 'token-dono': OWNER, 'token-outro': STRANGER }

let database: Awaited<ReturnType<typeof createDatabase>>
beforeAll(async () => {
  database = await createDatabase()
}, 30_000)

const files = new Map<string, Uint8Array<ArrayBuffer>>()
/** Interfere numa chamada ao Supabase falso: devolve uma resposta ou lança erro. */
let intercept: (method: string, path: string, body: string) => Response | undefined
let logs: string[]

beforeEach(async () => {
  files.clear()
  intercept = () => undefined
  logs = []
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...args) => void logs.push(args.join(' ')))
  await database.db.exec('delete from public.estudos_items')
  await database.as(OWNER, `insert into public.estudos_items (id, kind, title, url, file_size, file_uploaded_at) values
    ('${PDF_ID}', 'pdf', 'Meu livro', null, 2048, now()),
    ('${LINK_ID}', 'artigo', 'Meu artigo', 'https://exemplo.com/segredo', null, null),
    ('${VIDEO_ID}', 'video', 'Minha aula', 'https://exemplo.com/v', null, null)`)
})
afterEach(() => vi.restoreAllMocks())

const quote = (name: string) => `"${name.replace(/"/g, '')}"`

/** Auth, PostgREST e Storage falsos, sobre um Postgres de verdade com o RLS da migration. */
const fakeSupabase: typeof fetch = async (input, init) => {
  const url = new URL(String(input))
  const headers = new Headers(init?.headers)
  const method = init?.method ?? 'GET'
  const body = typeof init?.body === 'string' ? init.body : ''
  const user = TOKENS[(headers.get('authorization') ?? '').replace('Bearer ', '')] ?? null
  const forced = intercept(method, url.pathname, body)
  if (forced) return forced
  if (url.pathname === '/auth/v1/user') return user ? Response.json({ id: user }) : Response.json({ message: 'invalid JWT' }, { status: 401 })
  if (url.pathname.startsWith('/storage/v1/object/')) {
    const file = files.get(url.pathname.split('/estudos/')[1] ?? '')
    return file ? new Response(file) : Response.json({ statusCode: '404', error: 'not_found', message: 'Object not found' }, { status: 400 })
  }
  const table = url.pathname.replace('/rest/v1/', '')
  const filters = [...url.searchParams].filter(([key]) => !['select', 'on_conflict', 'columns', 'limit'].includes(key))
  const where = filters.map(([key, value]) => `${quote(key)} ${value === 'is.null' ? 'is null' : `= '${value.replace('eq.', '')}'`}`).join(' and ')
  try {
    if (method === 'GET') return Response.json(await database.as(user, `select ${url.searchParams.get('select')} from public.${quote(table)} where ${where}`))
    const values = JSON.parse(body) as Record<string, unknown>
    const names = Object.keys(values).map(quote)
    const source = `select ${names} from json_populate_record(null::public.${quote(table)}, $1)`
    await database.as(
      user,
      method === 'POST'
        ? `insert into public.${quote(table)} (${names}) ${source} on conflict (id) do update set ${names.map((n) => `${n} = excluded.${n}`)}`
        : `update public.${quote(table)} set (${names}) = (${source}) where ${where}`,
      [body],
    )
    return new Response(null, { status: 204 })
  } catch (e) {
    return Response.json({ message: String(e) }, { status: 400 })
  }
}

/** Site falso: uma resposta HTTP pronta, para qualquer endereço. */
const network = (type = 'text/html', body: string | Uint8Array = '<title>Título da página</title><h2>Parte</h2><p>conteúdo secreto</p>', address = '93.184.215.14'): Network => ({
  resolve: async () => [address],
  connect: async () => ({
    readable: new Response(new Uint8Array(Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\nContent-Type: ${type}\r\n\r\n`), Buffer.from(body)]))).body!,
    writable: new WritableStream(),
    close() {},
  }),
})

async function ingest(itemId: string, { token = 'token-dono', attemptId = attempt(1), site = network() } = {}) {
  const handler = createHandler({ supabaseUrl: 'http://supabase.test', publishableKey: 'publicavel', network: site, fetch: fakeSupabase })
  const response = await handler(
    new Request('http://funcao.test/ingest', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ itemId, attemptId }) }),
  )
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

const one = async (sql: string) => (await database.as(OWNER, sql))[0]
const item = async (id: string): Promise<LibraryItem> => {
  const row = await one(`select to_json(i) as row from (select ${libraryTable.columns} from public.estudos_items where id = '${id}') i`)
  return libraryTable.fromRow(row!['row'] as Parameters<typeof libraryTable.fromRow>[0])
}
/** O que o app recebe na sincronização. */
const extraction = async (id: string) => {
  const row = await one(`select to_json(e) as row from (select ${extractionsTable.columns} from public.estudos_extractions where id = '${id}') e`)
  return row && extractionsTable.fromRow(row['row'] as Parameters<typeof extractionsTable.fromRow>[0])
}
const storePdf = async (bytes: Uint8Array<ArrayBuffer>) => {
  files.set(filePath(OWNER, PDF_ID), bytes)
  await database.as(OWNER, `update public.estudos_items set file_size = ${bytes.length} where id = '${PDF_ID}'`)
}
const book = () => fakePdf({ title: 'Livro', pages: [['texto secreto'], ['fim']], outline: [{ title: 'Capítulo secreto', page: 1, children: [{ title: 'Seção', page: 2 }] }] })

describe('extração', () => {
  it('PDF com sumário vira lista de capítulos que o app lê', async () => {
    await storePdf(book())
    expect(await ingest(PDF_ID)).toEqual({ status: 200, body: { status: 'ready' } })
    const result = await extraction(PDF_ID)
    expect(result).toMatchObject({ status: 'ready', title: 'Livro', pageCount: 2, textPages: 2, textComplete: true, attemptId: attempt(1) })
    expect(extractionState(await item(PDF_ID), result, new Date())).toEqual({
      kind: 'ready',
      message: '2 capítulos e seções encontrados. Texto extraído.',
      chapters: [{ title: 'Capítulo secreto', level: 1, page: 1 }, { title: 'Seção', level: 2, page: 2 }],
      action: null,
    })
    expect(await one('select content from public.estudos_extractions')).toEqual({ content: 'texto secreto\n\nfim' })
    expect(logs).toEqual([])
  })

  it('artigo, PDF por link e link recusado', async () => {
    await ingest(LINK_ID)
    expect(await extraction(LINK_ID)).toMatchObject({ status: 'ready', title: 'Título da página', chapters: [{ title: 'Parte', level: 1, page: null }], textPages: null })
    await ingest(LINK_ID, { site: network('application/pdf', book()) })
    expect(await extraction(LINK_ID)).toMatchObject({ status: 'ready', title: 'Livro', pageCount: 2 })
    expect((await ingest(LINK_ID, { site: network('text/html', 'x', '169.254.169.254') })).body).toEqual({ status: 'error', errorCode: 'link_blocked' })
    // O erro novo não apaga o que já havia.
    expect(await extraction(LINK_ID)).toMatchObject({ status: 'error', errorCode: 'link_blocked', title: 'Livro', pageCount: 2, textPages: 2 })
  })

  it('PDF corrompido ou sumido vira erro, o material não muda e tentar de novo resolve', async () => {
    await ingest(PDF_ID)
    expect(await extraction(PDF_ID)).toMatchObject({ status: 'error', errorCode: 'file_missing' })
    await storePdf(new TextEncoder().encode('%PDF-1.7 lixo'))
    const before = await item(PDF_ID)
    await ingest(PDF_ID, { attemptId: attempt(2) })
    expect(await extraction(PDF_ID)).toMatchObject({ status: 'error', errorCode: 'pdf_invalid' })
    expect(await item(PDF_ID)).toEqual(before)
    expect(files.size).toBe(1)
    await storePdf(book())
    await ingest(PDF_ID, { attemptId: attempt(3) })
    expect(await extraction(PDF_ID)).toMatchObject({ status: 'ready', errorCode: null })
  })

  it('nada do material vai para o log', async () => {
    await storePdf(new TextEncoder().encode('%PDF-1.7 texto secreto'))
    await ingest(PDF_ID)
    await ingest(LINK_ID, { site: network('application/zip', 'secreto') })
    intercept = (method) => (method === 'POST' ? Response.json({ message: 'segredo' }, { status: 500 }) : undefined)
    expect((await ingest(LINK_ID)).status).toBe(500)
    expect(logs).toEqual(['ingest: pdf_invalid', 'ingest: link_type', 'ingest: internal'])
  })
})

describe('falha no meio', () => {
  it('derrubada antes de terminar: fica "processando", vence e dá para tentar de novo', async () => {
    await storePdf(book())
    intercept = (method) => {
      if (method === 'PATCH') throw new TypeError('derrubada')
      return undefined
    }
    expect((await ingest(PDF_ID)).status).toBe(500)
    const stuck = await extraction(PDF_ID)
    expect(stuck?.status).toBe('processing')
    expect(extractionState(await item(PDF_ID), stuck, new Date(Date.now() + 4 * 60_000)).kind).toBe('failed')
    intercept = () => undefined
    await ingest(PDF_ID, { attemptId: attempt(2) })
    expect((await extraction(PDF_ID))?.status).toBe('ready')
  })

  it('derrubada durante o texto: os capítulos já estão gravados', async () => {
    await storePdf(book())
    let updates = 0
    intercept = (method) => (method === 'PATCH' && ++updates > 1 ? Response.json({ message: 'caiu' }, { status: 500 }) : undefined)
    expect((await ingest(PDF_ID)).body).toEqual({ status: 'ready' })
    const result = await extraction(PDF_ID)
    expect(result).toMatchObject({ status: 'ready', textPages: null, textComplete: false })
    expect(result?.chapters).toHaveLength(2)
  })

  it('tentativa antiga que termina depois não sobrescreve a nova', async () => {
    await storePdf(book())
    let release = () => {}
    const held = new Promise<void>((done) => (release = done))
    const slow = network()
    const old = ingest(LINK_ID, { attemptId: attempt(1), site: { ...slow, resolve: async () => { await held; return ['10.0.0.1'] } } })
    await vi.waitFor(async () => expect((await extraction(LINK_ID))?.status).toBe('processing'))
    await ingest(LINK_ID, { attemptId: attempt(2) })
    release()
    expect((await old).body).toMatchObject({ status: 'error' })
    expect(await extraction(LINK_ID)).toMatchObject({ status: 'ready', attemptId: attempt(2) })
  })

  it('material excluído durante a extração: nada volta a ser gravado', async () => {
    const site = network()
    await ingest(LINK_ID, {
      site: { ...site, resolve: async () => { await database.as(OWNER, `update public.estudos_items set deleted_at = now() where id = '${LINK_ID}'`); return ['93.184.215.14'] } },
    })
    expect(await extraction(LINK_ID)).toBeUndefined()
  })
})

describe('nova tentativa', () => {
  const content = async () => (await one('select content from public.estudos_extractions'))?.['content']

  it('que falha, no começo ou no meio, não apaga capítulos nem texto', async () => {
    await storePdf(book())
    await ingest(PDF_ID)
    const good = await extraction(PDF_ID)
    const kept = { title: good!.title, chapters: good!.chapters, pageCount: 2, textPages: 2, textComplete: true, textLength: good!.textLength }

    files.clear()
    await ingest(PDF_ID, { attemptId: attempt(2) })
    expect(await extraction(PDF_ID)).toMatchObject({ ...kept, status: 'error', errorCode: 'file_missing' })

    files.set(filePath(OWNER, PDF_ID), book())
    let updates = 0
    const failFrom = (n: number) => { updates = 0; intercept = (method) => (method === 'PATCH' && ++updates >= n ? Response.json({ message: 'caiu' }, { status: 500 }) : undefined) }
    failFrom(1)
    await ingest(PDF_ID, { attemptId: attempt(3) })
    expect(await extraction(PDF_ID)).toMatchObject({ ...kept, status: 'processing' })
    failFrom(2)
    await ingest(PDF_ID, { attemptId: attempt(4) })
    expect(await extraction(PDF_ID)).toMatchObject({ ...kept, status: 'ready' })
    expect(await content()).toBe('texto secreto\n\nfim')
  })

  it('completa o texto que faltou, e um resultado pior não substitui o melhor', async () => {
    await storePdf(book())
    let updates = 0
    intercept = (method) => (method === 'PATCH' && ++updates > 1 ? Response.json({ message: 'caiu' }, { status: 500 }) : undefined)
    await ingest(PDF_ID)
    expect(await extraction(PDF_ID)).toMatchObject({ status: 'ready', textLength: 0, textComplete: false })
    intercept = () => undefined
    await ingest(PDF_ID, { attemptId: attempt(2) })
    expect(await extraction(PDF_ID)).toMatchObject({ textPages: 2, textComplete: true })

    // Servidor lento: cada consulta ao relógio passa do prazo.
    const best = await extraction(PDF_ID)
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 5000))
    await ingest(PDF_ID, { attemptId: attempt(3) })
    vi.mocked(performance.now).mockRestore()
    expect(await extraction(PDF_ID)).toEqual({ ...best, attemptId: attempt(3), startedAt: expect.any(String) })
  })

  it('de um arquivo trocado começa do zero', async () => {
    await storePdf(book())
    await ingest(PDF_ID)
    await storePdf(new TextEncoder().encode('%PDF-1.7 lixo'))
    await database.as(OWNER, `update public.estudos_items set file_uploaded_at = now() + interval '1 minute' where id = '${PDF_ID}'`)
    await ingest(PDF_ID, { attemptId: attempt(2) })
    expect(await extraction(PDF_ID)).toMatchObject({ status: 'error', errorCode: 'pdf_invalid', title: null, chapters: [], textLength: 0 })
  })

  it('PDF acima do limite é recusado antes do download, e o que cresceu também', async () => {
    await storePdf(book())
    await database.as(OWNER, `update public.estudos_items set file_size = ${PDF_MAX_BYTES + 1} where id = '${PDF_ID}'`)
    const paths: string[] = []
    intercept = (_, path) => void paths.push(path) as undefined
    expect((await ingest(PDF_ID)).body).toEqual({ status: 'error', errorCode: 'pdf_too_large' })
    expect(paths.some((p) => p.startsWith('/storage'))).toBe(false)
    await database.as(OWNER, `update public.estudos_items set file_size = 10 where id = '${PDF_ID}'`)
    expect((await ingest(PDF_ID)).body).toEqual({ status: 'error', errorCode: 'pdf_invalid' })
  })
})

describe('acesso', () => {
  it('exige usuário, material do dono, arquivo enviado e tipo aceito', async () => {
    for (const token of ['', 'token-falso']) expect((await ingest(PDF_ID, { token })).status).toBe(401)
    expect(await ingest(PDF_ID, { token: 'token-outro' })).toEqual({ status: 404, body: { error: 'item_not_found' } })
    expect((await ingest('../outro')).status).toBe(400)
    expect(await ingest(VIDEO_ID)).toEqual({ status: 422, body: { error: 'unsupported_kind' } })
    await database.as(OWNER, `update public.estudos_items set file_uploaded_at = null where id = '${PDF_ID}'`)
    expect(await ingest(PDF_ID)).toEqual({ status: 409, body: { error: 'file_missing' } })
    await database.as(OWNER, `update public.estudos_items set deleted_at = now() where id = '${LINK_ID}'`)
    expect((await ingest(LINK_ID)).status).toBe(404)
    expect(await database.as(OWNER, 'select id from public.estudos_extractions')).toEqual([])
  })

  it('RLS: só o dono vê e grava, e só para material dele', async () => {
    await ingest(LINK_ID)
    expect(await database.as(STRANGER, 'select id from public.estudos_extractions')).toEqual([])
    await expect(database.as(null, 'select id from public.estudos_extractions')).rejects.toThrow('permission denied')
    const insert = `insert into public.estudos_extractions (id, attempt_id, status, started_at) values ('${PDF_ID}', '${attempt(1)}', 'processing', now())`
    await expect(database.as(STRANGER, insert)).rejects.toThrow('row-level security')
    await database.as(OWNER, insert)
  })

  it('responde ao preflight do navegador', async () => {
    const response = await createHandler({ supabaseUrl: 'http://supabase.test', publishableKey: 'p', network: network() })(new Request('http://funcao.test/ingest', { method: 'OPTIONS' }))
    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-headers')).toContain('authorization')
  })

  it('a função publicada usa as mesmas versões testadas aqui', () => {
    const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
    const { imports } = read('../functions/ingest/deno.json') as { imports: Record<string, string> }
    for (const name of ['@supabase/supabase-js', 'htmlparser2', 'unpdf']) {
      expect(imports[name]).toBe(`npm:${name}@${read(`../../node_modules/${name}/package.json`).version}`)
    }
  })
})
