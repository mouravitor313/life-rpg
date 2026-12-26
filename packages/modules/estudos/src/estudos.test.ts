import { createRegistry, effectiveEvents, scoreEvents } from '@life-rpg/core'
import { describe, expect, it } from 'vitest'
import {
  addLink, addPdf, BUCKET, checkPdf, deletePdf, describeLibraryEvent, estudos, fileLost, FileNotFoundError, filePath,
  fileStored, isFileMissing, itemDetail, libraryTable, listLibrary, PDF_MAX_BYTES, pdfUrl, removeItem, sendPdf,
  titleFromFile, VIEW_SECONDS, type FileClient,
} from './index.ts'

const ID = '3f2b8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b'
const OTHER_ID = '9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d'
const OWNER = '7c1d2e3f-4a5b-4c6d-8e7f-a0b1c2d3e4f5'
const NOW = new Date('2026-12-26T15:00:00Z')
const LATER = new Date('2026-12-27T15:00:00Z')

const link = (url = 'https://exemplo.com/artigo', title = 'Um artigo') => addLink({ kind: 'artigo', title, url }, ID, NOW)
const pdf = () => addPdf({ title: 'Livro fictício', size: 2048 }, ID, NOW)
const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0))

type Reply<T> = { data: T; error: null } | { data: null; error: { message: string; status?: number; statusCode?: string } }

/** Storage falso, com as respostas de erro no formato do serviço real. */
function fakeStorage() {
  const files = new Map<string, string>()
  const state = { online: true, session: true, bucket: true, authError: null as unknown }
  const calls: unknown[][] = []
  const reply = <T extends object>(run: () => T | null): Reply<T> => {
    if (!state.online) return { data: null, error: { message: 'Failed to fetch' } }
    if (!state.bucket) return { data: null, error: { message: 'Bucket not found', status: 400, statusCode: '404' } }
    const data = run()
    if (data === null) return { data: null, error: { message: 'Object not found', status: 400, statusCode: '404' } }
    return { data, error: null }
  }
  const client: FileClient = {
    auth: { getSession: async () => ({ data: { session: state.session ? { user: { id: OWNER } } : null }, error: state.authError }) },
    storage: {
      from: (bucket) => ({
        createSignedUploadUrl: async (path, options) => {
          calls.push(['upload', bucket, path, options])
          return reply(() => ({ signedUrl: `put:${path}` }))
        },
        createSignedUrl: async (path, seconds) => {
          calls.push(['view', bucket, path, seconds])
          return reply(() => files.has(path) ? { signedUrl: `get:${path}` } : null)
        },
        remove: async (paths) => reply(() => paths.map((p) => files.delete(p))),
      }),
    },
  }
  const put = async (url: string) => {
    files.set(url.slice(4), 'conteúdo')
    return 200
  }
  return { client, files, state, calls, put }
}

