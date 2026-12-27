import { getDocumentProxy } from 'unpdf'
import { IngestError } from './errors.ts'
import { type Chapter, CHAPTERS_MAX, cleanContent, cleanTitle, CONTENT_MAX, type Extracted, LEVEL_MAX } from './text.ts'

type Pdf = Awaited<ReturnType<typeof getDocumentProxy>>
type Outline = Awaited<ReturnType<Pdf['getOutline']>>

/**
 * O plano grátis dá 2 s de CPU por worker e o derruba sem aviso ao passar disso. Os prazos
 * contam desde a abertura do PDF e deixam folga para carregar a função e gravar.
 */
export const PAGES_DEADLINE_MS = 500
export const TEXT_DEADLINE_MS = 1000

const isPdf = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')

/**
 * Lê o PDF em duas etapas. `onOutline` recebe título e capítulos antes de o texto começar:
 * se o texto passar dos limites do servidor, a parte principal já está gravada.
 */
export async function readPdf(
  bytes: Uint8Array,
  onOutline: (partial: Extracted) => Promise<void>,
  clock: () => number = () => performance.now(),
): Promise<Extracted> {
  if (!isPdf(bytes)) throw new IngestError('pdf_invalid')
  const start = clock()
  const elapsed = () => clock() - start

  let pdf: Pdf
  try {
    pdf = await getDocumentProxy(bytes, { verbosity: 0 })
  } catch (e) {
    throw new IngestError((e as Error)?.name === 'PasswordException' ? 'pdf_password' : 'pdf_invalid')
  }
  try {
    if (pdf.numPages < 1) throw new IngestError('pdf_invalid')
    const result: Extracted = {
      title: await readTitle(pdf),
      chapters: await readChapters(pdf, () => elapsed() < PAGES_DEADLINE_MS),
      pageCount: pdf.numPages,
      content: '',
      textPages: 0,
      textComplete: false,
      textStop: null,
    }
    const parsing = elapsed()
    await onOutline(result)
    // Esperar a gravação não gasta CPU: só o tempo de leitura entra no prazo.
    const resumed = clock()
    return { ...result, ...(await readText(pdf, () => parsing + clock() - resumed < TEXT_DEADLINE_MS)) }
  } finally {
    await pdf.loadingTask.destroy().catch(() => {})
  }
}

async function readTitle(pdf: Pdf): Promise<string | null> {
  try {
    const { info } = await pdf.getMetadata()
    return cleanTitle((info as { Title?: unknown }).Title)
  } catch {
    return null
  }
}

/** Sumário embutido no PDF, em ordem de leitura. Sem sumário, ou com ele quebrado, lista vazia. */
async function readChapters(pdf: Pdf, hasTime: () => boolean): Promise<Chapter[]> {
  let outline: Outline
  try {
    outline = await pdf.getOutline()
  } catch {
    return []
  }
  const chapters: Chapter[] = []
  const add = async (entries: Outline, level: number) => {
    for (const entry of entries ?? []) {
      if (chapters.length >= CHAPTERS_MAX) return
      const title = cleanTitle(entry.title)
      if (title) chapters.push({ title, level, page: hasTime() ? await pageOf(pdf, entry.dest) : null })
      // Item sem título não some com o que está dentro dele.
      await add(entry.items, title ? Math.min(level + 1, LEVEL_MAX) : level)
    }
  }
  await add(outline, 1)
  return chapters
}

async function pageOf(pdf: Pdf, dest: string | unknown[] | null): Promise<number | null> {
  try {
    const target = (typeof dest === 'string' ? await pdf.getDestination(dest) : dest)?.[0]
    const index = typeof target === 'number' ? target : target ? await pdf.getPageIndex(target as Parameters<Pdf['getPageIndex']>[0]) : -1
    return Number.isInteger(index) && index >= 0 && index < pdf.numPages ? index + 1 : null
  } catch {
    return null
  }
}

async function readText(pdf: Pdf, hasTime: () => boolean): Promise<Pick<Extracted, 'content' | 'textPages' | 'textComplete' | 'textStop'>> {
  const parts: string[] = []
  let length = 0
  let textPages = 0
  while (textPages < pdf.numPages && length < CONTENT_MAX && hasTime()) {
    textPages++
    try {
      const page = await pdf.getPage(textPages)
      const { items } = await page.getTextContent()
      const text = items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('')
      page.cleanup()
      parts.push(text)
      length += text.length
    } catch {
      // Página defeituosa: segue com as outras.
    }
  }
  const full = length >= CONTENT_MAX
  const textComplete = textPages === pdf.numPages && length <= CONTENT_MAX
  return { content: cleanContent(parts.join('\n\n')), textPages, textComplete, textStop: textComplete ? null : full ? 'size' : 'time' }
}
