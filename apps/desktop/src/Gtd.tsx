import { ATTRIBUTES, type Attribute, type LifeEvent } from '@life-rpg/core'
import {
  capture, complete, CONTEXT_LABELS, CONTEXTS, describeGtdEvent, DESTINATIONS, discard, draftOf, EMPTY_ITEM, isOpen,
  isOverdue, isQuietEvent, isReviewed, isStuck, LIST_LABELS, NOTES_MAX, openActions, openIn, REPEAT_LABELS, REPEATS,
  restore, REVIEW_STEPS, reviewEvent, saveItem, TASK_DIFFICULTIES, TITLE_MAX,
  type Change, type Context, type GtdItem, type ItemDraft, type List, type Repeat, type TaskDifficulty,
} from '@life-rpg/module-gtd'
import { toggleWeekly, weeklyQuest } from '@life-rpg/module-missoes'
import { useState, type FormEvent, type ReactNode } from 'react'
import { LABELS } from './labels.ts'
import { taskSource, tasksIn } from './objectiveSources.ts'
import { applyQuest } from './Quests.tsx'
import type { ModuleScreen } from './screens.ts'
import type { LifeRpg } from './useLifeRpg.ts'

const VIEWS = ['inbox', 'next', 'calendar', 'waiting', 'project', 'someday', 'reference'] as const satisfies readonly List[]
type View = (typeof VIEWS)[number] | 'review' | 'closed'

const EMPTY_TEXT: Record<(typeof VIEWS)[number], string> = {
  inbox: 'Caixa de entrada vazia.',
  next: 'Nenhuma próxima ação.',
  calendar: 'Nada na agenda.',
  waiting: 'Você não está esperando ninguém.',
  project: 'Nenhum projeto aberto.',
  someday: 'Nada guardado para algum dia.',
  reference: 'Nenhuma referência guardada.',
}

const showDate = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

interface Props {
  items: readonly GtdItem[]
  events: readonly LifeEvent[]
  /** Tarefas que estão na missão da semana. */
  priorities: ReadonlySet<string>
  onChange(change: Change): Promise<void>
  /** Lança erro se a missão da semana não puder mudar. */
  onPriority(item: GtdItem): Promise<void>
  onReview(): Promise<void>
}

