import { describe, expect, it } from 'vitest'
import {
  addLink, addPdf, displayTitle, extractionsTable, extractionState, fileStored, PROCESSING_LIMIT_MS, requestExtraction,
  type Extraction,
} from './index.ts'

const ID = '3f2b8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b'
const ATTEMPT = '9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d'
const OTHER_ATTEMPT = '7c1d2e3f-4a5b-4c6d-8e7f-a0b1c2d3e4f5'
const NOW = new Date('2026-12-26T15:00:00Z')
const after = (ms: number) => new Date(NOW.getTime() + ms)

const pdf = fileStored(addPdf({ title: 'Livro fictício', size: 2048 }, ID, NOW).item, 2048, NOW).item
const article = (url = 'https://exemplo.com/artigo', title = '') => addLink({ kind: 'artigo', title, url }, ID, NOW).item
const row = (values: object = {}): Extraction =>
  extractionsTable.fromRow({
    id: ID, attempt_id: ATTEMPT, status: 'ready', error_code: null, started_at: '2026-12-26T15:00:00+00:00', title: 'Título do arquivo',
    chapters: [{ title: 'Capítulo 1', level: 1, page: 3 }, { title: 'Seção', level: 2, page: null }],
    page_count: 10, text_pages: 10, text_complete: true, text_length: 500, ...values,
  })

describe('estado da extração', () => {
  it('pronto traz os capítulos e diz até onde o texto foi', () => {
    expect(extractionState(pdf, row(), NOW)).toEqual({ kind: 'ready', message: '2 capítulos e seções encontrados. Texto extraído.', chapters: row().chapters })
    expect(extractionState(pdf, row({ chapters: [] }), NOW).message).toContain('não tem sumário')
    expect(extractionState(article(), row({ chapters: [], text_pages: null, page_count: null }), NOW).message).toContain('Nenhum subtítulo')
    expect(extractionState(pdf, row({ text_pages: 4, text_complete: false }), NOW).message).toContain('até a página 4 de 10')
    expect(extractionState(pdf, row({ text_length: 0 }), NOW).message).toContain('digitalizado')
    expect(extractionState(pdf, row({ text_length: 0, text_pages: 0, text_complete: false }), NOW).message).toContain('não foi extraído')
  })

  it('vídeo não é extraído, e material sem extração oferece o pedido', () => {
    const video = addLink({ kind: 'video', title: 'Aula', url: 'https://exemplo.com/v' }, ID, NOW).item
    expect(extractionState(video, undefined, NOW).kind).toBe('unsupported')
    expect(extractionState(pdf, undefined, NOW).kind).toBe('none')
  })

  it('"processando" vence, mesmo com o relógio do aparelho errado', () => {
    const processing = row({ status: 'processing' })
    expect(extractionState(pdf, processing, after(PROCESSING_LIMIT_MS)).kind).toBe('processing')
    for (const now of [after(PROCESSING_LIMIT_MS + 1), after(-PROCESSING_LIMIT_MS - 1)]) {
      expect(extractionState(pdf, processing, now)).toMatchObject({ kind: 'failed', message: expect.stringContaining('interrompida') })
    }
  })

  it('erro explica o motivo; código desconhecido não quebra', () => {
    expect(extractionState(pdf, row({ status: 'error', error_code: 'pdf_invalid' }), NOW)).toMatchObject({ kind: 'failed', message: expect.stringContaining('corrompido') })
    expect(extractionState(pdf, row({ status: 'error', error_code: 'novo' }), NOW)).toMatchObject({ kind: 'failed', message: expect.stringContaining('continua guardado') })
  })

  it('falha local vale até o servidor concluir a mesma tentativa', () => {
    const failure = { attemptId: ATTEMPT, message: 'caiu' }
    expect(extractionState(pdf, undefined, NOW, failure)).toEqual({ kind: 'failed', message: 'caiu' })
    expect(extractionState(pdf, row({ status: 'processing' }), NOW, failure).message).toBe('caiu')
    expect(extractionState(pdf, row({ attempt_id: OTHER_ATTEMPT }), NOW, failure).message).toBe('caiu')
    expect(extractionState(pdf, row(), NOW, failure).kind).toBe('ready')
  })

  it('link sem título mostra o da página; título dado por mim fica', () => {
    expect(displayTitle(article(), row())).toBe('Título do arquivo')
    expect(displayTitle(article('https://Exemplo.com'), row())).toBe('Título do arquivo')
    expect(displayTitle(article(), undefined)).toBe('exemplo.com/artigo')
    expect(displayTitle(article(undefined, 'Meu título'), row())).toBe('Meu título')
    expect(displayTitle(pdf, row())).toBe('Livro fictício')
  })

  it('o app não baixa o texto nem grava a extração', () => {
    expect(extractionsTable.columns.split(', ')).not.toContain('content')
    expect(() => extractionsTable.toRow(row())).toThrow()
  })
})

describe('pedido', () => {
  const request = (error: unknown) => {
    const calls: unknown[] = []
    const done = requestExtraction({ functions: { invoke: async (...args) => { calls.push(args); return { error } } } }, ID, ATTEMPT)
    return { calls, done }
  }
  const http = (status: number, body: unknown = {}) => ({ context: { status, json: async () => body } })

  it('manda só os ids', async () => {
    const { calls, done } = request(null)
    await done
    expect(calls).toEqual([['ingest', { body: { itemId: ID, attemptId: ATTEMPT } }]])
  })

  it.each([
    [{ context: new TypeError('Failed to fetch') }, 'Sem conexão'],
    [http(401), 'Entre de novo'],
    [http(404, { error: 'item_not_found' }), 'ainda não chegou'],
    [http(404), 'ainda não está disponível'],
    [http(409, { error: 'file_missing' }), 'não está no servidor'],
    [http(546), 'interrompida'],
    [http(504), 'interrompida'],
    [http(500), 'Não foi possível'],
  ])('erro vira uma frase clara (%#)', async (error, message) => {
    await expect(request(error).done).rejects.toThrow(message)
  })
})
