import { buildSheet, scoreEvents, type LifeEvent } from '@life-rpg/core';
import {
  createEventStore,
  createSupabaseRemote,
  createSupabaseTable,
  createTableStore,
  type EventStore,
  type TableStore,
} from '@life-rpg/data';
import { checkEvent, habitsTable, type Habit } from '@life-rpg/module-habitos';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { registry } from './modules.config';

export type SyncState = 'sincronizando' | 'em dia' | 'offline';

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

export function useEvents(client: SupabaseClient, userId: string) {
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
  const habitStore: TableStore<Habit> = useMemo(
    () =>
      createTableStore({
        remote: createSupabaseTable(client, habitsTable),
        kv: localStorage,
        namespace: userId,
        table: habitsTable.table,
      }),
    [client, userId],
  );
  const [events, setEvents] = useState<LifeEvent[]>(() => store.events());
  const [habits, setHabits] = useState<Habit[]>(() => habitStore.items());
  const [pending, setPending] = useState(() => store.pendingCount() + habitStore.pendingCount());
  const [sync, setSync] = useState<SyncState>('sincronizando');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setEvents(store.events());
    setHabits(habitStore.items());
    setPending(store.pendingCount() + habitStore.pendingCount());
  }, [store, habitStore]);

  const syncNow = useCallback(async () => {
    setSync('sincronizando');
    const [result, habitResult] = await Promise.all([store.sync(), habitStore.sync()]);
    const online = result.online && habitResult.online;
    setSync(online ? 'em dia' : 'offline');
    setError(online ? (result.error ?? habitResult.error) : null);
    refresh();
  }, [store, habitStore, refresh]);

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

  const recordDemo = useCallback(
    (type: string, payload: Record<string, unknown>) =>
      record({
        id: randomUUID(),
        module: 'demo',
        type,
        occurredAt: new Date().toISOString(),
        payload,
        source: 'manual',
      }),
    [record],
  );

  const checkHabit = useCallback((habit: Habit) => record(checkEvent(habit, new Date())), [record]);

  const saveHabit = useCallback(
    async (habit: Habit) => {
      const saving = habitStore.save(habit);
      refresh(); // já está gravado neste aparelho; a tela não espera a rede
      const result = await saving;
      setSync(result.error === null ? 'em dia' : 'offline');
      refresh();
    },
    [habitStore, refresh],
  );

  const clear = useCallback(() => {
    store.clear();
    habitStore.clear();
  }, [store, habitStore]);

  const sheet = useMemo(() => buildSheet(scoreEvents(events, registry)), [events]);
  return { events, habits, sheet, pending, sync, error, recordDemo, checkHabit, saveHabit, syncNow, clear };
}
