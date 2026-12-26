import { ATTRIBUTES, type Attribute } from '@life-rpg/core'
import { z } from 'zod'

/** Onde o item está. `trash` guarda o que foi descartado: nada é apagado. */
export const LISTS = ['inbox', 'next', 'calendar', 'waiting', 'project', 'someday', 'reference', 'trash'] as const
export type List = (typeof LISTS)[number]

export const LIST_LABELS: Record<List, string> = {
  inbox: 'Caixa de entrada',
  next: 'Próximas ações',
  calendar: 'Agenda',
  waiting: 'Aguardando',
  project: 'Projetos',
  someday: 'Algum dia',
  reference: 'Referência',
  trash: 'Lixo',
}

/** Para onde um item pode ir pelo formulário. O lixo tem botão próprio. */
export const DESTINATIONS = [
  { value: 'next', label: 'Próxima ação' },
  { value: 'calendar', label: 'Agenda' },
  { value: 'waiting', label: 'Aguardando' },
  { value: 'project', label: 'Projeto' },
  { value: 'someday', label: 'Algum dia' },
  { value: 'reference', label: 'Referência' },
] as const satisfies readonly { value: List; label: string }[]

export const CONTEXTS = ['computador', 'rua', 'casa', 'ligacoes'] as const
export type Context = (typeof CONTEXTS)[number]
export const CONTEXT_LABELS: Record<Context, string> = {
  computador: 'Computador',
  rua: 'Rua',
  casa: 'Casa',
  ligacoes: 'Ligações',
}

export const REPEATS = ['daily', 'weekly', 'monthly'] as const
export type Repeat = (typeof REPEATS)[number]
export const REPEAT_LABELS: Record<Repeat, string> = {
  daily: 'todos os dias',
  weekly: 'toda semana',
  monthly: 'todo mês',
}

export const TASK_DIFFICULTIES = [
  { value: 1, label: 'Fácil' },
  { value: 2, label: 'Média' },
  { value: 3, label: 'Difícil' },
  { value: 5, label: 'Épica' },
] as const
export const TaskDifficultySchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(5)])
export type TaskDifficulty = z.infer<typeof TaskDifficultySchema>

export const TITLE_MAX = 200
export const NOTES_MAX = 4000

const instant = z.iso.datetime({ offset: true })

/** Mesmas restrições da tabela `gtd_items`: o que passa aqui não é recusado pelo banco. */
export const GtdItemSchema = z
  .object({
    id: z.uuid(),
    title: z.string().trim().min(1, 'Escreva o que é.').max(TITLE_MAX, `O título pode ter até ${TITLE_MAX} caracteres.`),
    notes: z.string().trim().max(NOTES_MAX, `As notas podem ter até ${NOTES_MAX} caracteres.`),
    list: z.enum(LISTS),
    /** Só em próximas ações. */
    context: z.enum(CONTEXTS).nullable(),
    projectId: z.uuid().nullable(),
    /** De quem ou do que o item depende. Só em "aguardando". */
    waitingFor: z.string().trim().max(120, 'Use até 120 caracteres em "Aguardando".').nullable(),
    remindAt: instant.nullable(),
    repeat: z.enum(REPEATS).nullable(),
    /** Dia escolhido para a repetição mensal; sem ele, 31 viraria 28 para sempre depois de fevereiro. */
    repeatDay: z.number().int().min(1).max(31).nullable(),
    /** Escolhida como prioridade na revisão semanal. */
    focus: z.boolean(),
    difficulty: TaskDifficultySchema,
    attribute: z.enum(ATTRIBUTES),
    completedAt: instant.nullable(),
    createdAt: instant,
    updatedAt: instant,
  })
  .refine((i) => i.list !== 'waiting' || !!i.waitingFor, 'Diga de quem ou do que você está esperando.')
  .refine((i) => i.list !== 'calendar' || i.remindAt !== null, 'Item da agenda precisa de data e hora.')
  .refine((i) => i.repeat === null || i.remindAt !== null, 'Para repetir, escolha a data do primeiro lembrete.')
  .refine((i) => (i.repeat === 'monthly') === (i.repeatDay !== null), 'Repetição mensal sem dia.')
  .refine((i) => i.projectId !== i.id, 'Um projeto não pode ser parte dele mesmo.')
