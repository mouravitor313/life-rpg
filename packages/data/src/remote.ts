import type { Attribute, EventSource, LifeEvent, XpEntry } from '@life-rpg/core'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { EventRemote } from './store.ts'

interface EventRow {
  id: string
  module: string
  type: string
  occurred_at: string
  payload: Record<string, unknown>
  source: EventSource
}

interface LedgerRow {
  event_id: string
  rule: string
  attribute: Attribute
  amount: number
  occurred_at: string
}

const LEDGER_COLUMNS = 'event_id, rule, attribute, amount, occurred_at'
/** Ids por DELETE: eles vão na URL, que tem limite de tamanho. */
const DELETE_CHUNK = 100

const COLUMNS = 'id, module, type, occurred_at, payload, source'
const PAGE = 1000

const toEvent = (row: EventRow): LifeEvent => ({
  id: row.id,
  module: row.module,
  type: row.type,
  // O Postgres devolve `+00:00`; normaliza para o mesmo formato que o cliente gera.
  occurredAt: new Date(row.occurred_at).toISOString(),
  payload: row.payload,
  source: row.source,
})

const toRow = (event: LifeEvent): EventRow => ({
  id: event.id,
  module: event.module,
  type: event.type,
  occurred_at: event.occurredAt,
  payload: event.payload,
  source: event.source,
})

const toEntry = (row: LedgerRow): XpEntry => ({
  eventId: row.event_id,
  rule: row.rule,
  attribute: row.attribute,
  amount: row.amount,
  occurredAt: new Date(row.occurred_at).toISOString(),
})

const toLedgerRow = (entry: XpEntry): LedgerRow => ({
  event_id: entry.eventId,
  rule: entry.rule,
  attribute: entry.attribute,
  amount: entry.amount,
  occurred_at: entry.occurredAt,
})

/** Acesso às tabelas `events` e `xp_ledger`. O RLS garante que só as linhas do usuário logado voltam. */
export function createSupabaseRemote(client: SupabaseClient): EventRemote {
  return {
    async list() {
      const all: LifeEvent[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await client
          .from('events')
          .select(COLUMNS)
          .order('occurred_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1)
        if (error) throw new Error(error.message)
        const rows = (data ?? []) as EventRow[]
        all.push(...rows.map(toEvent))
        if (rows.length < PAGE) return all
      }
    },

    async push(events) {
      if (events.length === 0) return
      // Id repetido é ignorado: reenviar a fila nunca duplica nem falha.
      const { error } = await client
        .from('events')
        .upsert(events.map(toRow), { onConflict: 'id', ignoreDuplicates: true })
      if (error) throw new Error(error.message)
    },

    async listLedger() {
      const all: XpEntry[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await client
          .from('xp_ledger')
          .select(LEDGER_COLUMNS)
          .order('event_id', { ascending: true })
          .order('rule', { ascending: true })
          .range(from, from + PAGE - 1)
        if (error) throw new Error(error.message)
        const rows = (data ?? []) as LedgerRow[]
        all.push(...rows.map(toEntry))
        if (rows.length < PAGE) return all
      }
    },

    async upsertLedger(entries) {
      for (let i = 0; i < entries.length; i += PAGE) {
        const { error } = await client
          .from('xp_ledger')
          .upsert(entries.slice(i, i + PAGE).map(toLedgerRow), { onConflict: 'event_id,rule' })
        if (error) throw new Error(error.message)
      }
    },

    async removeLedger(entries) {
      const byRule = new Map<string, string[]>()
      for (const e of entries) byRule.set(e.rule, [...(byRule.get(e.rule) ?? []), e.eventId])
      for (const [rule, ids] of byRule) {
        for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
          const { error } = await client
            .from('xp_ledger')
            .delete()
            .eq('rule', rule)
            .in('event_id', ids.slice(i, i + DELETE_CHUNK))
          if (error) throw new Error(error.message)
        }
      }
    },
  }
}