describe('cadastro', () => {
  const registry = createRegistry([estudos])

  it('link entra com um evento válido, sem título nem endereço, e sem XP', () => {
    const { item, events } = link()
    expect(item).toMatchObject({ id: ID, kind: 'artigo', title: 'Um artigo', url: 'https://exemplo.com/artigo', fileSize: null })
    expect(events).toEqual([
      { id: ID, module: 'estudos', type: 'library.item.added', occurredAt: NOW.toISOString(), payload: { itemId: ID }, source: 'manual' },
    ])
    expect(registry.validate(events[0])).toMatchObject({ ok: true })
    for (const extra of [{ title: 'x' }, { url: 'https://x.com' }, { fileName: 'x.pdf' }]) {
      expect(registry.validate({ ...events[0], payload: { itemId: ID, ...extra } })).toMatchObject({ ok: false })
    }
    expect(scoreEvents(events, registry)).toEqual([])
  })

  it('só aceita links HTTP e HTTPS', () => {
    for (const url of ['javascript:alert(1)', 'file:///C:/x.pdf', 'data:text/html,x', 'ftp://exemplo.com', 'exemplo.com', 'https:', '', 'intent://x#Intent;end']) {
      expect(() => link(url), url).toThrow('Cole o link completo')
    }
    expect(link('  HTTP://Exemplo.com/a b ').item.url).toBe('http://exemplo.com/a%20b')
    expect(() => link(`https://exemplo.com/${'a'.repeat(2048)}`)).toThrow('longo demais')
    // Espaços crescem ao serem codificados: vale o tamanho que vai para o banco.
    expect(() => link(`https://exemplo.com/a${' '.repeat(1000)}b`)).toThrow('longo demais')
  })

  it('sem título, o link usa o próprio endereço', () => {
    expect(link('https://www.exemplo.com/a', ' ').item.title).toBe('exemplo.com/a')
    expect(link(`https://exemplo.com/${'a'.repeat(500)}`, '').item.title).toHaveLength(200)
  })

  it('PDF começa como não enviado e sem evento; o evento vem com o arquivo', () => {
    const added = pdf()
    expect(added.events).toEqual([])
    expect(isFileMissing(added.item)).toBe(true)
    const stored = fileStored(added.item, 4096, LATER)
    expect(isFileMissing(stored.item)).toBe(false)
    expect(stored.item.fileSize).toBe(4096)
    // A data é a do cadastro: confirmar de novo, em outro momento, dá o mesmo evento.
    expect(stored.events).toEqual(fileStored(stored.item, 4096, NOW).events)
    expect(registry.validate(stored.events[0])).toMatchObject({ ok: true })
  })

  it('recusa arquivo vazio, grande demais ou que não é PDF', () => {
    expect(() => checkPdf(0, bytes(''))).toThrow('vazio')
    expect(() => checkPdf(PDF_MAX_BYTES + 1, bytes('%PDF-1.7'))).toThrow('50 MB')
    expect(() => checkPdf(10, bytes('<html>'))).toThrow('não é um PDF')
    expect(() => checkPdf(PDF_MAX_BYTES, bytes('%PDF-1.7'))).not.toThrow()
    expect(() => addPdf({ title: 'x', size: PDF_MAX_BYTES + 1 }, ID, NOW)).toThrow()
  })

  it('excluir desfaz o evento, e repetir gera o mesmo id', () => {
    const { item, events } = link()
    const removed = removeItem(item, NOW)
    expect(registry.validate(removed.events[0])).toMatchObject({ ok: true })
    expect(removeItem(item, LATER).events[0]!.id).toBe(removed.events[0]!.id)
    expect(removed.events[0]!.id).not.toBe(ID)
    expect(effectiveEvents([...events, ...removed.events])).toEqual([])
    expect(listLibrary([removed.item])).toEqual([])
  })
})

