import type { LifeEvent } from '@life-rpg/core'
import { ITEM_KIND_LABELS, type LibraryItem } from './item.ts'
import { LIBRARY_ITEM_ADDED } from './manifest.ts'

/** Materiais da biblioteca, do mais recente para o mais antigo. */
export const listLibrary = (items: readonly LibraryItem[]): LibraryItem[] =>
  items.filter((i) => i.deletedAt === null).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

/** PDF cadastrado cujo arquivo não está no servidor. */
export const isFileMissing = (item: LibraryItem) => item.kind === 'pdf' && item.fileUploadedAt === null

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`

/** Linha de apoio: "PDF · 3,2 MB" ou "Artigo · exemplo.com". */
export function itemDetail(item: LibraryItem): string {
  const origin = item.url === null ? formatSize(item.fileSize ?? 0) : (/^https?:\/\/(?:[^/?#]*@)?(?:www\.)?([^/?#]+)/i.exec(item.url)?.[1] ?? '')
  return `${ITEM_KIND_LABELS[item.kind]} · ${origin}`
}

/** Texto do evento no histórico. O título vem da tabela, porque o evento não o guarda. */
export function describeLibraryEvent(event: LifeEvent, items: readonly LibraryItem[]): string | null {
  if (event.type !== LIBRARY_ITEM_ADDED) return null
  const item = items.find((i) => i.id === event.payload['itemId'])
  return item ? `Na biblioteca: ${item.title}` : 'Material guardado na biblioteca'
}
