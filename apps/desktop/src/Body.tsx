import type { LifeEvent } from '@life-rpg/core'
import {
  bodyDay, bodySettingsTable, CHART_RANGES, corpo, describeRevisions, describeSteps, describeWeight, draftOfSteps, draftOfWeight, formatKg,
  formatSteps, kgText, listSteps, listWeights, relativeDay, removeSteps, removeWeight, saveSteps, saveWeight, saveWeightGoal, settingsToEdit,
  showBodyDay, STEPS_DAILY, stepsChart, WALK_COMPLETED, weightChart, WEIGHT_LOGGED,
  type ChartRange, type LiveSteps, type LiveWeight, type StepsDay,
} from '@life-rpg/module-corpo'
import { createSupabaseTable } from '@life-rpg/data'
import { useState, type FormEvent, type ReactNode } from 'react'
import { StepsPlot, WeightPlot } from './BodyCharts.tsx'
import type { ModuleScreen } from './screens.ts'
import { supabase } from './supabase.ts'
import { useSession, type LifeRpg } from './useLifeRpg.ts'

const PAGE = 5
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

type Editing = 'new-weight' | 'new-steps' | 'goal' | (string & {})

interface FormProps {
  life: LifeRpg
  ownerId: string
  onClose(): void
}

/** Lido na hora de gravar: o histórico precisa ser o completo e o mais recente. */
const contextOf = (life: LifeRpg, ownerId: string) => ({
  ownerId,
  since: life.data.bodySettings[0]?.healthConnectSince ?? null,
  now: new Date(),
  history: life.history(),
})

function Body({ life, ownerId }: { life: LifeRpg; ownerId: string }) {
  const { weights, steps, bodySettings } = life.data
  const [range, setRange] = useState<ChartRange>(30)
  const [editing, setEditing] = useState<Editing | null>(null)
  const now = new Date()
  const weightList = listWeights(weights)
  const stepsList = listSteps(steps)
  const goalKg = bodySettings[0]?.weightGoalKg ?? null
  const form = { life, ownerId, onClose: () => setEditing(null) }

  return (
    <section>
      <h2>Corpo</h2>
      <Latest weight={weightList[0]} steps={stepsList[0]} now={now} />

      <div className="actions spaced">
        <button onClick={() => setEditing('new-weight')}>Registrar peso</button>
        <button onClick={() => setEditing('new-steps')}>Registrar passos</button>
        <button className="chip" onClick={() => setEditing('goal')}>{goalKg === null ? 'Definir meta de peso' : `Meta: ${formatKg(goalKg)}`}</button>
      </div>
      {editing === 'new-weight' && <WeightForm {...form} record={null} />}
      {editing === 'new-steps' && <StepsForm {...form} record={null} />}
      {editing === 'goal' && <GoalForm {...form} />}

      <div className="actions spaced" role="group" aria-label="Período dos gráficos">
        {CHART_RANGES.map((days) => (
          <button key={days} className={range === days ? 'chip on' : 'chip'} aria-pressed={range === days} onClick={() => setRange(days)}>
            {days} dias
          </button>
        ))}
      </div>
      <WeightPlot chart={weightChart(weights, goalKg, range, now)} goalKg={goalKg} />
      <StepsPlot chart={stepsChart(steps, range, now)} />

      <History title={`Pesagens (${weightList.length})`} items={weightList}>
        {(w) => editing === w.id ? <WeightForm {...form} record={w} /> : (
          <Measure
            value={formatKg(w.kg)}
            detail={describeWeight(w)}
            revisions={describeRevisions(w)}
            editLabel={`Corrigir pesagem de ${describeWeight(w)}`}
            onEdit={() => setEditing(w.id)}
          />
        )}
      </History>
      <History title={`Passos por dia (${stepsList.length})`} items={stepsList.map((s) => ({ ...s, id: s.record.id }))}>
        {({ day, record, replaced }) => editing === record.id ? <StepsForm {...form} record={record} /> : (
          <Measure
            value={`${showBodyDay(day)}: ${formatSteps(record.count)}`}
            detail={describeSteps(record)}
            note={replaced && `Vale no lugar do total do Health Connect (${formatSteps(replaced.count)}).`}
            revisions={describeRevisions(record)}
            editLabel={`Corrigir passos de ${showBodyDay(day)}`}
            onEdit={() => setEditing(record.id)}
          />
        )}
      </History>
    </section>
  )
}