describe('arquivos', () => {
  it('envia para a pasta do dono e só então devolve o material pronto', async () => {
    const { client, files, calls, put } = fakeStorage()
    const { item, events } = await sendPdf(client, pdf().item, 2048, put)
    expect(calls).toEqual([['upload', BUCKET, `${OWNER}/${ID}.pdf`, { upsert: true }]])
    expect([...files.keys()]).toEqual([filePath(OWNER, ID)])
    expect(isFileMissing(item)).toBe(false)
    expect(events).toHaveLength(1)
  })

  it('sem internet, interrompido ou recusado: falha sem marcar como enviado', async () => {
    const { client, state, put } = fakeStorage()
    const { item } = pdf()
    await expect(sendPdf(client, item, 1, async () => { throw new Error('rede') })).rejects.toThrow('interrompido')
    await expect(sendPdf(client, item, 1, async () => 413)).rejects.toThrow('erro 413')
    state.online = false
    await expect(sendPdf(client, item, 1, put)).rejects.toThrow('Sem conexão')
    state.session = false
    await expect(sendPdf(client, item, 1, put)).rejects.toThrow('Entre de novo')
    state.authError = new Error('Failed to fetch')
    await expect(sendPdf(client, item, 1, put)).rejects.toThrow('Sem conexão')
    expect(isFileMissing(item)).toBe(true)
  })

  it('reenvia quando o arquivo chegou, mas a resposta se perdeu', async () => {
    const { client, put } = fakeStorage()
    const { item } = pdf()
    await expect(sendPdf(client, item, 1, async (url) => { await put(url); throw new Error('rede') })).rejects.toThrow()
    expect(isFileMissing((await sendPdf(client, item, 1, put)).item)).toBe(false)
  })

  it('abre por endereço temporário e distingue arquivo sumido de outros erros', async () => {
    const { client, files, state, calls } = fakeStorage()
    await expect(pdfUrl(client, ID)).rejects.toBeInstanceOf(FileNotFoundError)
    files.set(filePath(OWNER, ID), 'x')
    expect(await pdfUrl(client, ID)).toBe(`get:${OWNER}/${ID}.pdf`)
    expect(calls.at(-1)).toEqual(['view', BUCKET, filePath(OWNER, ID), VIEW_SECONDS])
    state.bucket = false
    await expect(pdfUrl(client, ID)).rejects.toThrow('Bucket not found')
    await expect(pdfUrl(client, ID)).rejects.not.toBeInstanceOf(FileNotFoundError)
  })

  it('arquivo sumido volta a "não enviado"', () => {
    const stored = fileStored(pdf().item, 2048, NOW).item
    const lost = fileLost(stored, LATER)
    expect(isFileMissing(lost.item)).toBe(true)
    expect(lost.events).toEqual([])
  })

  it('apagar exige conexão e aceita arquivo que não existe', async () => {
    const { client, files, state } = fakeStorage()
    files.set(filePath(OWNER, ID), 'x')
    state.online = false
    await expect(deletePdf(client, ID)).rejects.toThrow('Sem conexão')
    state.online = true
    await deletePdf(client, ID)
    await deletePdf(client, ID)
    expect(files.size).toBe(0)
  })
})

describe('tabela e textos', () => {
  it('vai para a linha do banco e volta igual', () => {
    for (const item of [link().item, pdf().item, fileStored(pdf().item, 9, NOW).item]) {
      expect(libraryTable.fromRow(libraryTable.toRow(item))).toEqual(item)
    }
    const row = libraryTable.toRow(link().item)
    expect(Object.keys(row).join(', ')).toBe(libraryTable.columns)
    expect(() => libraryTable.fromRow({ ...row, url: 'javascript:alert(1)' })).toThrow()
    expect(() => libraryTable.fromRow({ ...row, kind: 'pdf' })).toThrow()
  })

  it('lista do mais novo para o mais antigo e descreve cada material', () => {
    const newer = addLink({ kind: 'video', title: 'Aula', url: 'https://www.exemplo.com/v?x=1' }, OTHER_ID, LATER)
    expect(listLibrary([link().item, newer.item]).map((i) => i.id)).toEqual([OTHER_ID, ID])
    expect(itemDetail(newer.item)).toBe('Vídeo · exemplo.com')
    expect(itemDetail(addPdf({ title: 'x', size: 3.2 * 1024 * 1024 | 0 }, ID, NOW).item)).toBe('PDF · 3,2 MB')
    expect(itemDetail(pdf().item)).toBe('PDF · 2 KB')
    expect(titleFromFile('Livro 1.PDF')).toBe('Livro 1')
  })

  it('o histórico busca o título na tabela', () => {
    const { item, events } = link()
    expect(describeLibraryEvent(events[0]!, [item])).toBe('Na biblioteca: Um artigo')
    expect(describeLibraryEvent(events[0]!, [])).toBe('Material guardado na biblioteca')
    expect(describeLibraryEvent({ ...events[0]!, type: 'habit.checked' }, [item])).toBeNull()
  })
})
