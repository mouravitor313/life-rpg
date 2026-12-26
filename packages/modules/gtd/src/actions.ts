import { DEFAULT_TIME_ZONE, localDay, type LifeEvent } from '@life-rpg/core'
import {
  EMPTY_ITEM, GtdItemSchema, NOTES_MAX, openActions, openIn, TITLE_MAX, type GtdItem, type ItemDraft,
} from './item.ts'
import {
  gtdEvent, INBOX_CAPTURED, INBOX_PROCESSED, INBOX_ZERO, PROJECT_COMPLETED, TASK_COMPLETED, type TaskCompleted,
} from './manifest.ts'
import { nextOccurrence } from './reminders.ts'

/** Resultado de uma ação: o item a gravar e os eventos que ela gerou. Quem grava é o app. */
export interface Change {
  item: GtdItem
  events: LifeEvent[]
}

function build(input: unknown): GtdItem {
  const parsed = GtdItemSchema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Item inválido.')
  return parsed.data
}

/** Texto livre para a caixa de entrada. A primeira linha é o título; o que sobra vai para as notas. */
export function capture(text: string, id: string, now: Date): Change {
  const clean = text.trim()
  const firstLine = clean.split('\n', 1)[0]?.trim() ?? ''
  const fits = firstLine.length <= TITLE_MAX
  const iso = now.toISOString()
  const item = build({
    ...EMPTY_ITEM,
    id,
    title: fits ? firstLine : `${firstLine.slice(0, TITLE_MAX - 1)}…`,
    notes: (fits ? clean.slice(firstLine.length) : clean).trim().slice(0, NOTES_MAX),
    list: 'inbox',
    repeatDay: null,
    focus: false,
    completedAt: null,
    createdAt: iso,
    updatedAt: iso,
  })
  return { item, events: [gtdEvent(INBOX_CAPTURED, id, { itemId: id }, now)] }
}

/** Eventos de um item que saiu da caixa de entrada. */
function leftInbox(before: GtdItem, to: GtdItem['list'] | 'done', items: readonly GtdItem[], now: Date): LifeEvent[] {
  if (before.list !== 'inbox' || to === 'inbox') return []
  const events = [gtdEvent(INBOX_PROCESSED, before.id, { itemId: before.id, to }, now)]
  if (openIn(items, 'inbox').every((i) => i.id === before.id)) {
    const day = localDay(now.toISOString(), DEFAULT_TIME_ZONE)
    events.push(gtdEvent(INBOX_ZERO, day, { day }, now))
  }
  return events
}

/** Cria, edita ou processa um item. Campos que não valem na lista escolhida são limpos. */
export function saveItem(draft: ItemDraft, base: GtdItem | { id: string }, items: readonly GtdItem[], now: Date): Change {
  const before = 'list' in base ? base : null
  if (before?.list === 'project' && draft.list !== 'project' && openActions(items, before.id).length > 0) {
    throw new Error('Este projeto ainda tem ações abertas; conclua ou mova antes de mudar o tipo.')
  }
  const { list } = draft
  const repeat = list === 'project' ? null : draft.repeat
  const instant = (iso: string | null) => (iso === null ? null : Date.parse(iso))
  const sameRule = before?.repeat === 'monthly' && instant(before.remindAt) === instant(draft.remindAt)
  const item = build({
    focus: false,
    completedAt: null,
    createdAt: now.toISOString(),
    ...base,
    ...draft,
    context: list === 'next' ? draft.context : null,
    waitingFor: list === 'waiting' ? draft.waitingFor?.trim() || null : null,
    projectId: list === 'project' ? null : draft.projectId,
    repeat,
    repeatDay:
      repeat !== 'monthly' || draft.remindAt === null
        ? null
        : sameRule ? before.repeatDay : new Date(draft.remindAt).getDate(),
    ...(list === 'next' ? {} : { focus: false }),
    updatedAt: now.toISOString(),
  })
  return { item, events: before ? leftInbox(before, list, items, now) : [] }
}

/**
 * Conclui. Item que se repete continua aberto, no próximo horário. Item ainda na caixa de
 * entrada é o "menos de dois minutos: faça agora".
 */
export function complete(item: GtdItem, items: readonly GtdItem[], now: Date): Change {
  const iso = now.toISOString()
  if (item.list === 'project') {
    const left = openActions(items, item.id).length
    if (left > 0) throw new Error(`O projeto ainda tem ${left} ${left === 1 ? 'item aberto' : 'itens abertos'}.`)
    return {
      item: { ...item, completedAt: iso, updatedAt: iso },
      events: [gtdEvent(PROJECT_COMPLETED, item.id, { itemId: item.id }, now)],
    }
  }

  const payload: TaskCompleted = { itemId: item.id, difficulty: item.difficulty, attribute: item.attribute }
  const occurrence = item.repeat === null ? '' : new Date(item.remindAt ?? 0).toISOString()
  const events = [
    ...leftInbox(item, 'done', items, now),
    gtdEvent(TASK_COMPLETED, `${item.id}|${occurrence}`, payload, now),
  ]
  const next = nextOccurrence(item, now)
  return {
    item: next === null
      ? { ...item, list: item.list === 'inbox' ? 'next' : item.list, focus: false, completedAt: iso, updatedAt: iso }
      : { ...item, remindAt: next, updatedAt: iso },
    events,
  }
}

export function discard(item: GtdItem, items: readonly GtdItem[], now: Date): Change {
  if (item.list === 'project' && openActions(items, item.id).length > 0) {
    throw new Error('Este projeto ainda tem ações abertas; conclua ou descarte as ações antes.')
  }
  return {
    item: { ...item, list: 'trash', focus: false, updatedAt: now.toISOString() },
    events: leftInbox(item, 'trash', items, now),
  }
}

/** Reabre o concluído no mesmo lugar; o que estava no lixo volta para a caixa de entrada. O XP ganho fica. */
export function restore(item: GtdItem, now: Date): Change {
  const list = item.list === 'trash' ? 'inbox' : item.list
  return { item: { ...item, list, completedAt: null, updatedAt: now.toISOString() }, events: [] }
}

export function toggleFocus(item: GtdItem, now: Date): Change {
  return { item: { ...item, focus: item.list === 'next' && !item.focus, updatedAt: now.toISOString() }, events: [] }
}
