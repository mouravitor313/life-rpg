import { deflateSync } from 'node:zlib'

/** Item do sumário fictício. `page` começa em 1; ausente = item sem destino. */
export interface OutlineEntry {
  title: string
  page?: number
  children?: OutlineEntry[]
}

export interface FakePdf {
  title?: string
  /** Linhas de texto de cada página. */
  pages: string[][]
  outline?: OutlineEntry[]
  /** Bytes sem uso, para chegar a um tamanho. */
  padding?: number
  /** Marca o PDF como protegido por uma senha que ninguém informou. */
  locked?: boolean
}

const hex = (text: string) => `<${Buffer.from(`\uFEFF${text}`, 'utf16le').swap16().toString('hex')}>`
const escape = (text: string) => text.replace(/[\\()]/g, '\\$&')

/** Monta um PDF válido, só com conteúdo fictício. */
export function fakePdf({ title, pages, outline = [], padding = 0, locked = false }: FakePdf): Uint8Array<ArrayBuffer> {
  const objects: (Buffer | null)[] = []
  const reserve = () => objects.push(null)
  const set = (id: number, ...parts: (string | Buffer)[]) => {
    objects[id - 1] = Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : p)))
  }
  const stream = (data: Buffer, extra = '') => [`<< /Length ${data.length}${extra} >>\nstream\n`, data, '\nendstream']

  const [catalog, tree, font, info] = [reserve(), reserve(), reserve(), reserve()]
  const pageIds = pages.map(() => reserve())
  pages.forEach((lines, i) => {
    const content = reserve()
    const text = lines.map((line) => `(${escape(line)}) Tj T*`).join('\n')
    set(content, ...stream(deflateSync(Buffer.from(`BT /F1 10 Tf 12 TL 40 800 Td\n${text}\nET`, 'latin1')), ' /Filter /FlateDecode'))
    set(pageIds[i]!, `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`)
  })

  function addOutline(entries: OutlineEntry[], parent: number): string {
    const ids = entries.map(() => reserve())
    entries.forEach((entry, i) => {
      const kids = entry.children?.length ? addOutline(entry.children, ids[i]!) : ''
      const dest = entry.page ? ` /Dest [${pageIds[entry.page - 1]} 0 R /Fit]` : ''
      const siblings = `${i > 0 ? ` /Prev ${ids[i - 1]} 0 R` : ''}${i < ids.length - 1 ? ` /Next ${ids[i + 1]} 0 R` : ''}`
      set(ids[i]!, `<< /Title ${hex(entry.title)} /Parent ${parent} 0 R${dest}${siblings}${kids} >>`)
    })
    return ` /First ${ids[0]} 0 R /Last ${ids.at(-1)} 0 R /Count ${ids.length}`
  }
  let outlines = ''
  if (outline.length > 0) {
    const root = reserve()
    set(root, `<< /Type /Outlines${addOutline(outline, root)} >>`)
    outlines = ` /Outlines ${root} 0 R`
  }

  set(catalog, `<< /Type /Catalog /Pages ${tree} 0 R${outlines} >>`)
  set(tree, `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`)
  set(font, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  set(info, title === undefined ? '<< >>' : `<< /Title ${hex(title)} >>`)
  if (padding > 0) set(reserve(), ...stream(Buffer.alloc(padding, 0x20)))

  let encrypt = ''
  if (locked) {
    const dict = reserve()
    set(dict, `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${'ab'.repeat(32)}> /U <${'cd'.repeat(32)}> >>`)
    encrypt = ` /Encrypt ${dict} 0 R /ID [<${'01'.repeat(16)}> <${'01'.repeat(16)}>]`
  }

  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n')]
  let offset = parts[0]!.length
  const offsets = objects.map((body, i) => {
    const at = offset
    const part = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body!, Buffer.from('\nendobj\n')])
    parts.push(part)
    offset += part.length
    return at
  })
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}` +
        `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R${encrypt} >>\nstartxref\n${offset}\n%%EOF\n`,
    ),
  )
  return new Uint8Array(Buffer.concat(parts))
}
