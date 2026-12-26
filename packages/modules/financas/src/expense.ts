import { z } from 'zod'
import { MAX_CENTS } from './money.ts'

/** Lista fixa por enquanto. O id vai para o banco: mude o rótulo à vontade, mas nunca o id. */
export const CATEGORIES = [
  { id: 'mercado', label: 'Mercado' },
  { id: 'restaurante', label: 'Restaurante' },
  { id: 'transporte', label: 'Transporte' },
  { id: 'moradia', label: 'Moradia' },
  { id: 'saude', label: 'Saúde' },
  { id: 'educacao', label: 'Educação' },
  { id: 'lazer', label: 'Lazer' },
  { id: 'compras', label: 'Compras' },
  { id: 'assinaturas', label: 'Assinaturas' },
  { id: 'outros', label: 'Outros' },
] as const

export const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id

export const ACCOUNT_MAX = 40
export const DESCRIPTION_MAX = 120

const timestamp = z.iso.datetime({ offset: true })

/** De onde o dinheiro saiu: banco, cartão, carteira. É arquivada, nunca apagada: gastos apontam para ela. */
export const AccountSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, 'Dê um nome à conta.').max(ACCOUNT_MAX, `O nome da conta pode ter até ${ACCOUNT_MAX} caracteres.`),
  archivedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
})
export type Account = z.infer<typeof AccountSchema>

/** Mesmas restrições de `financas_expenses`: o que passa aqui não é recusado pelo banco. */
export const ExpenseSchema = z.object({
  id: z.uuid(),
  /** Centavos inteiros. Nunca reais com vírgula. */
  amountCents: z.number().int().min(1).max(MAX_CENTS),
  /** Não se limita a `CATEGORIES`: um app desatualizado ainda lê uma categoria criada depois dele. */
  category: z.string().regex(/^[a-z0-9-]{1,40}$/, 'Escolha a categoria.'),
  accountId: z.uuid('Escolha a conta.'),
  description: z.string().trim().max(DESCRIPTION_MAX, `A descrição pode ter até ${DESCRIPTION_MAX} caracteres.`),
  spentOn: z.iso.date('Use uma data válida, como 05/01/2027.'),
  deletedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
})
export type Expense = z.infer<typeof ExpenseSchema>

export interface AccountRow {
  id: string
  name: string
  archived_at: string | null
  created_at: string
  updated_at: string
}

export interface ExpenseRow {
  id: string
  amount_cents: number
  category: string
  account_id: string
  description: string
  spent_on: string
  deleted_at: string | null
  created_at: string
  updated_at: string
}

/** Descrição das tabelas do módulo. Quem as conecta ao Supabase é o app. */
export const accountsTable = {
  table: 'financas_accounts',
  columns: 'id, name, archived_at, created_at, updated_at',
  toRow: (a: Account): AccountRow => ({
    id: a.id,
    name: a.name,
    archived_at: a.archivedAt,
    created_at: a.createdAt,
    updated_at: a.updatedAt,
  }),
  fromRow: (r: AccountRow): Account =>
    AccountSchema.parse({
      id: r.id,
      name: r.name,
      archivedAt: r.archived_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
}

export const expensesTable = {
  table: 'financas_expenses',
  columns: 'id, amount_cents, category, account_id, description, spent_on, deleted_at, created_at, updated_at',
  toRow: (e: Expense): ExpenseRow => ({
    id: e.id,
    amount_cents: e.amountCents,
    category: e.category,
    account_id: e.accountId,
    description: e.description,
    spent_on: e.spentOn,
    deleted_at: e.deletedAt,
    created_at: e.createdAt,
    updated_at: e.updatedAt,
  }),
  fromRow: (r: ExpenseRow): Expense =>
    ExpenseSchema.parse({
      id: r.id,
      amountCents: r.amount_cents,
      category: r.category,
      accountId: r.account_id,
      description: r.description,
      spentOn: r.spent_on,
      deletedAt: r.deleted_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
}
