import type { LifeEvent } from '@life-rpg/core'
import { LibraryItemSchema, PDF_MAX_BYTES, TITLE_MAX, type LibraryItem, type LinkKind } from './item.ts'
import { addedEvent, removedEvent } from './manifest.ts'

/** O que gravar depois de uma ação: o material e os eventos que ela gerou. */
export interface LibraryChange {
  item: LibraryItem
  events: LifeEvent[]
}

function parse(input: LibraryItem): LibraryItem {
  const parsed = LibraryItemSchema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Material inválido.')
  return parsed.data
}

const blank = (id: string, now: Date) => {
  const iso = now.toISOString()
  return { id, url: null, fileSize: null, fileUploadedAt: null, deletedAt: null, createdAt: iso, updatedAt: iso }
}

/** Título de um link guardado sem título: o próprio endereço. */
export const titleFromUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').slice(0, TITLE_MAX).trim() || 'Link'

/** Guarda um artigo ou vídeo. Sem título, usa o endereço do link. */
export function addLink(draft: { kind: LinkKind; title: string; url: string }, id: string, now: Date): LibraryChange {
  const url = draft.url.trim()
  const title = draft.title.trim() || titleFromUrl(url)
  const item = parse({ ...blank(id, now), kind: draft.kind, title, url })
  return { item, events: [addedEvent(item)] }
}

/**
 * Cadastra o PDF antes do envio. Ainda sem evento: o material só entra na biblioteca de fato
 * em `fileStored`, e até lá a tela mostra que o arquivo não foi enviado.
 */
export function addPdf(draft: { title: string; size: number }, id: string, now: Date): LibraryChange {
  return { item: parse({ ...blank(id, now), kind: 'pdf', title: draft.title, fileSize: draft.size }), events: [] }
}

/** O servidor confirmou o arquivo inteiro. */
export function fileStored(item: LibraryItem, size: number, now: Date): LibraryChange {
  const iso = now.toISOString()
  const stored = parse({ ...item, fileSize: size, fileUploadedAt: iso, updatedAt: iso })
  return { item: stored, events: [addedEvent(stored)] }
}

/** O servidor diz que o arquivo não existe: volta a "não enviado", para a tela avisar. */
export function fileLost(item: LibraryItem, now: Date): LibraryChange {
  return { item: { ...item, fileUploadedAt: null, updatedAt: now.toISOString() }, events: [] }
}

/** Tira o material da lista e desfaz o evento dele. A linha continua no banco. */
export function removeItem(item: LibraryItem, now: Date): LibraryChange {
  const iso = now.toISOString()
  return { item: { ...item, deletedAt: iso, updatedAt: iso }, events: [removedEvent(item, now)] }
}

/** Quantos bytes do começo do arquivo `checkPdf` precisa ver. */
export const PDF_HEAD_BYTES = 1024

/** Recusa, antes de enviar, o que o bucket recusaria ou o que não é PDF. */
export function checkPdf(size: number, head: Uint8Array): void {
  if (size === 0) throw new Error('Esse arquivo está vazio.')
  if (size > PDF_MAX_BYTES) throw new Error('O PDF pode ter até 50 MB.')
  if (!String.fromCharCode(...head.subarray(0, PDF_HEAD_BYTES)).includes('%PDF-')) throw new Error('Esse arquivo não é um PDF.')
}

/** Título sugerido a partir do nome do arquivo. */
export const titleFromFile = (name: string) => name.replace(/\.pdf$/i, '').trim().slice(0, TITLE_MAX)
