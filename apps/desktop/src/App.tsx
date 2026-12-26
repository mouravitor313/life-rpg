import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useMemo } from 'react'
import { Attributes } from './Attributes.tsx'
import { Login } from './Login.tsx'
import { describeEvent, isQuiet, SCREENS } from './screens.ts'
import { supabase } from './supabase.ts'
import { useLifeRpg, useSession } from './useLifeRpg.ts'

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
  const life = useLifeRpg(client, session.user.id)
  const { events, data, ledger, sheet, pending, sync, error, syncNow, clear } = life
  const recent = events.filter((e) => !isQuiet(e)).slice(-8).reverse()
  const byId = useMemo(() => new Map(events.map((e) => [e.id, e])), [events])
  const describeById = (id: string) => {
    const event = byId.get(id)
    return event ? describeEvent(event, data) : 'Registro'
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

      {SCREENS.map(({ Section }, i) => <Section key={i} life={life} />)}

      <Attributes sheet={sheet} ledger={ledger} describe={describeById} />

      <section>
        <h2>Últimos registros</h2>
        {recent.length === 0 ? (
          <p className="muted">Nada registrado ainda. Use os botões acima ou o app do celular.</p>
        ) : (
          <ul className="events">
            {recent.map((e) => (
              <li key={e.id}>
                <span>{describeEvent(e, data)}</span>
                <span className="muted">{new Date(e.occurredAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