export function Gtd({ items, events, priorities, onChange, onPriority, onReview }: Props) {
  const [view, setView] = useState<View>('inbox')
  const [context, setContext] = useState<Context | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const now = new Date()
  const reviewed = isReviewed(events, now)

  /** Executa uma ação do módulo; se ela for recusada, mostra o motivo. */
  function act(action: () => Change): boolean {
    try {
      void onChange(action())
      setError(null)
      return true
    } catch (e) {
      setError(messageOf(e))
      return false
    }
  }

  /** Põe ou tira a tarefa da missão da semana. */
  function prioritize(item: GtdItem) {
    try {
      void onPriority(item)
      setError(null)
    } catch (e) {
      setError(messageOf(e))
    }
  }

  function submitCapture(e: FormEvent) {
    e.preventDefault()
    if (act(() => capture(text, crypto.randomUUID(), new Date()))) setText('')
  }

  function open(next: View) {
    setView(next)
    setEditing(null)
    setError(null)
  }

  const row = (item: GtdItem) => {
    const inbox = item.list === 'inbox'
    const project = items.find((p) => p.id === item.projectId && isOpen(p))
    const actions = item.list === 'project' ? openActions(items, item.id).length : 0
    const details = [
      item.context && CONTEXT_LABELS[item.context],
      item.waitingFor && `de ${item.waitingFor}`,
      project && `projeto ${project.title}`,
      item.list === 'project' && (actions === 0 ? 'nenhum item aberto' : `${actions} ${actions === 1 ? 'item aberto' : 'itens abertos'}`),
      item.repeat && REPEAT_LABELS[item.repeat],
    ].filter(Boolean)
    return (
      <li key={item.id}>
        <div className="task">
          {inbox || item.list === 'someday' || item.list === 'reference' ? (
            <span />
          ) : (
            <button
              className="check"
              disabled={actions > 0}
              aria-label={`Concluir ${item.title}`}
              title={actions > 0 ? 'Conclua primeiro as ações do projeto' : 'Concluir'}
              onClick={() => act(() => complete(item, items, new Date()))}
            />
          )}
          <div>
            <span className="name">{item.title}</span>
            {item.notes && <p className="muted notes">{item.notes}</p>}
            <p className="muted">
              {item.remindAt && (
                <span className={isOverdue(item, now) ? 'late' : ''}>
                  {isOverdue(item, now) ? 'atrasado, ' : ''}{showDate(item.remindAt)}{details.length > 0 && ' · '}
                </span>
              )}
              {details.join(' · ')}
              {item.list === 'project' && isStuck(items, item.id) && <span className="late"> · sem próxima ação</span>}
            </p>
          </div>
          {item.list === 'next' && (
            <button
              className={`chip ${priorities.has(item.id) ? 'on' : ''}`}
              aria-pressed={priorities.has(item.id)}
              aria-label={`Missão da semana: ${item.title}`}
              title={priorities.has(item.id) ? 'Tirar da missão da semana' : 'Pôr na missão da semana'}
              onClick={() => prioritize(item)}
            >
              {priorities.has(item.id) ? '✓ Na missão' : '+ Missão'}
            </button>
          )}
          <button className="link" aria-expanded={editing === item.id} onClick={() => setEditing(editing === item.id ? null : item.id)}>
            {inbox ? 'Processar' : 'Editar'}
          </button>
        </div>
        {editing === item.id && <ItemForm item={item} items={items} onChange={onChange} onClose={() => setEditing(null)} />}
      </li>
    )
  }

  const list = (name: (typeof VIEWS)[number]) => {
    const all = openIn(items, name, priorities)
    const shown = name === 'next' && context && view === 'next' ? all.filter((i) => i.context === context) : all
    return shown.length === 0 ? (
      <p className="muted spaced">{all.length > 0 ? 'Nada neste contexto.' : EMPTY_TEXT[name]}</p>
    ) : (
      <ul className="tasks">{shown.map(row)}</ul>
    )
  }

  const tab = (id: View, label: string, count = 0) => (
    <button key={id} className={`chip ${view === id ? 'on' : ''}`} aria-pressed={view === id} onClick={() => open(id)}>
      {label}{count > 0 && ` (${count})`}
    </button>
  )

  return (
    <section>
      <h2>Tarefas</h2>
      <form className="capture" onSubmit={submitCapture}>
        <input
          value={text}
          maxLength={NOTES_MAX}
          onChange={(e) => setText(e.target.value)}
          placeholder="O que está na sua cabeça?"
          aria-label="Capturar na caixa de entrada"
        />
        <button type="submit" disabled={text.trim() === ''}>Capturar</button>
      </form>

      <nav className="actions spaced" aria-label="Listas de tarefas">
        {VIEWS.map((v) => tab(v, LIST_LABELS[v], openIn(items, v).length))}
        {tab('review', reviewed ? 'Revisão semanal ✓' : 'Revisão semanal')}
        {tab('closed', 'Encerrados')}
      </nav>

      {error && <p className="error" role="alert">{error}</p>}

      {view === 'next' && (
        <div className="actions spaced" role="group" aria-label="Filtrar por contexto">
          <button className={`chip ${context === null ? 'on' : ''}`} aria-pressed={context === null} onClick={() => setContext(null)}>Todos</button>
          {CONTEXTS.map((c) => (
            <button key={c} className={`chip ${context === c ? 'on' : ''}`} aria-pressed={context === c} onClick={() => setContext(c)}>
              {CONTEXT_LABELS[c]}
            </button>
          ))}
        </div>
      )}

      {view === 'review' ? (
        <Review reviewed={reviewed} inboxCount={openIn(items, 'inbox').length} list={list} onFinish={onReview} />
      ) : view === 'closed' ? (
        <Closed items={items} onRestore={(i) => act(() => restore(i, new Date()))} />
      ) : (
        list(view)
      )}

      {view !== 'review' && view !== 'closed' && view !== 'inbox' && (
        editing === 'new' ? (
          <ItemForm key={view} item={null} start={view} items={items} onChange={onChange} onClose={() => setEditing(null)} />
        ) : (
          <div className="actions spaced">
            <button onClick={() => setEditing('new')}>Adicionar em {LIST_LABELS[view].toLowerCase()}</button>
          </div>
        )
      )}
    </section>
  )
}

