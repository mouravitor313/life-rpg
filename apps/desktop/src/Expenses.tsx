import {
  ACCOUNT_MAX, activeAccounts, CATEGORIES, categoryLabel, describeBudgetEvent, describeDepositEvent, describeExpenseEvent, DESCRIPTION_MAX,
  draftOfExpense, emptyExpense, formatCents, listExpenses, monthTotal, removeExpense, renameAccount, saveExpense, setAccountArchived,
  showDay, today,
  type Account, type Expense, type ExpenseChange, type ExpenseDraft,
} from '@life-rpg/module-financas'
import { useState, type FormEvent } from 'react'
import { Budget } from './Budget.tsx'
import { Savings } from './Savings.tsx'
import type { ModuleScreen } from './screens.ts'
import type { LifeRpg } from './useLifeRpg.ts'

const PAGE = 8
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

interface Props {
  expenses: readonly Expense[]
  accounts: readonly Account[]
  onChange(change: ExpenseChange): Promise<void>
  onSaveAccount(account: Account): Promise<void>
}

export function Expenses({ expenses, accounts, onChange, onSaveAccount }: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)
  const list = listExpenses(expenses)
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'Conta não encontrada'

  const form = (expense: Expense | null) => (
    <ExpenseForm
      key={expense?.id ?? 'new'}
      expense={expense}
      expenses={expenses}
      accounts={accounts}
      onChange={onChange}
      onClose={() => setEditing(null)}
    />
  )

  return (
    <section>
      <h2>Gastos</h2>
      <p className="muted">Este mês: <strong>{formatCents(monthTotal(expenses, today(new Date())))}</strong></p>

      {editing === 'new' ? form(null) : (
        <div className="actions spaced">
          <button onClick={() => setEditing('new')}>Lançar gasto</button>
        </div>
      )}

      {list.length === 0 && editing === null && <p className="muted">Nenhum gasto lançado ainda.</p>}
      <ul className="expenses">
        {list.slice(0, shown).map((e) => (
          <li key={e.id}>
            {editing === e.id ? form(e) : (
              <div className="expense">
                <div>
                  <span className="name">{e.description || categoryLabel(e.category)}</span>
                  <p className="muted">
                    {[showDay(e.spentOn), e.description && categoryLabel(e.category), accountName(e.accountId)].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <span className="amount">{formatCents(e.amountCents)}</span>
                <button
                  className="link"
                  aria-label={`Editar gasto de ${formatCents(e.amountCents)} em ${showDay(e.spentOn)}`}
                  onClick={() => setEditing(e.id)}
                >
                  Editar
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {list.length > shown && (
        <div className="actions spaced">
          <button className="link" onClick={() => setShown(shown + 20)}>Mostrar mais ({list.length - shown})</button>
        </div>
      )}

      {accounts.length > 0 && (
        <details>
          <summary className="muted">Contas ({activeAccounts(accounts).length})</summary>
          <Accounts accounts={accounts} onSave={onSaveAccount} />
        </details>
      )}
    </section>
  )
}

interface FormProps {
  expense: Expense | null
  expenses: readonly Expense[]
  accounts: readonly Account[]
  onChange(change: ExpenseChange): Promise<void>
  onClose(): void
}

function ExpenseForm({ expense, expenses, accounts, onChange, onClose }: FormProps) {
  // O id nasce com o formulário: enviar duas vezes grava o mesmo gasto.
  const [id] = useState(() => expense?.id ?? crypto.randomUUID())
  const [draft, setDraft] = useState<ExpenseDraft>(() =>
    expense
      ? draftOfExpense(expense, crypto.randomUUID())
      : emptyExpense(crypto.randomUUID(), expenses, accounts, new Date()),
  )
  const [error, setError] = useState<string | null>(null)
  const change = (part: Partial<ExpenseDraft>) => setDraft((d) => ({ ...d, ...part }))
  const options = activeAccounts(accounts)
  const current = accounts.find((a) => a.id === draft.accountId)
  if (current && !options.includes(current)) options.push(current)
  const knownCategory = CATEGORIES.some((c) => c.id === draft.category)

  function submit(e: FormEvent) {
    e.preventDefault()
    try {
      void onChange(saveExpense(draft, expense ?? { id }, accounts, new Date()))
      onClose()
    } catch (failure) {
      setError(messageOf(failure))
    }
  }

  function remove() {
    if (!expense || !window.confirm(`Excluir o gasto de ${formatCents(expense.amountCents)}?`)) return
    void onChange(removeExpense(expense, new Date()))
    onClose()
  }

  return (
    <form className="panel" onSubmit={submit} aria-label={expense ? 'Editar gasto' : 'Novo gasto'}>
      <div className="fields">
        <label>
          Valor (R$)
          <input autoFocus inputMode="decimal" placeholder="0,00" value={draft.amount} onChange={(e) => change({ amount: e.target.value })} />
        </label>
        <label>
          Categoria
          <select value={draft.category ?? ''} onChange={(e) => change({ category: e.target.value || null })}>
            <option value="">Escolha</option>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            {draft.category !== null && !knownCategory && <option value={draft.category}>{draft.category}</option>}
          </select>
        </label>
        <label>
          Conta
          <select value={draft.accountId ?? ''} onChange={(e) => change({ accountId: e.target.value || null })}>
            {options.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            <option value="">Nova conta…</option>
          </select>
        </label>
        {draft.accountId === null && (
          <label>
            Nome da nova conta
            <input
              maxLength={ACCOUNT_MAX}
              placeholder="Banco, cartão, carteira…"
              value={draft.newAccount.name}
              onChange={(e) => change({ newAccount: { ...draft.newAccount, name: e.target.value } })}
            />
          </label>
        )}
        <label>
          Dia
          <input type="date" max={today(new Date())} value={draft.spentOn} onChange={(e) => change({ spentOn: e.target.value })} />
        </label>
      </div>
      <label>
        Descrição (opcional)
        <input maxLength={DESCRIPTION_MAX} value={draft.description} onChange={(e) => change({ description: e.target.value })} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">{expense ? 'Salvar' : 'Lançar'}</button>
        <button type="button" className="link" onClick={onClose}>Cancelar</button>
        {expense && <button type="button" className="link" onClick={remove}>Excluir</button>}
      </div>
    </form>
  )
}

function Accounts({ accounts, onSave }: { accounts: readonly Account[]; onSave(account: Account): Promise<void> }) {
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  function rename(e: FormEvent, account: Account) {
    e.preventDefault()
    try {
      void onSave(renameAccount(account, renaming?.name ?? '', accounts, new Date()))
      setRenaming(null)
      setError(null)
    } catch (failure) {
      setError(messageOf(failure))
    }
  }

  return (
    <>
      <ul className="events">
        {activeAccounts(accounts).map((a) => (
          <li key={a.id}>
            {renaming?.id === a.id ? (
              <form className="capture" onSubmit={(e) => rename(e, a)}>
                <input
                  autoFocus
                  aria-label={`Novo nome de ${a.name}`}
                  maxLength={ACCOUNT_MAX}
                  value={renaming.name}
                  onChange={(e) => setRenaming({ id: a.id, name: e.target.value })}
                />
                <button type="submit">Salvar</button>
              </form>
            ) : (
              <>
                <span>{a.name}</span>
                <span className="actions">
                  <button className="link" aria-label={`Renomear ${a.name}`} onClick={() => setRenaming({ id: a.id, name: a.name })}>Renomear</button>
                  <button className="link" aria-label={`Arquivar ${a.name}`} onClick={() => void onSave(setAccountArchived(a, true, new Date()))}>Arquivar</button>
                </span>
              </>
            )}
          </li>
        ))}
        {accounts.filter((a) => a.archivedAt !== null).map((a) => (
          <li key={a.id}>
            <span className="muted">{a.name} (arquivada)</span>
            <button className="link" aria-label={`Reativar ${a.name}`} onClick={() => void onSave(setAccountArchived(a, false, new Date()))}>Reativar</button>
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}

const applyExpense = ({ commit, save }: LifeRpg) => async ({ account, expense, events }: ExpenseChange) => {
  await Promise.all([account && save('accounts', account), commit('expenses', expense, events)])
}

export const expensesScreen: ModuleScreen = {
  describe: (event, { expenses, deposits, goals }) =>
    describeExpenseEvent(event, expenses) ?? describeBudgetEvent(event) ?? describeDepositEvent(event, deposits, goals),
  Section: ({ life }) => (
    <>
      <Expenses
        expenses={life.data.expenses}
        accounts={life.data.accounts}
        onChange={applyExpense(life)}
        onSaveAccount={(account) => life.save('accounts', account)}
      />
      <Budget life={life} />
      <Savings life={life} />
    </>
  ),
}
