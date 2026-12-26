import type { LifeEvent } from '@life-rpg/core'
import {
  DATE_LABEL_MAX, DATES_MAX, describeLast, describePersonEvent, doneToday, draftOf, EMPTY_PERSON, historyByPerson,
  HOW_MET_MAX, interact, INTERACTION_KINDS, KIND_LABELS, kindLabel, NAME_MAX, NOTES_MAX, savePerson, setArchived, showDate,
  undoInteraction,
  type HistoryEntry, type ImportantDate, type Interaction, type InteractionKind, type Person, type PersonDraft,
} from '@life-rpg/module-pessoas'
import { useState, type FormEvent } from 'react'
import type { ModuleScreen } from './screens.ts'
import type { LifeRpg } from './useLifeRpg.ts'

const showInstant = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

interface Props {
  people: readonly Person[]
  interactions: readonly Interaction[]
  events: readonly LifeEvent[]
  /** Registra a interação de hoje ou, se já houver uma igual, a desfaz. */
  onToggle(person: Person, kind: InteractionKind, done: HistoryEntry | undefined): Promise<void>
  onSave(person: Person): Promise<void>
}

export function People({ people, interactions, events, onToggle, onSave }: Props) {
  const [editing, setEditing] = useState<Person | 'new' | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const now = new Date()
  const history = historyByPerson(events, interactions)
  const active = people
    .filter((p) => p.archivedAt === null)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  const archived = people.filter((p) => p.archivedAt !== null)

  const row = (p: Person) => {
    const entries = history.get(p.id) ?? []
    const expanded = open === p.id
    return (
      <li key={p.id}>
        <div className="person">
          <div>
            <span className="name">{p.name}</span>
            <p className="muted">{describeLast(entries, now)}</p>
          </div>
          <div className="actions" role="group" aria-label={`Registrar interação com ${p.name}`}>
            {INTERACTION_KINDS.map((kind) => {
              const done = doneToday(entries, kind, now)
              return (
                <button
                  key={kind}
                  className={`chip ${done ? 'on' : ''}`}
                  aria-pressed={done !== undefined}
                  title={done ? 'Desfazer o registro de hoje' : 'Registrar hoje'}
                  onClick={() => void onToggle(p, kind, done)}
                >
                  {done && '✓ '}{KIND_LABELS[kind]}
                </button>
              )
            })}
          </div>
          <button className="link" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : p.id)}>Histórico</button>
          <button className="link" onClick={() => setEditing(p)}>Editar</button>
        </div>
        {expanded && <Details person={p} entries={entries} />}
      </li>
    )
  }

  return (
    <section>
      <h2>Pessoas</h2>
      {active.length === 0 && editing === null && <p className="muted">Ninguém cadastrado ainda. Comece por alguém importante.</p>}
      <ul className="habits">{active.map(row)}</ul>

      {editing === null ? (
        <div className="actions spaced">
          <button onClick={() => setEditing('new')}>Nova pessoa</button>
        </div>
      ) : (
        <PersonForm
          key={editing === 'new' ? 'new' : editing.id}
          person={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={onSave}
        />
      )}

      {archived.length > 0 && (
        <details>
          <summary className="muted">Arquivadas ({archived.length})</summary>
          <ul className="events">
            {archived.map((p) => (
              <li key={p.id}>
                <span>{p.name}</span>
                <button className="link" onClick={() => void onSave(setArchived(p, false, new Date()))}>Reativar</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

function Details({ person, entries }: { person: Person; entries: readonly HistoryEntry[] }) {
  return (
    <div className="spaced">
      {person.howMet && <p className="muted">Como conheci: {person.howMet}</p>}
      {person.dates.map((d, i) => <p key={i} className="muted">{d.label}: {showDate(d.date)}</p>)}
      {person.notes && <p className="muted notes">{person.notes}</p>}
      {entries.length === 0 ? (
        <p className="muted">Nenhuma interação registrada.</p>
      ) : (
        <ul className="events" aria-label={`Interações com ${person.name}`}>
          {entries.map((e) => (
            <li key={e.id}>
              <span>{kindLabel(e.kind)}</span>
              <span className="muted">{showInstant(e.occurredAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function PersonForm({ person, onClose, onSave }: { person: Person | null; onClose(): void; onSave(p: Person): Promise<void> }) {
  const [draft, setDraft] = useState<PersonDraft>(() => (person ? draftOf(person) : EMPTY_PERSON))
  const [error, setError] = useState<string | null>(null)
  const change = (part: Partial<PersonDraft>) => setDraft((d) => ({ ...d, ...part }))
  const changeDate = (index: number, part: Partial<ImportantDate>) =>
    change({ dates: draft.dates.map((d, i) => (i === index ? { ...d, ...part } : d)) })

  function submit(e: FormEvent) {
    e.preventDefault()
    try {
      void onSave(savePerson(draft, person ?? { id: crypto.randomUUID() }, new Date()))
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  function archive() {
    if (!person) return
    void onSave(setArchived(person, true, new Date()))
    onClose()
  }

  return (
    <form className="panel" onSubmit={submit} aria-label={person ? `Editar ${person.name}` : 'Nova pessoa'}>
      <label>
        Nome
        <input autoFocus maxLength={NAME_MAX} value={draft.name} onChange={(e) => change({ name: e.target.value })} />
      </label>
      <label>
        Como conheci (opcional)
        <input maxLength={HOW_MET_MAX} value={draft.howMet} onChange={(e) => change({ howMet: e.target.value })} />
      </label>
      <fieldset>
        <legend>Datas importantes</legend>
        {draft.dates.map((d, i) => (
          <div key={i} className="fields">
            <label>
              O que é
              <input maxLength={DATE_LABEL_MAX} placeholder="Aniversário" value={d.label} onChange={(e) => changeDate(i, { label: e.target.value })} />
            </label>
            <label>
              Data (o ano é opcional)
              <input maxLength={10} placeholder="DD/MM ou DD/MM/AAAA" value={d.date} onChange={(e) => changeDate(i, { date: e.target.value })} />
            </label>
            <button
              type="button"
              className="link"
              aria-label={`Remover data ${d.label || i + 1}`}
              onClick={() => change({ dates: draft.dates.filter((_, j) => j !== i) })}
            >
              Remover
            </button>
          </div>
        ))}
        {draft.dates.length < DATES_MAX && (
          <div className="actions">
            <button type="button" className="chip" onClick={() => change({ dates: [...draft.dates, { label: '', date: '' }] })}>
              Adicionar data
            </button>
          </div>
        )}
      </fieldset>
      <label>
        Notas
        <textarea rows={3} maxLength={NOTES_MAX} value={draft.notes} onChange={(e) => change({ notes: e.target.value })} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">Salvar</button>
        <button type="button" className="link" onClick={onClose}>Cancelar</button>
        {person && <button type="button" className="link" onClick={archive}>Arquivar</button>}
      </div>
    </form>
  )
}

export const personActions = ({ history, record, save, commit }: LifeRpg) => ({
  toggle: (person: Person, kind: InteractionKind, done: HistoryEntry | undefined) => {
    if (done) return record(undoInteraction(person.id, done.id, new Date()))
    const { item, events } = interact(person.id, kind, new Date(), history())
    return commit('interactions', item, events)
  },
  save: (person: Person) => save('people', person),
})

export const peopleScreen: ModuleScreen = {
  describe: (event, { people, interactions }) => describePersonEvent(event, people, interactions),
  Section({ life }) {
    const actions = personActions(life)
    return (
      <People
        people={life.data.people}
        interactions={life.data.interactions}
        events={life.events}
        onToggle={actions.toggle}
        onSave={actions.save}
      />
    )
  },
}
