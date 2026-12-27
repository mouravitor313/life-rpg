import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { corsHeaders } from '@supabase/supabase-js/cors'
import { readArticle, readPlainText } from './article.ts'
import { type ErrorCode, IngestError } from './errors.ts'
import { fetchLink, type Network, pageText } from './link.ts'
import { readPdf } from './pdf.ts'
import type { Chapter, Extracted } from './text.ts'

const TABLE = 'estudos_extractions'
const BUCKET = 'estudos'
/** Acima disso o PDF não é extraído; veja `downloadPdf`. */
export const PDF_MAX_BYTES = 40 * 1024 * 1024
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
    .select('id, kind, url, file_size, file_uploaded_at')
    .eq('id', itemId)
    .eq('owner_id', auth.user.id)
    .is('deleted_at', null)
    .maybeSingle<{ id: string; kind: string; url: string | null; file_size: number | null; file_uploaded_at: string | null }>()
  if (error) return reply(500, { error: 'internal' })
  if (!item) return reply(404, { error: 'item_not_found' })
  if (item.kind === 'video') return reply(422, { error: 'unsupported_kind' })
  if (item.kind === 'pdf' && !item.file_uploaded_at) return reply(409, { error: 'file_missing' })

  const work = extract(client, config.network, {
    itemId,
    attemptId,
    url: item.url,
    path: `${auth.user.id}/${itemId}.pdf`,
    size: item.file_size ?? 0,
    uploadedAt: item.file_uploaded_at,
  })
  config.keepAlive?.(work.catch(() => {}))
  return reply(200, await work)
}

interface Job {
  itemId: string
  attemptId: string
  url: string | null
  path: string
  size: number
  uploadedAt: string | null
}

/** O que já estava gravado e pode ser melhor do que a nova tentativa. */
interface Previous {
  source_uploaded_at: string | null
  chapters: Chapter[]
  page_count: number | null
  text_pages: number | null
}

const NO_TEXT = { text_pages: null, text_complete: false, text_stop: null, content: '' }
const located = (chapters: Chapter[]) => chapters.filter((c) => c.page !== null).length

/** Nunca escreve em `estudos_items` nem no arquivo: uma falha aqui não alcança o material. */
async function extract(client: SupabaseClient, network: Network, job: Job): Promise<{ status: 'ready' | 'error'; errorCode?: ErrorCode }> {
  const found = await client
    .from(TABLE)
    .select('source_uploaded_at, chapters, page_count, text_pages')
    .eq('id', job.itemId)
    .maybeSingle<Previous>()
  if (found.error) throw new Error('read')
  // Resultado de um arquivo que já foi substituído não serve mais.
  const previous = found.data && sameTime(found.data.source_uploaded_at, job.uploadedAt) ? found.data : null

  /*
   * PROBLEMA: a nova tentativa começava zerando a linha. Se falhasse ou fosse derrubada, capítulos e texto bons sumiam.
   * SOLUÇÃO: o começo e o erro mexem só no estado. O resultado anterior sai quando há outro igual ou melhor; no mesmo
   *   PDF, melhor é ter mais capítulos com página e mais páginas de texto. Só é zerado se o arquivo foi trocado.
   * PROVA: bloco "nova tentativa", em `supabase/tests/ingest.test.ts`.
   * FONTES: upsert do PostgREST só altera as colunas enviadas,
   *   https://docs.postgrest.org/en/stable/references/api/tables_views.html#upsert
   */
  // Uma tentativa nova assume o lugar da anterior, mesmo que ela ainda conste como em andamento.
  const { error } = await client.from(TABLE).upsert({
    id: job.itemId,
    attempt_id: job.attemptId,
    status: 'processing',
    started_at: new Date().toISOString(),
    error_code: null,
    source_uploaded_at: job.uploadedAt,
    ...(!previous && { title: null, chapters: [], page_count: null, ...NO_TEXT }),
  })
  if (error) throw new Error('save')

  // Só a tentativa atual grava: uma antiga que termine depois não muda nada.
  const save = async (values: object) => {
    const { error } = await client.from(TABLE).update(values).eq('id', job.itemId).eq('attempt_id', job.attemptId)
    if (error) throw new Error('save')
  }
  const samePdf = (e: Extracted) => (previous && e.pageCount !== null && previous.page_count === e.pageCount ? previous : null)
  const outlineOf = (e: Extracted) => ({
    status: 'ready',
    title: e.title,
    ...(located(e.chapters) >= located(samePdf(e)?.chapters ?? []) && { chapters: e.chapters }),
    page_count: e.pageCount,
  })
  const saveReady = (e: Extracted) =>
    save({
      ...outlineOf(e),
      ...((e.textPages ?? 0) >= (samePdf(e)?.text_pages ?? 0) && {
        text_pages: e.textPages,
        text_complete: e.textComplete,
        text_stop: e.textStop,
        content: e.content,
      }),
    })

  let outlineSaved = false
  const saveOutline = async (partial: Extracted) => {
    // Ainda não há texto novo: o anterior continua no lugar, se for deste mesmo PDF.
    await save({ ...outlineOf(partial), ...(!samePdf(partial) && NO_TEXT) })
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
    return readPdf(await downloadPdf(client, job), onOutline)
  }
  const page = await fetchLink(job.url, network)
  if (page.type === 'application/pdf') return readPdf(page.body, onOutline)
  return page.type === 'text/plain' ? readPlainText(pageText(page)) : readArticle(pageText(page))
}

/** Compara instantes, porque o banco e o app escrevem a data de formas diferentes. */
const sameTime = (a: string | null, b: string | null) => (a && b ? Date.parse(a) === Date.parse(b) : a === b)

/**
 * PROBLEMA: `download()` guardava o PDF num `Blob`, e `arrayBuffer()` fazia outra cópia. Perto de 50 MB isso passava
 *   dos 256 MB do plano, e o worker caía.
 * SOLUÇÃO: ler em partes para um único buffer do tamanho cadastrado, e recusar acima de 40 MB, com folga para PDFs
 *   mais complexos que o do teste.
 * PROVA: no `edge-runtime` v1.84.1 local (256 MB), um PDF fictício de 49 MB caiu em 5 de 6 tentativas do jeito antigo
 *   e em nenhuma de 12 por memória do novo; com 40 MB, 10 de 10 completas. Teste "PDF acima do limite".
 * FONTES: https://supabase.com/docs/guides/functions/limits
 */
async function downloadPdf(client: SupabaseClient, { path, size }: Job): Promise<Uint8Array> {
  if (size > PDF_MAX_BYTES) throw new IngestError('pdf_too_large')
  const { data, error } = await client.storage.from(BUCKET).download(path).asStream()
  if (error) throw new IngestError(isNotFound(error) ? 'file_missing' : 'internal')
  const bytes = new Uint8Array(size)
  let offset = 0
  const reader = data.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    // O arquivo não é o que o cadastro descreve.
    if (offset + value.length > size) {
      await reader.cancel()
      throw new IngestError('pdf_invalid')
    }
    bytes.set(value, offset)
    offset += value.length
  }
  return bytes.subarray(0, offset)
}

/** Mesma regra do módulo: bucket ausente também é 404, mas não é arquivo sumido. */
function isNotFound(error: { message: string }): boolean {
  return /object not found/i.test(error.message)
}
