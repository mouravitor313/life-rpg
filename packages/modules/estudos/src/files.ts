import { fileStored, type LibraryChange } from './actions.ts'
import type { LibraryItem } from './item.ts'

/** Bucket privado, criado na migration do módulo. */
export const BUCKET = 'estudos'
/** Dá tempo de o leitor de PDF carregar o arquivo; depois disso o endereço não abre mais. */
export const VIEW_SECONDS = 300

/** A política do bucket só aceita a pasta com o id do dono. A `ingest` monta o caminho do mesmo jeito. */
export const filePath = (ownerId: string, itemId: string) => `${ownerId}/${itemId}.pdf`

interface Failure {
  message: string
  statusCode?: string | undefined
  status?: number | undefined
}
type Reply<T> = Promise<{ data: T; error: null } | { data: null; error: Failure }>

/** A parte do cliente do Supabase usada aqui. O cliente real atende; os testes usam um falso. */
export interface FileClient {
  auth: { getSession(): Promise<{ data: { session: { user: { id: string } } | null }; error: unknown }> }
  storage: {
    from(bucket: string): {
      createSignedUploadUrl(path: string, options: { upsert: boolean }): Reply<{ signedUrl: string }>
      createSignedUrl(path: string, seconds: number): Reply<{ signedUrl: string }>
      remove(paths: string[]): Reply<unknown>
    }
  }
}

/** O arquivo não está no servidor, embora o cadastro diga que sim. */
export class FileNotFoundError extends Error {
  constructor() {
    super('O arquivo não está no servidor. Envie o PDF de novo.')
  }
}

const OFFLINE = 'Sem conexão com o servidor. Tente de novo quando houver internet.'

function toError({ message, status, statusCode }: Failure): Error {
  if (status === undefined) return new Error(OFFLINE)
  // "Bucket not found" também é 404, mas não quer dizer que o arquivo sumiu.
  if (statusCode === '404' && /object not found/i.test(message)) return new FileNotFoundError()
  return new Error(`O servidor recusou o pedido: ${message}`)
}

async function locate(client: FileClient, itemId: string) {
  const { data, error } = await client.auth.getSession()
  // Sem internet, a sessão vencida não se renova e volta vazia, com erro.
  if (!data.session) throw new Error(error ? OFFLINE : 'Entre de novo na conta para usar os arquivos.')
  return { bucket: client.storage.from(BUCKET), path: filePath(data.session.user.id, itemId) }
}

/**
 * Envia o PDF e devolve o que gravar. Só devolve depois de o servidor confirmar: se falhar ou o
 * app fechar no meio, o cadastro continua "não enviado". `put` faz um PUT do arquivo, do jeito
 * de cada app, e devolve o status HTTP. Reenviar substitui o arquivo, porque a tentativa
 * anterior pode ter chegado sem que a resposta voltasse.
 */
export async function sendPdf(
  client: FileClient,
  item: LibraryItem,
  size: number,
  put: (signedUrl: string) => Promise<number>,
): Promise<LibraryChange> {
  const { bucket, path } = await locate(client, item.id)
  const { data, error } = await bucket.createSignedUploadUrl(path, { upsert: true })
  if (error) throw toError(error)
  let status: number
  try {
    status = await put(data.signedUrl)
  } catch {
    throw new Error('O envio foi interrompido. Tente de novo.')
  }
  if (status < 200 || status > 299) throw new Error(`O servidor recusou o arquivo (erro ${status}).`)
  return fileStored(item, size, new Date())
}

/** Endereço temporário do PDF. O servidor só o cria para o dono do arquivo. */
export async function pdfUrl(client: FileClient, itemId: string): Promise<string> {
  const { bucket, path } = await locate(client, itemId)
  const { data, error } = await bucket.createSignedUrl(path, VIEW_SECONDS)
  if (error) throw toError(error)
  return data.signedUrl
}

/** Apaga o PDF do servidor. Arquivo que não existe não é erro. */
export async function deletePdf(client: FileClient, itemId: string): Promise<void> {
  const { bucket, path } = await locate(client, itemId)
  const { error } = await bucket.remove([path])
  if (error) throw toError(error)
}
