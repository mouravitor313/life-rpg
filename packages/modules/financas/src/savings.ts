import type { LifeEvent } from '@life-rpg/core'
import { z } from 'zod'
import { assertRecentDay, showDay, today } from './days.ts'
import { depositedEvent, depositRemovedEvent, SAVINGS_DEPOSIT } from './manifest.ts'
import { amountText, formatCents, MAX_CENTS, parseAmount } from './money.ts'

export const GOAL_NAME_MAX = 60

const timestamp = z.iso.datetime({ offset: true })
const cents = z.number().int().min(1).max(MAX_CENTS)
const day = z.iso.date('Use uma data válida, como 05/01/2027.')

/** Um "cofrinho". É encerrada, nunca apagada: os aportes apontam para ela. */
export const GoalSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, 'Dê um nome à meta.').max(GOAL_NAME_MAX, `O nome da meta pode ter até ${GOAL_NAME_MAX} caracteres.`),
  targetCents: cents,
  /** Prazo: último dia para chegar ao valor-alvo. */
  dueOn: day,
  closedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
})
export type Goal = z.infer<typeof GoalSchema>

/** Mesmas restrições de `financas_deposits`: o que passa aqui não é recusado pelo banco. */
export const DepositSchema = z.object({
  id: z.uuid(),
  /** Não muda depois de criado: o evento também o guarda, e eventos não podem ser editados. */
  goalId: z.uuid(),
  amountCents: cents,
  depositedOn: day,
  deletedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
})
export type Deposit = z.infer<typeof DepositSchema>

export interface GoalRow {
  id: string
  name: string
  target_cents: number
  due_on: string
  closed_at: string | null
  created_at: string
  updated_at: string
}

export interface DepositRow {
  id: string
  goal_id: string
  amount_cents: number
  deposited_on: string
  deleted_at: string | null
  created_at: string
  updated_at: string
}

