import { z } from 'zod'

/** O id vai para o banco: mude o rótulo à vontade, mas nunca o id. */
export const ITEM_KINDS = ['pdf', 'artigo', 'video'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]
export type LinkKind = Exclude<ItemKind, 'pdf'>

export const ITEM_KIND_LABELS: Record<ItemKind, string> = { pdf: 'PDF', artigo: 'Artigo', video: 'Vídeo' }

export const TITLE_MAX = 200
export const URL_MAX = 2048
/** 50 MB: o limite por arquivo do plano grátis, repetido no bucket. */
export const PDF_MAX_BYTES = 50 * 1024 * 1024

const timestamp = z.iso.datetime({ offset: true })

/** Mesmas restrições de `estudos_items`: o que passa aqui não é recusado pelo banco. */
export const LibraryItemSchema = z
  .object({
    /** Também é o nome do arquivo no bucket. */
    id: z.uuid(),
    kind: z.enum(ITEM_KINDS),
    title: z.string().trim().min(1, 'Dê um título ao material.').max(TITLE_MAX, `O título pode ter até ${TITLE_MAX} caracteres.`),
    /** Só em artigo e vídeo. Conferido também na leitura: outro esquema nunca chega a um botão "Abrir". */
    url: z
      .url({ protocol: /^https?$/, normalize: true, error: 'Cole o link completo, começando com https:// ou http://.' })
      .max(URL_MAX, 'Esse link é longo demais.')
      .nullable(),
    /** Só em PDF. */
    fileSize: z.number().int().min(1).max(PDF_MAX_BYTES).nullable(),
    /** Quando o arquivo chegou inteiro ao servidor. Nulo num PDF = ainda não há arquivo, e a tela avisa. */
    fileUploadedAt: timestamp.nullable(),
    deletedAt: timestamp.nullable(),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .refine((i) => (i.kind === 'pdf' ? i.url === null && i.fileSize !== null : i.url !== null && i.fileSize === null && i.fileUploadedAt === null), {
    error: 'PDF leva arquivo; artigo e vídeo levam link.',
  })
export type LibraryItem = z.infer<typeof LibraryItemSchema>

interface LibraryItemRow {
  id: string
  kind: ItemKind
  title: string
  url: string | null
  file_size: number | null
  file_uploaded_at: string | null
  deleted_at: string | null
  created_at: string
  updated_at: string
}

/** Descrição da tabela do módulo. Quem a conecta ao Supabase é o app. */
export const libraryTable = {
  table: 'estudos_items',
  columns: 'id, kind, title, url, file_size, file_uploaded_at, deleted_at, created_at, updated_at',
  toRow: (i: LibraryItem): LibraryItemRow => ({
    id: i.id,
    kind: i.kind,
    title: i.title,
    url: i.url,
    file_size: i.fileSize,
    file_uploaded_at: i.fileUploadedAt,
    deleted_at: i.deletedAt,
    created_at: i.createdAt,
    updated_at: i.updatedAt,
  }),
  fromRow: (r: LibraryItemRow): LibraryItem =>
    LibraryItemSchema.parse({
      id: r.id,
      kind: r.kind,
      title: r.title,
      url: r.url,
      fileSize: r.file_size,
      fileUploadedAt: r.file_uploaded_at,
      deletedAt: r.deleted_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
}
