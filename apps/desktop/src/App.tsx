import { ATTRIBUTES, type Attribute } from '@life-rpg/core'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { Login } from './Login.tsx'
import { supabase } from './supabase.ts'
import { useEvents, useSession } from './useLifeRpg.ts'

const LABELS: Record<Attribute, string> = {
  vigor: 'Vigor',
  mente: 'Mente',
  oficio: 'Ofício',
  riqueza: 'Riqueza',
  vinculos: 'Vínculos',
  cultura: 'Cultura',
  disciplina: 'Disciplina',
}

// Ações provisórias do módulo de exemplo; saem quando `habitos`, `corpo` e `estudos` existirem.
const ACTIONS = [
  { label: 'Hábito feito', type: 'demo.habit-checked', payload: { difficulty: 2 } },
  { label: 'Treino de 50 min', type: 'demo.workout-completed', payload: { minutes: 50 } },
  { label: 'Estudo de 45 min', type: 'demo.study-session', payload: { minutes: 45 } },
] as const

const EVENT_LABELS: Record<string, string> = Object.fromEntries(ACTIONS.map((a) => [a.type, a.label]))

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
  const { events, sheet, pending, sync, error, record, syncNow, clear } = useEvents(client, session.user.id)
  const recent = events.slice(-8).reverse()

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

      <section>
        <h2>Registrar</h2>
        <div className="actions">
          {ACTIONS.map((a) => (
            <button key={a.type} onClick={() => void record(a.type, a.payload)}>{a.label}</button>
          ))}
        </div>
      </section>

      <section>
        <h2>Atributos</h2>
        <ul className="attributes">
          {ATTRIBUTES.map((a) => {
            const attr = sheet.attributes[a]
            const span = attr.xpIntoLevel + attr.xpToNext
            const pct = span === 0 ? 100 : Math.round((attr.xpIntoLevel / span) * 100)
            return (
              <li key={a}>
                <span className="name">{LABELS[a]}</span>
                <span className="lvl">Nv {attr.level}</span>
                <div className="bar" role="progressbar" aria-label={LABELS[a]} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div style={{ width: `${pct}%` }} />
                </div>
                <span className="muted xp">{attr.xpToNext > 0 ? `faltam ${attr.xpToNext} XP` : 'máximo'}</span>
              </li>
            )
          })}
        </ul>
      </section>

      <section>
        <h2>Últimos registros</h2>
        {recent.length === 0 ? (
          <p className="muted">Nada registrado ainda. Use os botões acima ou o app do celular.</p>
        ) : (
          <ul className="events">
            {recent.map((e) => (
              <li key={e.id}>
                <span>{EVENT_LABELS[e.type] ?? e.type}</span>
                <span className="muted">{new Date(e.occurredAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