export type GtdItem = z.infer<typeof GtdItemSchema>

/** O que o formulário edita; o resto é preenchido por `saveItem`. */
export type ItemDraft = Pick<
  GtdItem,
  'title' | 'notes' | 'list' | 'context' | 'projectId' | 'waitingFor' | 'remindAt' | 'repeat' | 'difficulty' | 'attribute'
>

export const EMPTY_ITEM: ItemDraft = {
  title: '',
  notes: '',
  list: 'next',
  context: null,
  projectId: null,
  waitingFor: null,
  remindAt: null,
  repeat: null,
  difficulty: 1,
  attribute: 'disciplina',
}

export const draftOf = (i: GtdItem): ItemDraft => ({
  title: i.title,
  notes: i.notes,
  list: i.list,
  context: i.context,
  projectId: i.projectId,
  waitingFor: i.waitingFor,
  remindAt: i.remindAt,
  repeat: i.repeat,
  difficulty: i.difficulty,
  attribute: i.attribute,
})

export const isOpen = (i: GtdItem) => i.completedAt === null && i.list !== 'trash'

const time = (iso: string | null) => (iso === null ? Number.POSITIVE_INFINITY : Date.parse(iso))

/** Itens abertos de uma lista: prioridades primeiro, depois por data e por ordem de chegada. */
export function openIn(items: readonly GtdItem[], list: List): GtdItem[] {
  return items
    .filter((i) => i.list === list && isOpen(i))
    .sort((a, b) => {
      if (a.focus !== b.focus) return a.focus ? -1 : 1
      const [x, y] = [time(a.remindAt), time(b.remindAt)]
      return x === y ? time(a.createdAt) - time(b.createdAt) : x - y
    })
}

/** O que ainda falta num projeto. Referências ficam ligadas a ele, mas não são trabalho pendente. */
export function openActions(items: readonly GtdItem[], projectId: string): GtdItem[] {
  return items.filter((i) => i.projectId === projectId && isOpen(i) && i.list !== 'reference')
}

/** Projeto parado: nada em próximas ações, agenda ou aguardando. */
export function isStuck(items: readonly GtdItem[], projectId: string): boolean {
  return !openActions(items, projectId).some((i) => i.list === 'next' || i.list === 'calendar' || i.list === 'waiting')
}

export interface GtdItemRow {
  id: string
  title: string
  notes: string
  list: List
  context: Context | null
  project_id: string | null
  waiting_for: string | null
  remind_at: string | null
  repeat: Repeat | null
  repeat_day: number | null
  focus: boolean
  difficulty: number
  attribute: Attribute
  completed_at: string | null
  created_at: string
  updated_at: string
}

/** Descrição da tabela do módulo. O módulo não conhece o Supabase; quem conecta é o app. */
export const gtdTable = {
  table: 'gtd_items',
  columns:
    'id, title, notes, list, context, project_id, waiting_for, remind_at, repeat, repeat_day, focus, difficulty, attribute, completed_at, created_at, updated_at',
  toRow: (i: GtdItem): GtdItemRow => ({
    id: i.id,
    title: i.title,
    notes: i.notes,
    list: i.list,
    context: i.context,
    project_id: i.projectId,
    waiting_for: i.waitingFor,
    remind_at: i.remindAt,
    repeat: i.repeat,
    repeat_day: i.repeatDay,
    focus: i.focus,
    difficulty: i.difficulty,
    attribute: i.attribute,
    completed_at: i.completedAt,
    created_at: i.createdAt,
    updated_at: i.updatedAt,
  }),
  fromRow: (r: GtdItemRow): GtdItem =>
    GtdItemSchema.parse({
      id: r.id,
      title: r.title,
      notes: r.notes,
      list: r.list,
      context: r.context,
      projectId: r.project_id,
      waitingFor: r.waiting_for,
      remindAt: r.remind_at,
      repeat: r.repeat,
      repeatDay: r.repeat_day,
      focus: r.focus,
      difficulty: r.difficulty,
      attribute: r.attribute,
      completedAt: r.completed_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
}
