import { z } from 'zod'
import { titleFromUrl } from './actions.ts'
import type { LibraryItem } from './item.ts'

/**
 * Capítulo encontrado pela `ingest`, em ordem de leitura. `level` 1 é capítulo, 2 é seção dentro dele,
 * até 6. `page` começa em 1 e é nula em artigo ou quando o PDF não informa.
 */
const ChapterSchema = z.object({
  title: z.string(),
  level: z.number().int().min(1),
  page: z.number().int().min(1).nullable(),
})
export type Chapter = z.infer<typeof ChapterSchema>

const timestamp = z.iso.datetime({ offset: true })

/** Resultado da extração de um material. Quem grava é a `ingest`; o app só lê. */
export const ExtractionSchema = z.object({
  /** O id do material. */
  id: z.uuid(),
  attemptId: z.uuid(),
  status: z.enum(['processing', 'ready', 'error']),
  errorCode: z.string().nullable(),
  startedAt: timestamp,
  title: z.string().nullable(),
  chapters: z.array(ChapterSchema),
  pageCount: z.number().int().nullable(),
  /** Páginas cujo texto já foi lido; nulo em artigo. */
  textPages: z.number().int().nullable(),
  textComplete: z.boolean(),
  /** `size`: chegou ao tamanho máximo. `time`: acabou o tempo do servidor. */
  textStop: z.enum(['size', 'time']).nullable(),
  textLength: z.number().int(),
})
export type Extraction = z.infer<typeof ExtractionSchema>

interface ExtractionRow {
  id: string
  attempt_id: string
  status: Extraction['status']
  error_code: string | null
  started_at: string
  title: string | null
  chapters: Chapter[]
  page_count: number | null
  text_pages: number | null
  text_complete: boolean
  text_stop: Extraction['textStop']
  text_length: number
}

/** Sem a coluna `content`: o texto de um livro não cabe no cache do aparelho. */
export const extractionsTable = {
  table: 'estudos_extractions',
  columns: 'id, attempt_id, status, error_code, started_at, title, chapters, page_count, text_pages, text_complete, text_stop, text_length',
  toRow: (_: Extraction): ExtractionRow => {
    throw new Error('A extração é gravada só pela função `ingest`.')
  },
  fromRow: (r: ExtractionRow): Extraction =>
    ExtractionSchema.parse({
      id: r.id,
      attemptId: r.attempt_id,
      status: r.status,
      errorCode: r.error_code,
      startedAt: r.started_at,
      title: r.title,
      chapters: r.chapters,
      pageCount: r.page_count,
      textPages: r.text_pages,
      textComplete: r.text_complete,
      textStop: r.text_stop,
      textLength: r.text_length,
    }),
}

const KEPT = 'O material continua guardado.'
const INTERRUPTED = `A extração foi interrompida: o servidor parou no meio ou o arquivo é pesado demais para ele. ${KEPT}`
const UNKNOWN = `Não foi possível extrair. ${KEPT}`

const ERROR_MESSAGES: Record<string, string> = {
  file_missing: 'O arquivo não está no servidor. Toque em "Abrir" para conferir e envie o PDF de novo.',
  too_large: `O link leva a um arquivo grande demais para extrair (o limite é 10 MB). ${KEPT}`,
  pdf_too_large: `Este PDF passa do limite de 40 MB da extração, e tentar de novo não muda isso. ${KEPT}`,
  pdf_invalid: `Não deu para ler este PDF: o arquivo está corrompido ou incompleto. ${KEPT}`,
  pdf_password: `Este PDF tem senha, e por isso não dá para extrair. ${KEPT}`,
  link_blocked: `Este endereço não pode ser lido: só valem sites públicos, em HTTP ou HTTPS. ${KEPT}`,
  link_unreachable: `O site não respondeu como esperado. ${KEPT}`,
  link_timeout: `O site demorou demais para responder. ${KEPT}`,
  link_status: `O site recusou o acesso ou a página não existe mais. ${KEPT}`,
  link_type: `O link não leva a uma página de texto nem a um PDF. ${KEPT}`,
}

/** O servidor encerra a função em até 150 s. Depois disso, "processando" quer dizer que ela parou. */
export const PROCESSING_LIMIT_MS = 3 * 60 * 1000

/** Falha que só este aparelho viu, como falta de internet ou função derrubada. */
export interface LocalFailure {
  attemptId: string
  message: string
}

export interface ExtractionState {
  kind: 'unsupported' | 'none' | 'processing' | 'failed' | 'ready'
  message: string
  /** O que há para mostrar, inclusive de uma tentativa anterior quando a última falhou. */
  chapters: Chapter[]
  /** O botão que faz sentido oferecer. Nulo quando repetir não muda nada. */
  action: 'extract' | 'retry' | null
}

