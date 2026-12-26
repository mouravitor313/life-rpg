import { z } from 'zod'

export const NAME_MAX = 80
export const HOW_MET_MAX = 200
export const NOTES_MAX = 4000
export const DATE_LABEL_MAX = 60
export const DATES_MAX = 20

/** `AAAA-MM-DD`, ou só `MM-DD` quando não se sabe o ano, como em muitos aniversários. */
const DATE_PATTERN = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/

function isRealDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value)
  if (!match) return false
  // Sem ano, usa um bissexto para aceitar 29 de fevereiro.
  const full = `${match[1] ?? '2000'}-${match[2]}-${match[3]}`
  const date = new Date(`${full}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(full)
}

export const ImportantDateSchema = z.object({
  label: z.string().trim().min(1, 'Diga o que é cada data.')
    .max(DATE_LABEL_MAX, `A descrição da data pode ter até ${DATE_LABEL_MAX} caracteres.`),
  date: z.string().refine(isRealDate, 'Data inválida: use um dia que exista, como DD/MM ou DD/MM/AAAA.'),
})
export type ImportantDate = z.infer<typeof ImportantDateSchema>

const instant = z.iso.datetime({ offset: true })

/** Mesmas restrições da tabela `pessoas_people`: o que passa aqui não é recusado pelo banco. */
export const PersonSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, 'Dê um nome à pessoa.').max(NAME_MAX, `O nome pode ter até ${NAME_MAX} caracteres.`),
  howMet: z.string().trim().max(HOW_MET_MAX, `"Como conheci" pode ter até ${HOW_MET_MAX} caracteres.`),
  dates: z.array(ImportantDateSchema).max(DATES_MAX, `Cada pessoa pode ter até ${DATES_MAX} datas.`),
  notes: z.string().trim().max(NOTES_MAX, `As notas podem ter até ${NOTES_MAX} caracteres.`),
  archivedAt: instant.nullable(),
  createdAt: instant,
  updatedAt: instant,
})
export type Person = z.infer<typeof PersonSchema>

/** O que o formulário edita. As datas ficam como foram digitadas até salvar. */
export type PersonDraft = Pick<Person, 'name' | 'howMet' | 'dates' | 'notes'>

export const EMPTY_PERSON: PersonDraft = { name: '', howMet: '', dates: [], notes: '' }

/** "5/3" → "03-05" e "05/03/1990" → "1990-03-05"; o resto segue como está e a validação recusa. */
export function parseDate(text: string): string {
  const match = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(text.trim())
  if (!match) return text.trim()
  const [, day = '', month = '', year] = match
  return [year, month.padStart(2, '0'), day.padStart(2, '0')].filter(Boolean).join('-')
}

export const showDate = (date: string): string => date.split('-').reverse().join('/')

export const draftOf = (person: Person): PersonDraft => ({
  name: person.name,
  howMet: person.howMet,
  dates: person.dates.map((d) => ({ ...d, date: showDate(d.date) })),
  notes: person.notes,
})

/** Cria ou edita uma pessoa. Lança erro com mensagem para a tela se algo estiver inválido. */
export function savePerson(draft: PersonDraft, base: Person | { id: string }, now: Date): Person {
  const iso = now.toISOString()
  const parsed = PersonSchema.safeParse({
    archivedAt: null,
    createdAt: iso,
    ...base,
    ...draft,
    // Linha deixada em branco no formulário não é erro.
    dates: draft.dates
      .filter((d) => d.label.trim() !== '' || d.date.trim() !== '')
      .map((d) => ({ ...d, date: parseDate(d.date) })),
    updatedAt: iso,
  })
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Pessoa inválida.')
  return parsed.data
}

export function setArchived(person: Person, archived: boolean, now: Date): Person {
  const iso = now.toISOString()
  return { ...person, archivedAt: archived ? iso : null, updatedAt: iso }
}

interface PersonRow {
  id: string
  name: string
  how_met: string
  dates: ImportantDate[]
  notes: string
  archived_at: string | null
  created_at: string
  updated_at: string
}

export const peopleTable = {
  table: 'pessoas_people',
  columns: 'id, name, how_met, dates, notes, archived_at, created_at, updated_at',
  toRow: (p: Person): PersonRow => ({
    id: p.id,
    name: p.name,
    how_met: p.howMet,
    dates: p.dates,
    notes: p.notes,
    archived_at: p.archivedAt,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
  }),
  fromRow: (r: PersonRow): Person =>
    PersonSchema.parse({
      id: r.id,
      name: r.name,
      howMet: r.how_met,
      dates: r.dates,
      notes: r.notes,
      archivedAt: r.archived_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
}
