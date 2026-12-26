import { buildSheet, effectiveEvents, scoreEvents, type LifeEvent } from '@life-rpg/core';
import {
  commitChange,
  createEventStore,
  createSupabaseRemote,
  createSupabaseTable,
  createTableGroup,
  type EventStore,
  type ItemOf,
  type TableData,
} from '@life-rpg/data';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { registry, tables } from './modules.config';

export type SyncState = 'sincronizando' | 'em dia' | 'offline';
export type Tables = typeof tables;
/** Itens de cada tabela ligada, pelo nome dado em `modules.config.ts`. */
export type LifeData = TableData<Tables>;
/** O que toda tela de módulo recebe. */
export type LifeRpg = ReturnType<typeof useLifeRpg>;

export function useSession(client: SupabaseClient) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void client.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, [client]);

  return { session, ready };
}

export function useLifeRpg(client: SupabaseClient, userId: string) {
  const store: EventStore = useMemo(
    () =>
      createEventStore({
        remote: createSupabaseRemote(client),
        kv: localStorage,
        registry,
        namespace: userId,
      }),
    [client, userId],
  );
  const group = useMemo(
    () =>
      createTableGroup(tables, {
        remote: (spec) => createSupabaseTable(client, spec),
        kv: localStorage,
        namespace: userId,
      }),
    [client, userId],
  );
  const [events, setEvents] = useState<LifeEvent[]>(() => effectiveEvents(store.events()));
  const [data, setData] = useState<LifeData>(() => group.items());
  const countPending = useCallback(() => store.pendingCount() + group.pendingCount(), [store, group]);
  const [pending, setPending] = useState(countPending);
  const [sync, setSync] = useState<SyncState>('sincronizando');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setEvents(effectiveEvents(store.events()));
    setData(group.items());
    setPending(countPending());
  }, [store, group, countPending]);

  const syncNow = useCallback(async () => {
    setSync('sincronizando');
    const [synced, others] = await Promise.all([store.sync(), group.sync()]);
    const results = [synced, ...others];
    const online = results.every((r) => r.online);
    setSync(online ? 'em dia' : 'offline');
    setError(online ? (results.find((r) => r.error !== null)?.error ?? null) : null);
    refresh();
  }, [store, group, refresh]);

  // Sincroniza ao abrir e sempre que o app volta para o primeiro plano.
  useEffect(() => {
    void syncNow();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncNow();
    });
    return () => sub.remove();
  }, [syncNow]);

  const record = useCallback(
    async (event: LifeEvent) => {
      try {
        const result = await store.record(event);
        setSync(result.error === null ? 'em dia' : 'offline');
        setError(result.ledgerError);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
      refresh();
    },
    [store, refresh],
  );

  /** Histórico completo, com os eventos desfeitos; `events` traz só os que valem. */
  const history = useCallback(() => store.events(), [store]);

  /** Grava só o estado de um módulo, sem eventos. */
  const save = useCallback(
    async <K extends keyof Tables>(table: K, item: ItemOf<Tables[K]>) => {
      const saving = group.save(table, item);
      refresh(); // já está gravado neste aparelho; a tela não espera a rede
      const result = await saving;
      setSync(result.error === null ? 'em dia' : 'offline');
      refresh();
    },
    [group, refresh],
  );

  /** Grava o estado de um módulo junto com os eventos que a mudança gerou. */
  const commit = useCallback(
    async <K extends keyof Tables>(table: K, item: ItemOf<Tables[K]>, created: readonly LifeEvent[]) => {
      const committing = commitChange(store, () => group.save(table, item), created);
      refresh(); // já está gravado neste aparelho; a tela não espera a rede
      try {
        const [saved, recorded] = await committing;
        setSync(saved.error === null && (recorded?.error ?? null) === null ? 'em dia' : 'offline');
        setError(recorded?.ledgerError ?? null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
      refresh();
    },
    [store, group, refresh],
  );

  const clear = useCallback(() => {
    store.clear();
    group.clear();
  }, [store, group]);

  const ledger = useMemo(() => scoreEvents(events, registry), [events]);
  const sheet = useMemo(() => buildSheet(ledger), [ledger]);
  return { events, data, ledger, sheet, pending, sync, error, history, record, save, commit, syncNow, clear };
}
