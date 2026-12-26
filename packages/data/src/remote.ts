import type { EventSource, LifeEvent } from '@life-rpg/core'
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

/** Acesso à tabela `events`. O RLS garante que só as linhas do usuário logado voltam. */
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
  }
}
