import {
  describeProgress, draftOfDeposit, draftOfGoal, formatCents, goalsProgress, GOAL_NAME_MAX, removeDeposit, saveDeposit,
  saveGoal, SAVINGS_DAILY_CAP, SAVINGS_XP, setGoalClosed, showDay, today,
  type Deposit, type DepositChange, type DepositDraft, type Goal, type GoalDraft, type GoalProgress,
} from '@life-rpg/module-financas'
import { useState, type FormEvent } from 'react'
import type { LifeRpg } from './useLifeRpg.ts'

const PAGE = 5
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

type OnDeposit = (change: DepositChange) => void
type OnGoal = (goal: Goal) => void

/** Metas de poupança: progresso, aportes e encerramento. */
export function Savings({ life }: { life: LifeRpg }) {
  const [creating, setCreating] = useState(false)
  const all = goalsProgress(life.data.goals, life.data.deposits, new Date())
  const active = all.filter((p) => p.goal.closedAt === null)
  const closed = all.filter((p) => p.goal.closedAt !== null)
  const saveGoalItem: OnGoal = (goal) => void life.save('goals', goal)
  const applyDeposit: OnDeposit = ({ deposit, events }) => void life.commit('deposits', deposit, events)

  return (
    <section>
      <h2>Metas de poupança</h2>
      <p className="muted">Cada aporte rende {SAVINGS_XP} XP de Riqueza, até {SAVINGS_DAILY_CAP} por dia.</p>
      {creating ? <GoalForm goal={null} onSave={saveGoalItem} onClose={() => setCreating(false)} /> : (
        <div className="actions spaced">
          <button onClick={() => setCreating(true)}>Criar meta</button>
        </div>
      )}
      {active.length === 0 && !creating && <p className="muted">Nenhuma meta ativa.</p>}
      <ul className="budget">
        {active.map((p) => <GoalItem key={p.goal.id} progress={p} onGoal={saveGoalItem} onDeposit={applyDeposit} />)}
      </ul>
      {closed.length > 0 && (
        <details>
          <summary className="muted">Metas encerradas ({closed.length})</summary>
          <ul className="events">
            {closed.map(({ goal, savedCents }) => (
              <li key={goal.id}>
                <span>{goal.name} <span className="muted">· {formatCents(savedCents)} de {formatCents(goal.targetCents)}</span></span>
                <button className="link" aria-label={`Reabrir ${goal.name}`} onClick={() => saveGoalItem(setGoalClosed(goal, false, new Date()))}>
                  Reabrir
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

function GoalItem({ progress, onGoal, onDeposit }: { progress: GoalProgress; onGoal: OnGoal; onDeposit: OnDeposit }) {
  /** `goal`, `new` ou o id do aporte em edição. */
  const [editing, setEditing] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)
  const { goal, deposits, savedCents, percent, late } = progress
  const stop = () => setEditing(null)

  function close() {
    if (window.confirm(`Encerrar a meta "${goal.name}"? Os aportes e o XP ficam, e dá para reabrir.`)) {
      onGoal(setGoalClosed(goal, true, new Date()))
    }
  }

  return (
    <li>
      <div className="line">
        <span className="name">{goal.name}</span>
        <span className="muted">{formatCents(savedCents)} de {formatCents(goal.targetCents)} · {percent}%</span>
      </div>
      <div className="bar" aria-hidden="true"><div style={{ width: `${percent}%` }} /></div>
      <p className={late ? 'late' : 'muted'}>{describeProgress(progress)}</p>

      {editing === 'goal' && <GoalForm goal={goal} onSave={onGoal} onClose={stop} />}
      {editing === 'new' && <DepositForm goal={goal} deposit={null} onChange={onDeposit} onClose={stop} />}
      {editing !== 'goal' && editing !== 'new' && (
        <div className="actions spaced">
          <button aria-label={`Registrar aporte em ${goal.name}`} onClick={() => setEditing('new')}>Registrar aporte</button>
          <button className="link" aria-label={`Editar meta ${goal.name}`} onClick={() => setEditing('goal')}>Editar meta</button>
          <button className="link" aria-label={`Encerrar meta ${goal.name}`} onClick={close}>Encerrar</button>
        </div>
      )}

      {deposits.length > 0 && (
        <details>
          <summary className="muted">Aportes ({deposits.length})</summary>
          <ul className="events">
            {deposits.slice(0, shown).map((d) => editing === d.id ? (
              <li key={d.id}><DepositForm goal={goal} deposit={d} onChange={onDeposit} onClose={stop} /></li>
            ) : (
              <li key={d.id}>
                <span>{formatCents(d.amountCents)} <span className="muted">· {showDay(d.depositedOn)}</span></span>
                <button
                  className="link"
                  aria-label={`Editar aporte de ${formatCents(d.amountCents)} em ${showDay(d.depositedOn)}`}
                  onClick={() => setEditing(d.id)}
                >
                  Editar
                </button>
              </li>
            ))}
          </ul>
          {deposits.length > shown && (
            <div className="actions spaced">
              <button className="link" onClick={() => setShown(shown + 20)}>Mostrar mais ({deposits.length - shown})</button>
            </div>
          )}
        </details>
      )}
    </li>
  )
}

function GoalForm({ goal, onSave, onClose }: { goal: Goal | null; onSave: OnGoal; onClose(): void }) {
  // O id nasce com o formulário: enviar duas vezes grava a mesma meta.
  const [id] = useState(() => goal?.id ?? crypto.randomUUID())
  const [draft, setDraft] = useState<GoalDraft>(() => draftOfGoal(goal))
  const [error, setError] = useState<string | null>(null)
  const change = (part: Partial<GoalDraft>) => setDraft((d) => ({ ...d, ...part }))

  function submit(e: FormEvent) {
    e.preventDefault()
    try {
      onSave(saveGoal(draft, goal ?? { id }, new Date()))
      onClose()
    } catch (failure) {
      setError(messageOf(failure))
    }
  }

  return (
    <form className="panel" onSubmit={submit} aria-label={goal ? 'Editar meta' : 'Nova meta'}>
      <div className="fields">
        <label>
          Nome
          <input autoFocus maxLength={GOAL_NAME_MAX} placeholder="Reserva, viagem…" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
        </label>
        <label>
          Valor-alvo (R$)
          <input inputMode="decimal" placeholder="0,00" value={draft.target} onChange={(e) => change({ target: e.target.value })} />
        </label>
        <label>
          Prazo
          <input type="date" value={draft.dueOn} onChange={(e) => change({ dueOn: e.target.value })} />
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">{goal ? 'Salvar meta' : 'Criar'}</button>
        <button type="button" className="link" onClick={onClose}>Cancelar</button>
      </div>
    </form>
  )
}

interface DepositFormProps {
  goal: Goal
  deposit: Deposit | null
  onChange: OnDeposit
  onClose(): void
}

function DepositForm({ goal, deposit, onChange, onClose }: DepositFormProps) {
  // O id nasce com o formulário: enviar duas vezes grava o mesmo aporte, com um evento só.
  const [id] = useState(() => deposit?.id ?? crypto.randomUUID())
  const [draft, setDraft] = useState<DepositDraft>(() => draftOfDeposit(deposit, new Date()))
  const [error, setError] = useState<string | null>(null)
  const change = (part: Partial<DepositDraft>) => setDraft((d) => ({ ...d, ...part }))

  function submit(e: FormEvent) {
    e.preventDefault()
    try {
      onChange(saveDeposit(draft, deposit ?? { id }, goal, new Date()))
      onClose()
    } catch (failure) {
      setError(messageOf(failure))
    }
  }

  function remove() {
    if (!deposit || !window.confirm(`Excluir o aporte de ${formatCents(deposit.amountCents)}? O XP do dia será recalculado.`)) return
    onChange(removeDeposit(deposit, new Date()))
    onClose()
  }

  return (
    <form className="panel" onSubmit={submit} aria-label={deposit ? 'Editar aporte' : `Novo aporte em ${goal.name}`}>
      <div className="fields">
        <label>
          Valor (R$)
          <input autoFocus inputMode="decimal" placeholder="0,00" value={draft.amount} onChange={(e) => change({ amount: e.target.value })} />
        </label>
        <label>
          Dia
          <input type="date" max={today(new Date())} value={draft.depositedOn} onChange={(e) => change({ depositedOn: e.target.value })} />
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">{deposit ? 'Salvar aporte' : 'Registrar'}</button>
        <button type="button" className="link" onClick={onClose}>Cancelar</button>
        {deposit && <button type="button" className="link" onClick={remove}>Excluir</button>}
      </div>
    </form>
  )
}
