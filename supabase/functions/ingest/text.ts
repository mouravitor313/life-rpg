export interface Chapter {
  title: string
  /** 1 = capítulo, 2 = seção dentro dele, e assim por diante. */
  level: number
  /** Página onde começa, a partir de 1. Nula em artigo ou se o PDF não informa. */
  page: number | null
}

/** O que a extração descobriu. O texto é conteúdo de terceiros: só pode ser exibido como texto puro. */
export interface Extracted {
  title: string | null
  chapters: Chapter[]
  pageCount: number | null
  content: string
  /** Páginas já lidas; nulo em artigo. */
  textPages: number | null
  /** Falso quando o texto parou antes do fim. */
  textComplete: boolean
  /** Por que parou: `size` se repete sempre no mesmo ponto; `time` depende da folga do servidor. */
  textStop: 'size' | 'time' | null
}

/** Mesmos limites do banco. A lista de capítulos fica em cache nos aparelhos, por isso é curta. */
export const TITLE_MAX = 300
export const CHAPTERS_MAX = 500
export const LEVEL_MAX = 6
export const CONTENT_MAX = 1_000_000

/** Tira caracteres de controle, que o Postgres recusa (NUL) ou que bagunçam a tela, e corrige UTF-16 partido. */
export const cleanText = (text: string) =>
  // deno-lint-ignore no-control-regex
  text.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, '').toWellFormed()

/** Título de uma linha só, ou nulo se não sobrar nada. */
export function cleanTitle(text: unknown): string | null {
  if (typeof text !== 'string') return null
  return cleanText(text.slice(0, TITLE_MAX * 4).replace(/\s+/g, ' ')).trim().slice(0, TITLE_MAX).toWellFormed().trim() || null
}

/** Corta no limite do banco, que conta como o JavaScript ou menos. */
export const cleanContent = (text: string) =>
  cleanText(text).replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, CONTENT_MAX).toWellFormed()
