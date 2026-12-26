import {
  barPercent, budgetMonths, categoryLabel, closeMonth, describeResult, draftOfLimits, formatCents, monthLabel,
  resultXp, saveLimits,
  type BudgetLine, type BudgetMonth, type LimitsDraft,
} from '@life-rpg/module-financas'
import { useState, type FormEvent } from 'react'
import type { LifeRpg } from './useLifeRpg.ts'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Orçamento do mês: limites por categoria, barras e fechamento. */
export function Budget({ life }: { life: LifeRpg }) {
  const { expenses, budgets } = life.data
  // Nulo = mês atual, para a tela virar o mês sozinha se ficar aberta.
  const [chosen, setChosen] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const months = budgetMonths({ expenses, budgets, events: life.events }, new Date())
  const index = months.findIndex((m) => m.month === chosen)
  const at = index < 0 ? months.length - 1 : index
  const view = months[at]!
  const isCurrent = at === months.length - 1
  const waiting = months.filter((m) => m !== view && (m.status === 'ready' || m.status === 'changed'))

  function show(month: BudgetMonth | undefined) {
    setChosen(month === undefined || month === months.at(-1) ? null : month.month)
    setEditing(false)
    setError(null)
  }

  async function close() {
    try {
      setError(null)
      // Histórico lido na hora do toque: um segundo toque já encontra o mês fechado.
      const events = closeMonth(view.month, { expenses, budgets, events: life.history() }, new Date())
      for (const event of events) await life.record(event)
    } catch (e) {
      setError(messageOf(e))
    }
  }

  return (
    <section>
      <h2>Orçamento</h2>
      <div className="month">
        <button className="link" disabled={at === 0} onClick={() => show(months[at - 1])}>Mês anterior</button>
        <strong aria-live="polite">{monthLabel(view.month)}</strong>
        <button className="link" disabled={isCurrent} onClick={() => show(months[at + 1])}>Próximo mês</button>
      </div>
      <p className="muted">Gasto no mês: <strong>{formatCents(view.spentCents)}</strong></p>

      {waiting.map((m) => (
        <p key={m.month} className="muted">
          {m.status === 'ready'
            ? `O orçamento de ${monthLabel(m.month)} pode ser fechado. `
            : `Os gastos de ${monthLabel(m.month)} mudaram depois do fechamento. `}
          <button className="link" onClick={() => show(m)}>Ver {monthLabel(m.month)}</button>
        </p>
      ))}

      <Closing view={view} onClose={close} />
      {error && <p className="error" role="alert">{error}</p>}

      {isCurrent && editing ? (
        <LimitsForm life={life} onClose={() => setEditing(false)} />
      ) : (
        <>
          {view.result.budgeted === 0 && <p className="muted">Nenhuma categoria com limite neste mês.</p>}
          <ul className="budget">{view.lines.map((l) => <Line key={l.category} line={l} />)}</ul>
          {isCurrent && (
            <div className="actions spaced">
              <button onClick={() => setEditing(true)}>{view.result.budgeted === 0 ? 'Definir limites' : 'Editar limites'}</button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function Line({ line }: { line: BudgetLine }) {
  const { spentCents, limitCents } = line
  const label = categoryLabel(line.category)
  if (limitCents === null) {
    return (
      <li>
        <div className="line"><span className="name">{label}</span><span className="muted">{formatCents(spentCents)} · sem limite</span></div>
      </li>
    )
  }
  const over = spentCents > limitCents
  return (
    <li>
      <div className="line">
        <span className="name">{label}</span>
        <span className="muted">{formatCents(spentCents)} de {formatCents(limitCents)}</span>
      </div>
      <div className={over ? 'bar over' : 'bar'} aria-hidden="true"><div style={{ width: `${barPercent(line)}%` }} /></div>
      <p className={over ? 'late' : 'muted'}>
        {over ? `Passou ${formatCents(spentCents - limitCents)} do limite` : `Resta ${formatCents(limitCents - spentCents)}`}
      </p>
    </li>
  )
}

function Closing({ view, onClose }: { view: BudgetMonth; onClose(): Promise<void> }) {
  const { status, result, closed } = view
  if (status === 'current' || status === 'unbudgeted') return null
  if (status === 'closed') return <p className="muted">Mês fechado: {describeResult(closed ?? result)}.</p>
  const xp = resultXp(result)
  return (
    <div className="panel">
      {closed && <p>Os gastos mudaram depois do fechamento. Resultado registrado: {describeResult(closed)}.</p>}
      <p>
        {closed ? 'Resultado agora: ' : ''}{describeResult(result)}.{' '}
        {xp > 0 ? `Rende ${xp} XP de Riqueza.` : 'Não rende XP: só um mês com todas dentro do limite rende.'}
      </p>
      <div className="actions">
        <button onClick={() => void onClose()}>{closed ? 'Refazer fechamento' : `Fechar ${monthLabel(view.month)}`}</button>
      </div>
    </div>
  )
}

function LimitsForm({ life, onClose }: { life: LifeRpg; onClose(): void }) {
  const [draft, setDraft] = useState<LimitsDraft>(() => draftOfLimits(life.data.budgets, new Date()))
  const [error, setError] = useState<string | null>(null)

  function submit(e: FormEvent) {
    e.preventDefault()
    try {
      for (const budget of saveLimits(draft, life.data.budgets, new Date())) void life.save('budgets', budget)
      onClose()
    } catch (failure) {
      setError(messageOf(failure))
    }
  }

  return (
    <form className="panel" onSubmit={submit} aria-label="Limites por categoria">
      <p className="muted">Limite por mês, em reais. Vale deste mês em diante; deixe vazio para não ter limite.</p>
      <div className="fields">
        {Object.entries(draft).map(([category, text]) => (
          <label key={category}>
            {categoryLabel(category)}
            <input
              inputMode="decimal"
              placeholder="Sem limite"
              value={text}
              onChange={(e) => setDraft((d) => ({ ...d, [category]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">Salvar limites</button>
        <button type="button" className="link" onClick={onClose}>Cancelar</button>
      </div>
    </form>
  )
}