export function extractionState(
  item: LibraryItem,
  extraction: Extraction | undefined,
  now: Date,
  failure?: LocalFailure,
): ExtractionState {
  const chapters = extraction?.chapters ?? []
  if (item.kind === 'video') {
    return { kind: 'unsupported', message: 'Vídeo guarda só o link: capítulos e texto não são extraídos.', chapters: [], action: null }
  }
  const failed = (message: string, action: ExtractionState['action'] = 'retry'): ExtractionState => {
    const kept = extraction && (chapters.length > 0 || extraction.textLength > 0)
    return { kind: 'failed', message: kept ? `${message} Vale o resultado anterior: ${summary(item, extraction)}` : message, chapters, action }
  }
  // O que o servidor gravou sobre a mesma tentativa vale mais que a falha vista daqui.
  const settled = extraction !== undefined && extraction.status !== 'processing' && extraction.attemptId === failure?.attemptId
  if (failure && !settled) return failed(failure.message)
  if (!extraction) return { kind: 'none', message: 'Capítulos e texto ainda não extraídos.', chapters, action: 'extract' }
  if (extraction.status === 'error') {
    return failed(ERROR_MESSAGES[extraction.errorCode ?? ''] ?? UNKNOWN, extraction.errorCode === 'pdf_too_large' ? null : 'retry')
  }
  if (extraction.status === 'processing') {
    // Nos dois sentidos: relógio errado no aparelho não pode prender o material em "processando".
    const stuck = Math.abs(now.getTime() - Date.parse(extraction.startedAt)) > PROCESSING_LIMIT_MS
    return stuck ? failed(INTERRUPTED) : { kind: 'processing', message: 'Extraindo título, capítulos e texto…', chapters, action: null }
  }
  // PROBLEMA: função derrubada depois dos capítulos deixava "pronto" sem texto, e a tela não oferecia saída.
  // SOLUÇÃO: texto incompleto oferece nova tentativa, menos quando parou no limite de tamanho, que se repete igual.
  // PROVA: teste "texto incompleto oferece nova tentativa", em `extraction.test.ts`.
  // FONTES: 2 s de CPU por worker, https://supabase.com/docs/guides/functions/limits
  const action = extraction.textComplete || extraction.textStop === 'size' ? null : 'retry'
  return { kind: 'ready', message: summary(item, extraction), chapters, action }
}

const summary = (item: LibraryItem, extraction: Extraction) => `${chaptersMessage(item, extraction)} ${textMessage(extraction)}`

function chaptersMessage({ kind }: LibraryItem, { chapters }: Extraction): string {
  if (chapters.length > 0) return chapters.length === 1 ? '1 capítulo encontrado.' : `${chapters.length} capítulos e seções encontrados.`
  return kind === 'pdf' ? 'Este PDF não tem sumário.' : 'Nenhum subtítulo encontrado na página.'
}

function textMessage({ textLength, textComplete, textStop, textPages, pageCount }: Extraction): string {
  if (textComplete) {
    return textLength > 0 ? 'Texto extraído.' : 'Sem texto para extrair; se for um PDF digitalizado, as páginas são imagens.'
  }
  const reached = textPages === null ? 'Texto extraído só em parte' : `Texto extraído até a página ${textPages} de ${pageCount}`
  if (textStop === 'size') return `${reached}: é o tamanho máximo guardado, e tentar de novo não muda isso.`
  if (textStop === 'time') {
    return `${reached}: acabou o tempo do servidor. Tentar de novo só ajuda se ele estava ocupado; livro longo para sempre perto do mesmo ponto.`
  }
  return 'O texto não foi extraído: o servidor parou no meio.'
}

/**
 * PROBLEMA: extrações simultâneas dividem os 2 s de CPU de um worker. Com quatro juntas ele caía, e os livros
 *   ficavam sem texto.
 * SOLUÇÃO: uma por vez em cada app, na ordem do pedido. Uma falha não para a fila.
 * PROVA: teste "uma por vez, na ordem", em `extraction.test.ts`; no `edge-runtime` local, 8 seguidas completas.
 * FONTES: https://supabase.com/docs/guides/functions/limits
 */
export function createSerialQueue(): <T>(run: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve()
  return (run) => {
    const result = last.then(run)
    last = result.catch(() => {})
    return result
  }
}

/** Título na lista. Link guardado sem título mostra o da página, sem alterar o cadastro. */
export const displayTitle = (item: LibraryItem, extraction: Extraction | undefined): string =>
  item.url !== null && bare(item.title) === bare(titleFromUrl(item.url)) ? (extraction?.title ?? item.title) : item.title
const bare = (title: string) => title.toLowerCase().replace(/\/$/, '')

/** A parte do cliente do Supabase usada aqui. */
export interface FunctionClient {
  functions: { invoke(name: string, options: { body: object; timeout: number }): Promise<{ error: unknown }> }
}

/** Acima dos 150 s do servidor: um pedido sem resposta não pode prender a fila. */
const REQUEST_TIMEOUT_MS = 160_000

/** Pede a extração e espera terminar. O resultado, inclusive o erro de leitura, vem na próxima sincronização. */
export async function requestExtraction(client: FunctionClient, itemId: string, attemptId: string): Promise<void> {
  const { error } = await client.functions.invoke('ingest', { body: { itemId, attemptId }, timeout: REQUEST_TIMEOUT_MS })
  if (!error) return
  const response = (error as { context?: unknown }).context as { status?: number; json?(): Promise<unknown> } | undefined
  if (typeof response?.status !== 'number') throw new Error('Sem conexão com o servidor. Tente de novo quando houver internet.')
  const body = (await response.json?.().catch(() => null)) as { error?: unknown } | null
  if (response.status === 401) throw new Error('Entre de novo na conta para extrair.')
  if (body?.error === 'item_not_found') throw new Error('O material ainda não chegou ao servidor. Espere a sincronização e tente de novo.')
  if (body?.error === 'file_missing') throw new Error(ERROR_MESSAGES['file_missing'])
  if (response.status === 404) throw new Error('A extração ainda não está disponível no servidor.')
  // 546: passou da CPU ou da memória do plano. 502 a 504: a função caiu ou não respondeu a tempo.
  if ([502, 503, 504, 546].includes(response.status)) throw new Error(INTERRUPTED)
  throw new Error(UNKNOWN)
}
