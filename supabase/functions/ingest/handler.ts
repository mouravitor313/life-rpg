import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { corsHeaders } from '@supabase/supabase-js/cors'
import { readArticle, readPlainText } from './article.ts'
import { type ErrorCode, IngestError } from './errors.ts'
import { fetchLink, type Network, pageText } from './link.ts'
import { readPdf } from './pdf.ts'
import type { Extracted } from './text.ts'

const TABLE = 'estudos_extractions'
const BUCKET = 'estudos'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export interface Config {
  supabaseUrl: string
  /** Chave publicável. Quem dá acesso é o token do usuário, e o RLS continua valendo. */
  publishableKey: string
  network: Network
  /** Mantém a função viva se o app fechar no meio. */
  keepAlive?(work: Promise<unknown>): void
  fetch?: typeof fetch
}

const reply = (status: number, body: object) => Response.json(body, { status, headers: corsHeaders })

/** `POST { itemId, attemptId }`, com o token do usuário. Responde quando a extração termina. */
export function createHandler(config: Config): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
    if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
    try {
      return await handle(req, config)
    } catch {
      // Sem detalhe: a mensagem poderia trazer trecho do material.
      console.error('ingest: internal')
      return reply(500, { error: 'internal' })
    }
  }
}

async function handle(req: Request, config: Config): Promise<Response> {
  const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token) return reply(401, { error: 'unauthorized' })
  const client = createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` }, ...(config.fetch && { fetch: config.fetch }) },
  })
  const { data: auth, error: authError } = await client.auth.getUser(token)
  if (authError || !auth.user) return reply(401, { error: 'unauthorized' })

  const body = (await req.json().catch(() => null)) as { itemId?: unknown; attemptId?: unknown } | null
  const { itemId, attemptId } = body ?? {}
  if (typeof itemId !== 'string' || typeof attemptId !== 'string' || !UUID.test(itemId) || !UUID.test(attemptId)) {
    return reply(400, { error: 'invalid_request' })
  }

  // O RLS só mostra materiais do dono: o de outra pessoa é "não encontrado".
  const { data: item, error } = await client
    .from('estudos_items')
    .select('id, kind, url, file_uploaded_at')
    .eq('id', itemId)
    .eq('owner_id', auth.user.id)
    .is('deleted_at', null)
    .maybeSingle<{ id: string; kind: string; url: string | null; file_uploaded_at: string | null }>()
  if (error) return reply(500, { error: 'internal' })
  if (!item) return reply(404, { error: 'item_not_found' })
  if (item.kind === 'video') return reply(422, { error: 'unsupported_kind' })
  if (item.kind === 'pdf' && !item.file_uploaded_at) return reply(409, { error: 'file_missing' })

  const work = extract(client, config.network, { itemId, attemptId, url: item.url, path: `${auth.user.id}/${itemId}.pdf` })
  config.keepAlive?.(work.catch(() => {}))
  return reply(200, await work)
}

interface Job {
  itemId: string
  attemptId: string
  url: string | null
  path: string
}

/** Nunca escreve em `estudos_items` nem no arquivo: uma falha aqui não alcança o material. */
async function extract(client: SupabaseClient, network: Network, job: Job): Promise<{ status: 'ready' | 'error'; errorCode?: ErrorCode }> {
  // Uma tentativa nova assume o lugar da anterior, mesmo que ela ainda conste como em andamento.
  const { error } = await client.from(TABLE).upsert({
    id: job.itemId,
    attempt_id: job.attemptId,
    status: 'processing',
    started_at: new Date().toISOString(),
    error_code: null,
    title: null,
    chapters: [],
    page_count: null,
    text_pages: null,
    text_complete: false,
    content: '',
  })
  if (error) throw new Error('save')

  // Só a tentativa atual grava: uma antiga que termine depois não muda nada.
  const save = async (values: object) => {
    const { error } = await client.from(TABLE).update(values).eq('id', job.itemId).eq('attempt_id', job.attemptId)
    if (error) throw new Error('save')
  }
  const saveReady = (e: Extracted) =>
    save({
      status: 'ready',
      title: e.title,
      chapters: e.chapters,
      page_count: e.pageCount,
      text_pages: e.textPages,
      text_complete: e.textComplete,
      content: e.content,
    })

  let outlineSaved = false
  const saveOutline = async (partial: Extracted) => {
    await saveReady(partial)
    outlineSaved = true
  }
  try {
    await saveReady(await read(client, network, job, saveOutline))
    return { status: 'ready' }
  } catch (e) {
    // Os capítulos já estão gravados, com o texto marcado como incompleto: não vira erro.
    if (outlineSaved) return { status: 'ready' }
    const errorCode = e instanceof IngestError ? e.code : 'internal'
    console.error(`ingest: ${errorCode}`)
    await save({ status: 'error', error_code: errorCode })
    return { status: 'error', errorCode }
  }
}

async function read(client: SupabaseClient, network: Network, job: Job, onOutline: (partial: Extracted) => Promise<void>): Promise<Extracted> {
  if (job.url === null) {
    const { data, error } = await client.storage.from(BUCKET).download(job.path)
    if (error) throw new IngestError(isNotFound(error) ? 'file_missing' : 'internal')
    return readPdf(new Uint8Array(await data.arrayBuffer()), onOutline)
  }
  const page = await fetchLink(job.url, network)
  if (page.type === 'application/pdf') return readPdf(page.body, onOutline)
  return page.type === 'text/plain' ? readPlainText(pageText(page)) : readArticle(pageText(page))
}

/** Mesma regra do módulo: bucket ausente também é 404, mas não é arquivo sumido. */
function isNotFound(error: { message: string }): boolean {
  return /object not found/i.test(error.message)
}