function Latest({ weight, steps, now }: { weight: LiveWeight | undefined; steps: StepsDay | undefined; now: Date }) {
  const stepsDay = steps && (relativeDay(steps.day, now) ?? `em ${showBodyDay(steps.day)}`)
  return (
    <div className="tiles">
      <div className="panel">
        <span className="muted">Última pesagem</span>
        <strong>{weight ? formatKg(weight.kg) : '—'}</strong>
        <span className="muted">{weight ? describeWeight(weight) : 'Nenhuma pesagem registrada.'}</span>
      </div>
      <div className="panel">
        <span className="muted">Passos {stepsDay ?? 'por dia'}</span>
        <strong>{steps ? formatSteps(steps.record.count) : '—'}</strong>
        <span className="muted">{steps ? describeSteps(steps.record) : 'Nenhum total registrado.'}</span>
      </div>
    </div>
  )
}

function History<T extends { id: string }>({ title, items, children }: { title: string; items: readonly T[]; children(item: T): ReactNode }) {
  const [shown, setShown] = useState(PAGE)
  if (items.length === 0) return null
  return (
    <details>
      <summary className="muted">{title}</summary>
      <ul className="measures">{items.slice(0, shown).map((item) => <li key={item.id}>{children(item)}</li>)}</ul>
      {items.length > shown && (
        <div className="actions spaced">
          <button className="link" onClick={() => setShown(shown + 20)}>Mostrar mais ({items.length - shown})</button>
        </div>
      )}
    </details>
  )
}

interface MeasureProps {
  value: string
  detail: string
  note?: string | null
  revisions: readonly string[]
  editLabel: string
  onEdit(): void
}

function Measure({ value, detail, note, revisions, editLabel, onEdit }: MeasureProps) {
  return (
    <div className="measure">
      <div>
        <span className="name">{value}</span>
        <p className="muted">{detail}</p>
        {note && <p className="muted">{note}</p>}
        {revisions.map((text, i) => <p key={i} className="muted">Valor anterior: {text}</p>)}
      </div>
      <button className="link" aria-label={editLabel} onClick={onEdit}>Corrigir</button>
    </div>
  )
}

interface ShellProps {
  title: string
  submitLabel: string
  onSubmit(): void | Promise<void>
  onClose(): void
  onRemove?: (() => void) | undefined
  children: ReactNode
}

/** Moldura dos formulários: mostra o erro e só fecha quando deu para gravar. */
function FormShell({ title, submitLabel, onSubmit, onClose, onRemove, children }: ShellProps) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function attempt(action: () => void | Promise<void>) {
    setBusy(true)
    try {
      await action()
      onClose()
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }
  return (
    <form className="panel" aria-label={title} onSubmit={(e: FormEvent) => { e.preventDefault(); void attempt(onSubmit) }}>
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={busy}>{submitLabel}</button>
        <button type="button" className="link" disabled={busy} onClick={onClose}>Cancelar</button>
        {onRemove && (
          <button type="button" className="link" onClick={() => { if (window.confirm('Excluir este registro? Os valores dele, inclusive os anteriores, são apagados.')) void attempt(onRemove) }}>
            Excluir
          </button>
        )}
      </div>
    </form>
  )
}

const today = () => bodyDay(new Date().toISOString())