export const goalsTable = {
  table: 'financas_goals',
  columns: 'id, name, target_cents, due_on, closed_at, created_at, updated_at',
  toRow: (g: Goal): GoalRow => ({
    id: g.id,
    name: g.name,
    target_cents: g.targetCents,
    due_on: g.dueOn,
    closed_at: g.closedAt,
    created_at: g.createdAt,
    updated_at: g.updatedAt,
  }),
  fromRow: (r: GoalRow): Goal =>
    GoalSchema.parse({
      id: r.id,
      name: r.name,
      targetCents: r.target_cents,
      dueOn: r.due_on,
      closedAt: r.closed_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
}

export const depositsTable = {
  table: 'financas_deposits',
  columns: 'id, goal_id, amount_cents, deposited_on, deleted_at, created_at, updated_at',
  toRow: (d: Deposit): DepositRow => ({
    id: d.id,
    goal_id: d.goalId,
    amount_cents: d.amountCents,
    deposited_on: d.depositedOn,
    deleted_at: d.deletedAt,
    created_at: d.createdAt,
    updated_at: d.updatedAt,
  }),
  fromRow: (r: DepositRow): Deposit =>
    DepositSchema.parse({
      id: r.id,
      goalId: r.goal_id,
      amountCents: r.amount_cents,
      depositedOn: r.deposited_on,
      deletedAt: r.deleted_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
}

/** O que o formulário da meta edita. */
export interface GoalDraft {
  name: string
  /** Como foi digitado; vira centavos ao salvar. */
  target: string
  dueOn: string
}

export const draftOfGoal = (goal: Goal | null): GoalDraft =>
  goal
    ? { name: goal.name, target: amountText(goal.targetCents), dueOn: goal.dueOn }
    : { name: '', target: '', dueOn: '' }

/** Cria ou edita uma meta. Lança erro com mensagem para a tela se algo estiver inválido. */
export function saveGoal(draft: GoalDraft, base: Goal | { id: string }, now: Date): Goal {
  const iso = now.toISOString()
  const goal = parse(GoalSchema, {
    closedAt: null,
    createdAt: iso,
    ...base,
    name: draft.name,
    targetCents: parseAmount(draft.target),
    dueOn: draft.dueOn,
    updatedAt: iso,
  })
  // Uma meta atrasada ainda pode ser renomeada sem mexer no prazo.
  const sameDue = 'dueOn' in base && base.dueOn === goal.dueOn
  if (!sameDue && goal.dueOn < today(now)) throw new Error('O prazo não pode ser no passado.')
  return goal
}

/** Encerrar só tira a meta da lista ativa: aportes, eventos e XP ficam. Dá para reabrir. */
export function setGoalClosed(goal: Goal, closed: boolean, now: Date): Goal {
  const iso = now.toISOString()
  return { ...goal, closedAt: closed ? iso : null, updatedAt: iso }
}

/** O que o formulário do aporte edita. */
export interface DepositDraft {
  amount: string
  depositedOn: string
}

export const draftOfDeposit = (deposit: Deposit | null, now: Date): DepositDraft =>
  deposit
    ? { amount: amountText(deposit.amountCents), depositedOn: deposit.depositedOn }
    : { amount: '', depositedOn: today(now) }

/** O que gravar depois de uma ação: o aporte e os seus eventos. */
export interface DepositChange {
  deposit: Deposit
  events: LifeEvent[]
}

/** Registra ou corrige um aporte. Corrigir mantém o evento e, com ele, o XP. */
export function saveDeposit(draft: DepositDraft, base: Deposit | { id: string }, goal: Goal, now: Date): DepositChange {
  if (goal.closedAt !== null) throw new Error('A meta está encerrada. Reabra-a para mexer nos aportes.')
  const amountCents = parseAmount(draft.amount)
  if (draft.depositedOn > today(now)) throw new Error('O dia do aporte não pode ser no futuro.')
  const iso = now.toISOString()
  const deposit = parse(DepositSchema, {
    goalId: goal.id,
    deletedAt: null,
    createdAt: iso,
    ...base,
    amountCents,
    depositedOn: draft.depositedOn,
    updatedAt: iso,
  })
  assertRecentDay(deposit.depositedOn)
  return { deposit, events: [depositedEvent(deposit)] }
}

/** Tira o aporte da meta e desfaz o evento dele, com o XP. A linha continua no banco. */
export function removeDeposit(deposit: Deposit, now: Date): DepositChange {
  const iso = now.toISOString()
  return {
    deposit: { ...deposit, deletedAt: iso, updatedAt: iso },
    // O aporte vai junto para o caso de o evento ainda não ter chegado a este aparelho.
    events: [depositedEvent(deposit), depositRemovedEvent(deposit, now)],
  }
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Dados inválidos.')
  return parsed.data
}

export interface GoalProgress {
  goal: Goal
  /** Aportes que valem, do mais recente para o mais antigo. */
  deposits: Deposit[]
  savedCents: number
  /** Zero quando o alvo foi atingido. */
  missingCents: number
  /** De 0 a 100; só chega a 100 com o alvo atingido. */
  percent: number
  reached: boolean
  /** O prazo passou sem chegar ao alvo. */
  late: boolean
}

/** Progresso de cada meta, calculado dos aportes: ativas primeiro, depois pelo prazo. */
export function goalsProgress(goals: readonly Goal[], deposits: readonly Deposit[], now: Date): GoalProgress[] {
  const byGoal = new Map<string, Deposit[]>()
  for (const d of deposits) {
    if (d.deletedAt === null) byGoal.set(d.goalId, [...(byGoal.get(d.goalId) ?? []), d])
  }
  return goals
    .map((goal) => {
      const own = (byGoal.get(goal.id) ?? []).sort(
        (a, b) => b.depositedOn.localeCompare(a.depositedOn) || Date.parse(b.createdAt) - Date.parse(a.createdAt),
      )
      const savedCents = own.reduce((sum, d) => sum + d.amountCents, 0)
      const reached = savedCents >= goal.targetCents
      return {
        goal,
        deposits: own,
        savedCents,
        missingCents: Math.max(0, goal.targetCents - savedCents),
        percent: Math.min(100, Math.floor((savedCents * 100) / goal.targetCents)),
        reached,
        late: !reached && goal.dueOn < today(now),
      }
    })
    .sort(
      (a, b) =>
        Number(a.goal.closedAt !== null) - Number(b.goal.closedAt !== null) ||
        a.goal.dueOn.localeCompare(b.goal.dueOn) ||
        a.goal.name.localeCompare(b.goal.name, 'pt-BR'),
    )
}

/** "Faltam R$ 400,00 até 30/06/2027". */
export function describeProgress({ goal, reached, late, missingCents }: GoalProgress): string {
  if (reached) return 'Meta alcançada'
  const missing = `Faltam ${formatCents(missingCents)}`
  return late ? `${missing}. O prazo era ${showDay(goal.dueOn)}` : `${missing} até ${showDay(goal.dueOn)}`
}

/** Texto do evento no histórico. Valor e nome vêm das tabelas, porque o evento não os guarda. */
export function describeDepositEvent(
  event: LifeEvent,
  deposits: readonly Deposit[],
  goals: readonly Goal[],
): string | null {
  if (event.type !== SAVINGS_DEPOSIT) return null
  const deposit = deposits.find((d) => d.id === event.payload['depositId'])
  if (!deposit) return 'Aporte na poupança'
  const goal = goals.find((g) => g.id === deposit.goalId)
  return `Aporte: ${formatCents(deposit.amountCents)}${goal ? ` em ${goal.name}` : ''}`
}
