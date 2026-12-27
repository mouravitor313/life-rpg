import { Parser } from 'htmlparser2'
import { type Chapter, CHAPTERS_MAX, cleanContent, cleanTitle, CONTENT_MAX, type Extracted } from './text.ts'

/** Nada aqui dentro é texto do artigo. */
const SKIPPED = new Set(['script', 'style', 'noscript', 'template', 'svg', 'nav', 'footer', 'aside', 'form', 'iframe', 'button', 'select'])
const BLOCKS = new Set(['p', 'div', 'br', 'li', 'tr', 'section', 'article', 'main', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

interface Found {
  text: string[]
  headings: { level: number; text: string }[]
}

const plain = (content: string, title: string | null, chapters: Chapter[]): Extracted => ({
  title,
  chapters,
  pageCount: null,
  content: cleanContent(content),
  textPages: null,
  textComplete: content.length <= CONTENT_MAX,
  textStop: content.length <= CONTENT_MAX ? null : 'size',
})

export const readPlainText = (text: string): Extracted => plain(text, null, [])

/** Título, subtítulos (h1 a h3) e texto de uma página. As tags são descartadas; nada é executado nem buscado. */
export function readArticle(html: string): Extracted {
  const page: Found = { text: [], headings: [] }
  /** Só o que está em `<article>` ou `<main>`, se a página tiver um deles. */
  const body: Found = { text: [], headings: [] }
  let skipping = 0
  let inside = 0
  let inTitle = false
  let heading: { level: number; text: string } | null = null
  let ogTitle: string | null = null
  let tagTitle = ''

  // O topo da página não interessa; o topo do artigo, sim.
  const skips = (name: string) => SKIPPED.has(name) || (name === 'header' && inside === 0)
  const open: boolean[] = []
  const write = (text: string) => {
    page.text.push(text)
    if (inside > 0) body.text.push(text)
  }

  const parser = new Parser({
    onopentag(name, attributes) {
      const skipped = skips(name)
      open.push(skipped)
      if (skipped) skipping++
      if (name === 'title' && skipping === 0) inTitle = true
      if (name === 'meta' && attributes['property'] === 'og:title') ogTitle ??= cleanTitle(attributes['content'])
      if (name === 'article' || name === 'main') inside++
      if (BLOCKS.has(name)) write('\n')
      if (/^h[1-3]$/.test(name) && skipping === 0) heading = { level: Number(name[1]), text: '' }
    },
    ontext(text) {
      if (inTitle) tagTitle += text
      else if (skipping === 0) {
        write(text)
        if (heading) heading.text += text
      }
    },
    onclosetag(name) {
      if (open.pop()) skipping--
      if (name === 'title') inTitle = false
      if (BLOCKS.has(name)) write('\n')
      if (heading && /^h[1-3]$/.test(name)) {
        page.headings.push(heading)
        if (inside > 0) body.headings.push(heading)
        heading = null
      }
      if (name === 'article' || name === 'main') inside--
    },
  })
  parser.end(html)

  const { text, headings } = body.text.some((t) => t.trim()) ? body : page
  const tops = headings.filter((h) => h.level === 1)
  // Um h1 só é o título da página, e não um capítulo.
  const listed = headings
    .filter((h) => tops.length !== 1 || h !== tops[0])
    .flatMap((h) => {
      const title = cleanTitle(h.text)
      return title ? [{ title, level: h.level }] : []
    })
    .slice(0, CHAPTERS_MAX)
  const top = Math.min(...listed.map((h) => h.level))
  return plain(
    text.join(''),
    ogTitle ?? cleanTitle(tagTitle) ?? cleanTitle(tops[0]?.text),
    listed.map((h) => ({ title: h.title, level: h.level - top + 1, page: null })),
  )
}