function WeightForm({ life, ownerId, onClose, record }: FormProps & { record: LiveWeight | null }) {
  // O id nasce com o formulário: enviar duas vezes grava a mesma pesagem.
  const [id] = useState(() => record?.id ?? crypto.randomUUID())
  const [draft, setDraft] = useState(() => draftOfWeight(record, new Date()))
  const change = (part: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...part }))
  return (
    <FormShell
      title={record ? 'Corrigir pesagem' : 'Nova pesagem'}
      submitLabel={record ? 'Salvar correção' : 'Registrar'}
      onClose={onClose}
      onSubmit={() => {
        const saved = saveWeight(draft, id, life.data.weights, contextOf(life, ownerId))
        void life.commit('weights', saved.record, saved.events)
      }}
      onRemove={record ? () => {
        const removed = removeWeight(record, contextOf(life, ownerId))
        void life.commit('weights', removed.record, removed.events)
      } : undefined}
    >
      <p className="muted">{record ? 'O valor atual fica guardado como anterior.' : 'Fica marcado como registro manual.'}</p>
      <div className="fields">
        <label>
          Peso (kg)
          <input autoFocus inputMode="decimal" placeholder="0,0" value={draft.kg} onChange={(e) => change({ kg: e.target.value })} />
        </label>
        <label>
          Dia
          <input type="date" max={today()} value={draft.day} onChange={(e) => change({ day: e.target.value })} />
        </label>
        <label>
          Hora
          <input type="time" value={draft.time} onChange={(e) => change({ time: e.target.value })} />
        </label>
      </div>
    </FormShell>
  )
}

function StepsForm({ life, ownerId, onClose, record }: FormProps & { record: LiveSteps | null }) {
  const [draft, setDraft] = useState(() => draftOfSteps(record, new Date()))
  return (
    <FormShell
      title={record ? 'Corrigir passos' : 'Total de passos do dia'}
      submitLabel={record ? 'Salvar correção' : 'Registrar'}
      onClose={onClose}
      onSubmit={() => {
        const saved = saveSteps(draft, record, life.data.steps, contextOf(life, ownerId))
        void life.commit('steps', saved.record, saved.events)
      }}
      onRemove={record ? () => {
        const removed = removeSteps(record, life.data.steps, contextOf(life, ownerId))
        void life.commit('steps', removed.record, removed.events)
      } : undefined}
    >
      <p className="muted">
        {record
          ? `Total de ${showBodyDay(record.day)}. O valor atual fica guardado como anterior.`
          : 'O total manual vale no lugar do importado naquele dia; os dois não são somados.'}
      </p>
      <div className="fields">
        <label>
          Total de passos
          <input autoFocus inputMode="numeric" placeholder="0" value={draft.count} onChange={(e) => setDraft((d) => ({ ...d, count: e.target.value }))} />
        </label>
        {!record && (
          <label>
            Dia
            <input type="date" max={today()} value={draft.day} onChange={(e) => setDraft((d) => ({ ...d, day: e.target.value }))} />
          </label>
        )}
      </div>
    </FormShell>
  )
}

function GoalForm({ life, ownerId, onClose }: FormProps) {
  const settings = life.data.bodySettings[0]
  const [text, setText] = useState(() => (settings?.weightGoalKg == null ? '' : kgText(settings.weightGoalKg)))
  return (
    <FormShell
      title="Meta de peso"
      submitLabel="Salvar meta"
      onClose={onClose}
      onSubmit={async () => {
        const current = await settingsToEdit(settings, () => createSupabaseTable(supabase!, bodySettingsTable).list())
        void life.save('bodySettings', saveWeightGoal(text, current, { ownerId, now: new Date() }))
      }}
    >
      <p className="muted">É só uma linha no gráfico: não gera XP. Deixe vazio para tirar.</p>
      <label>
        Meta (kg)
        <input autoFocus inputMode="decimal" placeholder="Sem meta" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
    </FormShell>
  )
}

function describeBodyEvent({ module, type, payload }: LifeEvent): string | null {
  if (module !== corpo.id) return null
  if (type === WEIGHT_LOGGED) return 'Pesagem registrada'
  if (type === WALK_COMPLETED) return 'Caminhada'
  if (type === STEPS_DAILY) return `Marco de ${formatSteps(Number(payload['milestone']))} em ${showBodyDay(String(payload['day']))}`
  return null
}

export const bodyScreen: ModuleScreen = {
  describe: describeBodyEvent,
  Section({ life }) {
    const { session } = useSession(supabase!)
    return session && <Body life={life} ownerId={session.user.id} />
  },
}
