import { ATTRIBUTES, type Attribute, type LifeEvent, type QuestKind } from '@life-rpg/core'
import type { Habit } from '@life-rpg/module-habitos'
import {
  abandonQuest, closedQuests, completeQuest, dayOf, describeQuestEvent, draftOfQuest, emptyObjective, emptyQuest,
  isQuietQuestEvent, KIND_LABELS, lastDay, MANUAL_KINDS, openQuests, parentOptions, pickSource, saveQuest, showDay, sourceKey,
  TARGET_MAX, TITLE_MAX, toggleObjective, viewQuest,
  type ObjectiveDraft, type ObjectiveSource, type QuestChange, type QuestDraft, type QuestRecord, type QuestView,
} from '@life-rpg/module-missoes'
import { useState, type FormEvent } from 'react'
import { LABELS } from './labels.ts'
import { objectiveSources } from './objectiveSources.ts'
import type { ModuleScreen } from './screens.ts'
import type { LifeRpg } from './useLifeRpg.ts'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

interface Props {
  quests: readonly QuestRecord[]
  habits: readonly Habit[]
  events: readonly LifeEvent[]
  onChange(change: QuestChange): Promise<void>
}

export function Quests({ quests, habits, events, onChange }: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const now = new Date()
  const views = quests.map((q) => viewQuest(q, quests, events, now))
  const open = openQuests(views)
  const closed = closedQuests(views)
  const sources = objectiveSources(habits)

  /** Executa uma ação do módulo; se ela for recusada, mostra o motivo. */
  function act(action: () => QuestChange) {
    try {
      void onChange(action())
      setError(null)
    } catch (e) {
      setError(messageOf(e))
    }
  }

  const form = (quest: QuestRecord | null) => (
    <QuestForm
      key={quest?.id ?? 'new'}
      quest={quest}
      quests={quests}
      sources={sources}
      onChange={onChange}
      onClose={() => setEditing(null)}
    />
  )

  const card = (view: QuestView) => {
    const { quest, status, steps, reward } = view
    if (editing === quest.id) return <li key={quest.id}>{form(quest)}</li>
    const parent = quests.find((q) => q.id === quest.parentId)
    const totalSteps = steps.done + steps.open
    return (
      <li key={quest.id} className={`quest ${status}`}>
        <h3>{quest.title}</h3>
        <p className="muted">
          {[
            KIND_LABELS[quest.kind],
            LABELS[quest.attribute],
            `${reward} XP`,
            parent && `etapa de ${parent.title}`,
            Date.parse(quest.startsAt) > now.getTime() && `começa em ${showDay(dayOf(quest.startsAt))}`,
            quest.endsAt && `até ${showDay(lastDay(quest.endsAt))}`,
          ].filter(Boolean).join(' · ')}
        </p>
        <ul>
          {quest.objectives.map((o, i) => {
            const progress = view.objectives[i]
            const done = progress?.done ?? false
            return (
              <li key={o.id} className={`objective ${done ? 'done' : ''}`}>
                {o.eventType === null ? (
                  <button
                    className={`check ${done ? 'done' : ''}`}
                    aria-pressed={done}
                    aria-label={`${o.title}: ${done ? 'desmarcar' : 'marcar como feito'}`}
                    onClick={() => act(() => toggleObjective(view, o.id, new Date()))}
                  >
                    {done ? '✓' : ''}
                  </button>
                ) : (
                  <span className="mark" aria-hidden="true">{done ? '✓' : '·'}</span>
                )}
                <span>{o.title}{o.optional && <span className="muted"> (opcional)</span>}</span>
                {o.eventType !== null && <span className="count">{progress?.current ?? 0}/{o.target}</span>}
              </li>
            )
          })}
        </ul>
        {totalSteps > 0 && <p className="muted">Etapas concluídas: {steps.done} de {totalSteps}</p>}
        <div className="actions spaced">
          {status === 'ready' && (
            <button onClick={() => act(() => completeQuest(view, new Date()))}>Concluir missão ({reward} XP)</button>
          )}
          <button className="link" onClick={() => setEditing(quest.id)}>Editar</button>
          {status === 'active' && (
            <button className="link" onClick={() => act(() => abandonQuest(view, new Date()))}>Abandonar</button>
          )}
        </div>
      </li>
    )
  }

  return (
    <section>
      <h2>Missões</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {open.length === 0 && editing === null && <p className="muted">Nenhuma missão em andamento.</p>}
      <ul className="quests">{open.map(card)}</ul>

      {editing === 'new' ? form(null) : (
        <div className="actions spaced">
          <button onClick={() => setEditing('new')}>Nova missão</button>
        </div>
      )}

      {closed.length > 0 && (
        <details>
          <summary className="muted">Encerradas ({closed.length})</summary>
          <ul className="events">
            {closed.map(({ quest, status }) => (
              <li key={quest.id}>
                {editing === quest.id ? form(quest) : (
                  <>
                    <span>
                      {quest.title}{' '}
                      <span className="muted">
                        {status === 'done'
                          ? `concluída em ${showDay(dayOf(quest.completedAt ?? quest.updatedAt))}`
                          : `encerrada em ${showDay(lastDay(quest.endsAt ?? quest.updatedAt))}, sem concluir`}
                      </span>
                    </span>
                    {status === 'ended' && <button className="link" onClick={() => setEditing(quest.id)}>Retomar</button>}
                  </>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

interface FormProps {
  quest: QuestRecord | null
  quests: readonly QuestRecord[]
  sources: readonly ObjectiveSource[]
  onChange(change: QuestChange): Promise<void>
  onClose(): void
}

function QuestForm({ quest, quests, sources, onChange, onClose }: FormProps) {
  const [draft, setDraft] = useState<QuestDraft>(() =>
    quest ? draftOfQuest(quest) : emptyQuest(crypto.randomUUID(), new Date()),
  )
  const [error, setError] = useState<string | null>(null)
  const change = (part: Partial<QuestDraft>) => setDraft((d) => ({ ...d, ...part }))
  const changeObjective = (id: string, edit: (o: ObjectiveDraft) => ObjectiveDraft) =>
    setDraft((d) => ({ ...d, objectives: d.objectives.map((o) => (o.id === id ? edit(o) : o)) }))
  const parents = parentOptions(quests, quest?.id ?? null, new Date())
  const currentParent = quests.find((q) => q.id === draft.parentId)
  if (currentParent && !parents.includes(currentParent)) parents.push(currentParent)
  const kinds: QuestKind[] = [...MANUAL_KINDS]
  if (!kinds.includes(draft.kind)) kinds.push(draft.kind)

  function submit(e: FormEvent) {
    e.preventDefault()
    try {
      void onChange(saveQuest(draft, quest ?? { id: crypto.randomUUID() }, quests, new Date()))
      onClose()
    } catch (failure) {
      setError(messageOf(failure))
    }
  }

  return (
    <form className="panel" onSubmit={submit} aria-label={quest ? `Editar ${quest.title}` : 'Nova missão'}>
      <label>
        Missão
        <input autoFocus maxLength={TITLE_MAX} value={draft.title} onChange={(e) => change({ title: e.target.value })} />
      </label>
      <div className="fields">
        <label>
          Tipo
          <select value={draft.kind} onChange={(e) => change({ kind: e.target.value as QuestKind })}>
            {kinds.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
          </select>
        </label>
        <label>
          Atributo
          <select value={draft.attribute} onChange={(e) => change({ attribute: e.target.value as Attribute })}>
            {ATTRIBUTES.map((a) => <option key={a} value={a}>{LABELS[a]}</option>)}
          </select>
        </label>
        {draft.kind !== 'principal' && parents.length > 0 && (
          <label>
            Etapa de
            <select value={draft.parentId ?? ''} onChange={(e) => change({ parentId: e.target.value || null })}>
              <option value="">Nenhuma</option>
              {parents.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </label>
        )}
        <label>
          Conta a partir de
          <input type="date" value={draft.startDay} onChange={(e) => change({ startDay: e.target.value })} />
        </label>
        <label>
          Prazo (opcional)
          <input type="date" value={draft.endDay ?? ''} onChange={(e) => change({ endDay: e.target.value || null })} />
        </label>
      </div>

      {draft.objectives.map((o, i) => {
        const key = sourceKey(o)
        return (
          <fieldset key={o.id}>
            <legend>Objetivo {i + 1}</legend>
            <div className="fields">
              <label>
                Como avança
                <select value={key} onChange={(e) => changeObjective(o.id, (old) => pickSource(old, e.target.value, sources))}>
                  <option value="">Marcado à mão</option>
                  {sources.map((s) => <option key={sourceKey(s)} value={sourceKey(s)}>{s.label}</option>)}
                  {key !== '' && !sources.some((s) => sourceKey(s) === key) && <option value={key}>Fonte atual</option>}
                </select>
              </label>
              {o.eventType !== null && (
                <label>
                  Quantas vezes
                  <input
                    type="number"
                    min={1}
                    max={TARGET_MAX}
                    value={o.target || ''}
                    onChange={(e) => changeObjective(o.id, (old) => ({ ...old, target: Number(e.target.value) }))}
                  />
                </label>
              )}
            </div>
            <label>
              Título do objetivo
              <input maxLength={TITLE_MAX} value={o.title} onChange={(e) => changeObjective(o.id, (old) => ({ ...old, title: e.target.value }))} />
            </label>
            <div className="actions">
              <label className="inline">
                <input type="checkbox" checked={o.optional} onChange={(e) => changeObjective(o.id, (old) => ({ ...old, optional: e.target.checked }))} />
                Opcional (rende bônus)
              </label>
              {draft.objectives.length > 1 && (
                <button type="button" className="link" onClick={() => change({ objectives: draft.objectives.filter((x) => x.id !== o.id) })}>
                  Remover objetivo {i + 1}
                </button>
              )}
            </div>
          </fieldset>
        )
      })}
      <div className="actions">
        <button type="button" className="chip" onClick={() => change({ objectives: [...draft.objectives, emptyObjective(crypto.randomUUID())] })}>
          Adicionar objetivo
        </button>
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">Salvar</button>
        <button type="button" className="link" onClick={onClose}>Cancelar</button>
      </div>
    </form>
  )
}

export const applyQuest = ({ commit }: LifeRpg) => ({ quest, events }: QuestChange) => commit('quests', quest, events)

export const questsScreen: ModuleScreen = {
  describe: (event, { quests }) => describeQuestEvent(event, quests),
  isQuiet: isQuietQuestEvent,
  Section: ({ life }) => (
    <Quests quests={life.data.quests} habits={life.data.habits} events={life.events} onChange={applyQuest(life)} />
  ),
}