function Closed({ items, onRestore }: { items: readonly GtdItem[]; onRestore(item: GtdItem): void }) {
  const closed = items
    .filter((i) => !isOpen(i))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 30)
  if (closed.length === 0) return <p className="muted spaced">Nada concluído nem descartado ainda.</p>
  return (
    <ul className="events">
      {closed.map((i) => (
        <li key={i.id}>
          <span>{i.title} <span className="muted">{i.list === 'trash' ? 'no lixo' : `concluído em ${showDate(i.completedAt ?? i.updatedAt)}`}</span></span>
          <button className="link" onClick={() => onRestore(i)}>{i.list === 'trash' ? 'Recuperar' : 'Reabrir'}</button>
        </li>
      ))}
    </ul>
  )
}

interface ReviewProps {
  reviewed: boolean
  inboxCount: number
  list(name: 'inbox' | 'project' | 'waiting' | 'someday' | 'next'): ReactNode
  onFinish(): Promise<void>
}

function Review({ reviewed, inboxCount, list, onFinish }: ReviewProps) {
  const [index, setIndex] = useState(0)
  const step = REVIEW_STEPS[index]
  if (reviewed) return <p className="muted spaced">Revisão desta semana concluída. A próxima abre na segunda-feira.</p>
  if (!step) return null
  const last = index === REVIEW_STEPS.length - 1
  const blocked = inboxCount > 0 && (step.id === 'inbox' || last)
  return (
    <div className="spaced">
      <h3>{step.title}</h3>
      <p className="muted">Passo {index + 1} de {REVIEW_STEPS.length}. {step.hint}</p>
      {list(step.id)}
      <div className="actions spaced">
        {index > 0 && <button className="chip" onClick={() => setIndex(index - 1)}>Voltar</button>}
        <button disabled={blocked} onClick={() => (last ? void onFinish() : setIndex(index + 1))}>
          {last ? 'Concluir revisão (50 XP)' : 'Próximo passo'}
        </button>
      </div>
      {blocked && <p className="muted">Falta zerar a caixa de entrada.</p>}
    </div>
  )
}

