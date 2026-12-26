import type { LifeEvent } from '@life-rpg/core'
import type { ModuleScreen } from './screens.ts'

// Ações provisórias do módulo de exemplo; saem quando `corpo` e `estudos` existirem.
const ACTIONS = [
  { label: 'Treino de 50 min', type: 'demo.workout-completed', payload: { minutes: 50 } },
  { label: 'Estudo de 45 min', type: 'demo.study-session', payload: { minutes: 45 } },
] as const

const EVENT_LABELS: Record<string, string> = {
  ...Object.fromEntries(ACTIONS.map((a) => [a.type, a.label])),
  'demo.habit-checked': 'Hábito feito',
}

function demoEvent({ type, payload }: (typeof ACTIONS)[number]): LifeEvent {
  return { id: crypto.randomUUID(), module: 'demo', type, occurredAt: new Date().toISOString(), payload, source: 'manual' }
}

export const demoScreen: ModuleScreen = {
  describe: (event) => EVENT_LABELS[event.type] ?? null,
  Section: ({ life }) => (
    <section>
      <h2>Registrar</h2>
      <div className="actions">
        {ACTIONS.map((a) => (
          <button key={a.type} onClick={() => void life.record(demoEvent(a))}>{a.label}</button>
        ))}
      </div>
    </section>
  ),
}
