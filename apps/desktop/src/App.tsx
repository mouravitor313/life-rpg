import { type LifeEvent } from '@life-rpg/core'
import { describeGtdEvent, isQuietEvent, type GtdItem } from '@life-rpg/module-gtd'
import { HABIT_CHECKED, type Habit } from '@life-rpg/module-habitos'
import { describeQuestEvent, isQuietQuestEvent, toggleWeekly, weeklyQuest, type QuestRecord } from '@life-rpg/module-missoes'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useMemo } from 'react'
import { Attributes } from './Attributes.tsx'
import { Gtd } from './Gtd.tsx'
import { Habits } from './Habits.tsx'
import { Login } from './Login.tsx'
import { taskSource, tasksIn } from './objectiveSources.ts'
import { Quests } from './Quests.tsx'
import { supabase } from './supabase.ts'
import { useEvents, useSession } from './useLifeRpg.ts'

// Ações provisórias do módulo de exemplo; saem quando `corpo` e `estudos` existirem.
const ACTIONS = [
  { label: 'Treino de 50 min', type: 'demo.workout-completed', payload: { minutes: 50 } },
  { label: 'Estudo de 45 min', type: 'demo.study-session', payload: { minutes: 45 } },
] as const

const EVENT_LABELS: Record<string, string> = {
  ...Object.fromEntries(ACTIONS.map((a) => [a.type, a.label])),
  'demo.habit-checked': 'Hábito feito',
}

function eventLabel(
  event: LifeEvent,
  habits: readonly Habit[],
  items: readonly GtdItem[],
  quests: readonly QuestRecord[],
): string {
  if (event.type === HABIT_CHECKED) {
    return habits.find((h) => h.id === event.payload['habitId'])?.name ?? 'Hábito feito'
  }
  return describeGtdEvent(event, items) ?? describeQuestEvent(event, quests) ?? EVENT_LABELS[event.type] ?? event.type
}

export function App() {
  if (!supabase) {
    return (
      <main className="login">
        <h1>life-rpg</h1>
        <p className="error" role="alert">
          Falta configurar o banco: copie <code>.env.example</code> para <code>.env.local</code> em apps/desktop.
        </p>
      </main>
    )
  }
  return <Gate client={supabase} />
}

function Gate({ client }: { client: SupabaseClient }) {
  const { session, ready } = useSession(client)
  if (!ready) return <main className="login"><p className="muted">Carregando…</p></main>
  if (!session) return <Login client={client} />
  return <Dashboard client={client} session={session} />
}

function Dashboard({ client, session }: { client: SupabaseClient; session: Session }) {
  const {
    events, habits, items, quests, ledger, sheet, pending, sync, error,
    recordDemo, checkHabit, uncheckHabit, saveHabit, applyGtd, applyQuest, recordReview, syncNow, clear,
  } = useEvents(client, session.user.id)
  const recent = events.filter((e) => !isQuietEvent(e) && !isQuietQuestEvent(e)).slice(-8).reverse()
  const byId = useMemo(() => new Map(events.map((e) => [e.id, e])), [events])
  const describeEvent = (id: string) => {
    const event = byId.get(id)
    return event ? eventLabel(event, habits, items, quests) : 'Registro'
  }

  async function signOut() {
    if (pending > 0 && !window.confirm(`Há ${pending} registro(s) ainda não enviados. Sair apaga esses registros. Sair mesmo assim?`)) return
    clear()
    await client.auth.signOut()
  }

  return (
    <main>
      <header>
        <div>
          <h1>life-rpg</h1>
          <p className="muted">
            <span className={`dot ${sync === 'em dia' ? 'ok' : sync === 'offline' ? 'off' : ''}`} />
            {sync === 'offline' ? 'Sem conexão: mostrando o que está salvo aqui' : sync === 'em dia' ? 'Em dia' : 'Sincronizando…'}
            {pending > 0 && ` · ${pending} a enviar`}
            {' · '}
            <button className="link" onClick={() => void syncNow()}>Sincronizar</button>
            {' · '}
            <button className="link" onClick={() => void signOut()}>Sair</button>
          </p>
        </div>
        <div className="level">
          <span className="muted">Nível</span>
          <strong>{sheet.level}</strong>
          <span className="muted">{sheet.totalXp} XP</span>
        </div>
      </header>

      {error && <p className="error" role="alert">{error}</p>}

      <Quests quests={quests} habits={habits} events={events} onChange={applyQuest} />

      <Habits habits={habits} events={events} onCheck={checkHabit} onUncheck={uncheckHabit} onSave={saveHabit} />

      <Gtd
        items={items}
        events={events}
        priorities={tasksIn(weeklyQuest(quests, new Date()))}
        onChange={applyGtd}
        onPriority={(item) => applyQuest(toggleWeekly(taskSource(item), crypto.randomUUID(), quests, new Date()))}
        onReview={recordReview}
      />

      <section>
        <h2>Registrar</h2>
        <div className="actions">
          {ACTIONS.map((a) => (
            <button key={a.type} onClick={() => void recordDemo(a.type, a.payload)}>{a.label}</button>
          ))}
        </div>
      </section>

      <Attributes sheet={sheet} ledger={ledger} describe={describeEvent} />

      <section>
        <h2>Últimos registros</h2>
        {recent.length === 0 ? (
          <p className="muted">Nada registrado ainda. Use os botões acima ou o app do celular.</p>
        ) : (
          <ul className="events">
            {recent.map((e) => (
              <li key={e.id}>
                <span>{eventLabel(e, habits, items, quests)}</span>
                <span className="muted">{new Date(e.occurredAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