const two = (n: number) => String(n).padStart(2, '0')
/** Formato do campo `datetime-local`, no relógio do computador. */
function toInput(iso: string | null): string {
  if (iso === null) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`
}

interface FormProps {
  item: GtdItem | null
  start?: List
  items: readonly GtdItem[]
  onChange(change: Change): Promise<void>
  onClose(): void
}

function ItemForm({ item, start = 'next', items, onChange, onClose }: FormProps) {
  const inbox = item?.list === 'inbox'
  const [draft, setDraft] = useState<ItemDraft>(() =>
    item ? { ...draftOf(item), list: inbox ? 'next' : item.list } : { ...EMPTY_ITEM, list: start },
  )
  const [error, setError] = useState<string | null>(null)
  const change = (part: Partial<ItemDraft>) => setDraft((d) => ({ ...d, ...part }))
  const { list } = draft
  const projects = openIn(items, 'project').filter((p) => p.id !== item?.id)
  const scored = list === 'next' || list === 'calendar' || list === 'waiting'

  function run(action: () => Change) {
    try {
      void onChange(action())
      onClose()
    } catch (e) {
      setError(messageOf(e))
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    run(() => saveItem(draft, item ?? { id: crypto.randomUUID() }, items, new Date()))
  }

  return (
    <form className="panel" onSubmit={submit} aria-label={item ? `${inbox ? 'Processar' : 'Editar'} ${item.title}` : 'Novo item'}>
      {inbox && (
        <div className="actions">
          <button type="button" className="chip" onClick={() => run(() => complete(item, items, new Date()))}>Leva menos de 2 minutos: já fiz</button>
          <button type="button" className="chip" onClick={() => run(() => discard(item, items, new Date()))}>Não serve: lixo</button>
        </div>
      )}
      <label>
        O que é
        <input autoFocus maxLength={TITLE_MAX} value={draft.title} onChange={(e) => change({ title: e.target.value })} />
      </label>
      <div className="actions" role="group" aria-label="Destino">
        {DESTINATIONS.map((d) => (
          <button key={d.value} type="button" className={`chip ${list === d.value ? 'on' : ''}`} aria-pressed={list === d.value} onClick={() => change({ list: d.value })}>
            {d.label}
          </button>
        ))}
      </div>
      <div className="fields">
        {list === 'next' && (
          <label>
            Contexto
            <select value={draft.context ?? ''} onChange={(e) => change({ context: (e.target.value || null) as Context | null })}>
              <option value="">Qualquer lugar</option>
              {CONTEXTS.map((c) => <option key={c} value={c}>{CONTEXT_LABELS[c]}</option>)}
            </select>
          </label>
        )}
        {list === 'waiting' && (
          <label>
            Aguardando quem ou o quê
            <input maxLength={120} value={draft.waitingFor ?? ''} onChange={(e) => change({ waitingFor: e.target.value })} />
          </label>
        )}
        {list !== 'project' && projects.length > 0 && (
          <label>
            Projeto
            <select value={draft.projectId ?? ''} onChange={(e) => change({ projectId: e.target.value || null })}>
              <option value="">Nenhum</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </label>
        )}
        <label>
          {list === 'calendar' ? 'Data e hora' : 'Lembrete no celular (opcional)'}
          <input
            type="datetime-local"
            value={toInput(draft.remindAt)}
            onChange={(e) => change(e.target.value ? { remindAt: new Date(e.target.value).toISOString() } : { remindAt: null, repeat: null })}
          />
        </label>
        {draft.remindAt !== null && list !== 'project' && (
          <label>
            Repetir
            <select value={draft.repeat ?? ''} onChange={(e) => change({ repeat: (e.target.value || null) as Repeat | null })}>
              <option value="">Não repete</option>
              {REPEATS.map((r) => <option key={r} value={r}>{REPEAT_LABELS[r]}</option>)}
            </select>
          </label>
        )}
        {scored && (
          <>
            <label>
              Dificuldade
              <select value={draft.difficulty} onChange={(e) => change({ difficulty: Number(e.target.value) as TaskDifficulty })}>
                {TASK_DIFFICULTIES.map((d) => <option key={d.value} value={d.value}>{d.label} ({10 * d.value} XP)</option>)}
              </select>
            </label>
            <label>
              Atributo
              <select value={draft.attribute} onChange={(e) => change({ attribute: e.target.value as Attribute })}>
                {ATTRIBUTES.map((a) => <option key={a} value={a}>{LABELS[a]}</option>)}
              </select>
            </label>
          </>
        )}
      </div>
      <label>
        Notas
        <textarea rows={3} maxLength={NOTES_MAX} value={draft.notes} onChange={(e) => change({ notes: e.target.value })} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">Salvar</button>
        <button type="button" className="link" onClick={onClose}>Cancelar</button>
        {item && !inbox && <button type="button" className="link" onClick={() => run(() => discard(item, items, new Date()))}>Mover para o lixo</button>}
      </div>
    </form>
  )
}

export const applyGtd = ({ commit }: LifeRpg) => ({ item, events }: Change) => commit('items', item, events)

export const gtdScreen: ModuleScreen = {
  describe: (event, { items }) => describeGtdEvent(event, items),
  isQuiet: isQuietEvent,
  Section({ life }) {
    const { items, quests } = life.data
    return (
      <Gtd
        items={items}
        events={life.events}
        priorities={tasksIn(weeklyQuest(quests, new Date()))}
        onChange={applyGtd(life)}
        onPriority={(item) => applyQuest(life)(toggleWeekly(taskSource(item), crypto.randomUUID(), quests, new Date()))}
        onReview={() => life.record(reviewEvent(new Date()))}
      />
    )
  },
}
