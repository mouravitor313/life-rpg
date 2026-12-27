import { describe, expect, it } from 'vitest'
import { readArticle } from '../functions/ingest/article.ts'
import { readPdf, TEXT_DEADLINE_MS } from '../functions/ingest/pdf.ts'
import { CHAPTERS_MAX, cleanTitle, type Extracted } from '../functions/ingest/text.ts'
import { fakePdf } from './pdf.ts'

const ignore = async () => {}
const pages = [['Primeira linha', 'Segunda linha'], ['Texto do meio'], ['Fim (de verdade)']]

describe('PDF', () => {
  it('com sumário: título, capítulos com nível e página, e texto', async () => {
    const partial: Extracted[] = []
    const result = await readPdf(
      fakePdf({
        title: 'Livro fictício de ação',
        pages,
        outline: [
          { title: 'Introdução', page: 1 },
          { title: 'Capítulo 1', page: 2, children: [{ title: 'Seção 1.1', page: 3 }, { title: 'Sem destino' }] },
        ],
      }),
      async (p) => void partial.push(p),
    )
    expect(result).toMatchObject({ title: 'Livro fictício de ação', pageCount: 3, textPages: 3, textComplete: true })
    expect(result.chapters).toEqual([
      { title: 'Introdução', level: 1, page: 1 },
      { title: 'Capítulo 1', level: 1, page: 2 },
      { title: 'Seção 1.1', level: 2, page: 3 },
      { title: 'Sem destino', level: 2, page: null },
    ])
    expect(result.content).toBe('Primeira linha\nSegunda linha\n\nTexto do meio\n\nFim (de verdade)')
    // Os capítulos saem antes do texto.
    expect(partial).toEqual([{ ...result, content: '', textPages: 0, textComplete: false }])
  })

  it('sem sumário: lista vazia, com o texto', async () => {
    const result = await readPdf(fakePdf({ pages }), ignore)
    expect(result).toMatchObject({ title: null, chapters: [], textComplete: true })
    expect(result.content).toContain('Texto do meio')
  })

  it('corrompido, cortado ou que não é PDF: erro conhecido', async () => {
    const good = fakePdf({ pages, outline: [{ title: 'A', page: 1 }] })
    for (const bytes of [good.slice(0, 60), new TextEncoder().encode('%PDF-1.7\nlixo'), new TextEncoder().encode('<html>'), new Uint8Array(0)]) {
      await expect(readPdf(bytes, ignore)).rejects.toMatchObject({ code: 'pdf_invalid' })
    }
  })

  it('com senha: erro próprio', async () => {
    await expect(readPdf(fakePdf({ pages, locked: true }), ignore)).rejects.toMatchObject({ code: 'pdf_password' })
  })

  it('sem tempo: entrega os capítulos e diz em que página o texto parou', async () => {
    let now = 0
    // Cada consulta ao relógio "gasta" um quarto do prazo do texto.
    const result = await readPdf(fakePdf({ pages: Array.from({ length: 20 }, () => ['x']), outline: [{ title: 'A', page: 1 }] }), ignore, () => (now += TEXT_DEADLINE_MS / 4))
    expect(result.chapters).toHaveLength(1)
    expect(result).toMatchObject({ textComplete: false, textStop: 'time' })
    expect(result.textPages).toBeLessThan(20)
  })

  it('limita a quantidade de capítulos e limpa os títulos', async () => {
    const outline = Array.from({ length: CHAPTERS_MAX + 20 }, (_, i) => ({ title: `<b>${i}</b>\u0000\n x`, page: 1 }))
    const { chapters } = await readPdf(fakePdf({ pages: [['x']], outline }), ignore)
    expect(chapters).toHaveLength(CHAPTERS_MAX)
    expect(chapters[0]!.title).toBe('<b>0</b> x')
    expect(cleanTitle(' \u202E\u0007 ')).toBeNull()
  })
})

describe('artigo', () => {
  it('pega título, subtítulos e texto do artigo, sem menu, script nem tags', () => {
    const result = readArticle(`<!doctype html><html><head><title>Página &amp; site</title>
      <meta property="og:title" content="Artigo fictício"><style>p{}</style></head>
      <body><header><h2>Logo</h2></header><nav><a>Menu</a></nav>
      <article><header><h1>Artigo fictício</h1></header><p>Olá,&nbsp;<b>mundo</b>.</p><h2>Parte <i>um</i></h2><p>1 &lt; 2</p>
      <h3>Detalhe</h3><script>alert('x')</script><h2>Parte dois</h2><p>Fim</p></article>
      <aside><h2>Leia também</h2></aside><footer>Rodapé</footer></body></html>`)
    expect(result.title).toBe('Artigo fictício')
    expect(result.chapters).toEqual([
      { title: 'Parte um', level: 1, page: null },
      { title: 'Detalhe', level: 2, page: null },
      { title: 'Parte dois', level: 1, page: null },
    ])
    expect(result.content).toBe('Artigo fictício\n\nOlá, mundo.\n\nParte um\n\n1 < 2\n\nDetalhe\n\nParte dois\n\nFim')
    expect(result).toMatchObject({ pageCount: null, textPages: null, textComplete: true })
  })

  it('aguenta HTML quebrado ou vazio', () => {
    expect(readArticle('<title>T</title><p>a<div>b</p></nav></article>c<h2>d')).toMatchObject({ title: 'T', chapters: [{ title: 'd', level: 1 }] })
    expect(readArticle('')).toMatchObject({ title: null, chapters: [], content: '' })
  })
})
