import { ATTRIBUTES, type Attribute, type LifeEvent } from '@life-rpg/core'
import {
  addDays, checkEvent, checksByHabit, describeFrequency, describeStreak, DIFFICULTIES, EMPTY_DRAFT, HABIT_CHECKED,
  isDueToday, saveDraft, setArchived, streakOf, today, uncheckEvent, WEEKDAY_LABELS, weekStart,
  type Difficulty, type Frequency, type Habit, type HabitDraft,
} from '@life-rpg/module-habitos'
import { useState, type FormEvent } from 'react'
import { LABELS } from './labels.ts'
import type { ModuleScreen } from './screens.ts'
import type { LifeRpg } from './useLifeRpg.ts'

const NO_DAYS: ReadonlySet<string> = new Set()

interface Props {
  habits: readonly Habit[]
  events: readonly LifeEvent[]
  onCheck(habit: Habit): Promise<void>
  onUncheck(habit: Habit): Promise<void>
  onSave(habit: Habit): Promise<void>
}

export function Habits({ habits, events, onCheck, onUncheck, onSave }: Props) {
  const [editing, setEditing] = useState<Habit | 'new' | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const now = today(new Date())
  const checks = checksByHabit(events)
  const daysOf = (h: Habit) => checks.get(h.id) ?? NO_DAYS

  const active = habits
    .filter((h) => h.archivedAt === null)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  const due = active.filter((h) => isDueToday(h.frequency, daysOf(h), now))
  const others = active.filter((h) => !due.includes(h))
  const archived = habits.filter((h) => h.archivedAt !== null)

  const row = (h: Habit) => {
    const days = daysOf(h)
    const done = days.has(now)
    const streak = streakOf(h.frequency, days, now)
    const expanded = open === h.id
    return (
      <li key={h.id}>
        <div className="habit">
          <button
            className={`check ${done ? 'done' : ''}`}
            aria-pressed={done}
            aria-label={`${h.name}: feito hoje`}
            title={done ? 'Desfazer a marcação de hoje' : 'Marcar como feito hoje'}
            onClick={() => void (done ? onUncheck(h) : onCheck(h))}
          >
            {done ? '✓' : ''}
          </button>
          <div>
            <span className="name">{h.name}</span>
            <p className="muted">
              {describeFrequency(h.frequency)} · {LABELS[h.attribute]} · {10 * h.difficulty} XP
              {h.reminderTime && ` · lembrete ${h.reminderTime}`}
            </p>
          </div>
          <span className="streak">{describeStreak(streak)}</span>
          <button className="link" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : h.id)}>
            Histórico
          </button>
          <button className="link" onClick={() => setEditing(h)}>Editar</button>
        </div>
        {expanded && (
          <>
            <p className="muted">
              Sequência atual: {describeStreak(streak)} · recorde: {describeStreak({ ...streak, current: streak.best })}
            </p>
            <YearMap name={h.name} days={days} today={now} />
          </>
        )}
      </li>
    )
  }

  return (
    <section>
      <h2>Hábitos de hoje</h2>
      {active.length === 0 && editing === null && <p className="muted">Nenhum hábito ainda. Crie o primeiro.</p>}
      {active.length > 0 && due.length === 0 && <p className="muted">Nada previsto para hoje.</p>}
      <ul className="habits">{due.map(row)}</ul>
      {others.length > 0 && (
        <>
          <h2>Outros hábitos</h2>
          <ul className="habits">{others.map(row)}</ul>
        </>
      )}

      {editing === null ? (
        <div className="actions spaced">
          <button onClick={() => setEditing('new')}>Novo hábito</button>
        </div>
      ) : (
        <HabitForm
          key={editing === 'new' ? 'new' : editing.id}
          habit={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={onSave}
        />
      )}

      {archived.length > 0 && (
        <details>
          <summary className="muted">Arquivados ({archived.length})</summary>
          <ul className="events">
            {archived.map((h) => (
              <li key={h.id}>
                <span>{h.name}</span>
                <button className="link" onClick={() => void onSave(setArchived(h, false, new Date()))}>Reativar</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

const WEEKS = 53

/** Um quadrado por dia dos últimos 12 meses: colunas são semanas, de segunda a domingo. */
function YearMap({ name, days, today }: { name: string; days: ReadonlySet<string>; today: string }) {
  const start = addDays(weekStart(today), -7 * (WEEKS - 1))
  const cells: string[] = []
  for (let d = start; d <= today; d = addDays(d, 1)) cells.push(d)
  const total = cells.filter((d) => days.has(d)).length
  const show = (d: string) => d.split('-').reverse().join('/')

  return (
    <figure className="yearmap">
      <div className="grid" role="img" aria-label={`${name}: ${total} dias feitos desde ${show(start)}`}>
        {cells.map((d) => (
          <span key={d} className={days.has(d) ? 'done' : ''} title={`${show(d)}: ${days.has(d) ? 'feito' : 'não feito'}`} />
        ))}
      </div>
      <figcaption className="muted">{total} dias feitos, de {show(start)} até hoje</figcaption>
    </figure>
  )
}

const FREQUENCY_START: Record<Frequency['kind'], Frequency> = {
  daily: { kind: 'daily' },
  weekdays: { kind: 'weekdays', weekdays: [1, 2, 3, 4, 5] },
  weekly: { kind: 'weekly', times: 3 },
}

function HabitForm({ habit, onClose, onSave }: { habit: Habit | null; onClose(): void; onSave(h: Habit): Promise<void> }) {
  const [draft, setDraft] = useState<HabitDraft>(() =>
    habit
      ? { name: habit.name, frequency: habit.frequency, reminderTime: habit.reminderTime, difficulty: habit.difficulty, attribute: habit.attribute }
      : EMPTY_DRAFT,
  )
  const [error, setError] = useState<string | null>(null)
  const change = (part: Partial<HabitDraft>) => setDraft((d) => ({ ...d, ...part }))
  const { frequency } = draft

  function submit(e: FormEvent) {
    e.preventDefault()
    try {
      void onSave(saveDraft(draft, habit ?? { id: crypto.randomUUID() }, new Date()))
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  function archive() {
    if (!habit) return
    void onSave(setArchived(habit, true, new Date()))
    onClose()
  }

  return (
    <form className="panel" onSubmit={submit} aria-label={habit ? `Editar ${habit.name}` : 'Novo hábito'}>
      <label>
        Nome
        <input autoFocus maxLength={80} value={draft.name} onChange={(e) => change({ name: e.target.value })} />
      </label>
      <div className="fields">
        <label>
          Frequência
          <select value={frequency.kind} onChange={(e) => change({ frequency: FREQUENCY_START[e.target.value as Frequency['kind']] })}>
            <option value="daily">Todos os dias</option>
            <option value="weekdays">Dias da semana</option>
            <option value="weekly">N vezes por semana</option>
          </select>
        </label>
        {frequency.kind === 'weekly' && (
          <label>
            Vezes por semana
            <select value={frequency.times} onChange={(e) => change({ frequency: { kind: 'weekly', times: Number(e.target.value) } })}>
              {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
        )}
        <label>
          Dificuldade
          <select value={draft.difficulty} onChange={(e) => change({ difficulty: Number(e.target.value) as Difficulty })}>
            {DIFFICULTIES.map((d) => <option key={d.value} value={d.value}>{d.label} ({10 * d.value} XP)</option>)}
          </select>
        </label>
        <label>
          Atributo
          <select value={draft.attribute} onChange={(e) => change({ attribute: e.target.value as Attribute })}>
            {ATTRIBUTES.map((a) => <option key={a} value={a}>{LABELS[a]}</option>)}
          </select>
        </label>
        <label>
          Lembrete no celular (opcional)
          <input type="time" value={draft.reminderTime ?? ''} onChange={(e) => change({ reminderTime: e.target.value || null })} />
        </label>
      </div>
      {frequency.kind === 'weekdays' && (
        <div className="actions" role="group" aria-label="Dias da semana">
          {WEEKDAY_LABELS.map((label, day) => {
            const on = frequency.weekdays.includes(day)
            const weekdays = on ? frequency.weekdays.filter((d) => d !== day) : [...frequency.weekdays, day]
            return (
              <button key={label} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => change({ frequency: { kind: 'weekdays', weekdays } })}>
                {label}
              </button>
            )
          })}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">Salvar</button>
        <button type="button" className="link" onClick={onClose}>Cancelar</button>
        {habit && <button type="button" className="link" onClick={archive}>Arquivar</button>}
      </div>
    </form>
  )
}

export const habitActions = ({ history, record, save }: LifeRpg) => ({
  check: (habit: Habit) => record(checkEvent(habit, new Date(), history())),
  uncheck: async (habit: Habit) => {
    const undo = uncheckEvent(habit, new Date(), history())
    if (undo) await record(undo)
  },
  save: (habit: Habit) => save('habits', habit),
})

export const habitsScreen: ModuleScreen = {
  describe: (event, { habits }) =>
    event.type === HABIT_CHECKED
      ? (habits.find((h) => h.id === event.payload['habitId'])?.name ?? 'Hábito feito')
      : null,
  Section({ life }) {
    const actions = habitActions(life)
    return (
      <Habits
        habits={life.data.habits}
        events={life.events}
        onCheck={actions.check}
        onUncheck={actions.uncheck}
        onSave={actions.save}
      />
    )
  },
}
