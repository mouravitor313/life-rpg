import { buildSheet, scoreEvents, type LifeEvent } from '@life-rpg/core';
import {
  createEventStore,
  createSupabaseRemote,
  createSupabaseTable,
  createTableStore,
  type EventStore,
  type TableStore,
} from '@life-rpg/data';
import { gtdTable, reviewEvent, type Change, type GtdItem } from '@life-rpg/module-gtd';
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
  const gtdStore: TableStore<GtdItem> = useMemo(
    () =>
      createTableStore({
        remote: createSupabaseTable(client, gtdTable),
        kv: localStorage,
        namespace: userId,
        table: gtdTable.table,
      }),
    [client, userId],
  );
  const [events, setEvents] = useState<LifeEvent[]>(() => store.events());
  const [habits, setHabits] = useState<Habit[]>(() => habitStore.items());
  const [items, setItems] = useState<GtdItem[]>(() => gtdStore.items());
  const countPending = useCallback(
    () => store.pendingCount() + habitStore.pendingCount() + gtdStore.pendingCount(),
    [store, habitStore, gtdStore],
  );
  const [pending, setPending] = useState(countPending);
  const [sync, setSync] = useState<SyncState>('sincronizando');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setEvents(store.events());
    setHabits(habitStore.items());
    setItems(gtdStore.items());
    setPending(countPending());
  }, [store, habitStore, gtdStore, countPending]);

  const syncNow = useCallback(async () => {
    setSync('sincronizando');
    const [result, habitResult, gtdResult] = await Promise.all([store.sync(), habitStore.sync(), gtdStore.sync()]);
    const online = result.online && habitResult.online && gtdResult.online;
    setSync(online ? 'em dia' : 'offline');
    setError(online ? (result.error ?? habitResult.error ?? gtdResult.error) : null);
    refresh();
  }, [store, habitStore, gtdStore, refresh]);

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

  const recordReview = useCallback(() => record(reviewEvent(new Date())), [record]);

  const applyGtd = useCallback(
    async ({ item, events: created }: Change) => {
      // Eventos do GTD têm id derivado do fato: o que já está registrado não vai de novo.
      const known = new Set(store.events().map((e) => e.id));
      const fresh = created.filter((e) => !known.has(e.id));
      // As duas gravações locais acontecem já nestas chamadas; a tela não espera a rede.
      const saving = gtdStore.save(item);
      const recording = fresh.length > 0 ? store.record(...fresh) : null;
      refresh();
      try {
        const [saved, recorded] = await Promise.all([saving, recording]);
        setSync(saved.error === null && (recorded?.error ?? null) === null ? 'em dia' : 'offline');
        setError(recorded?.ledgerError ?? null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
      refresh();
    },
    [store, gtdStore, refresh],
  );

  const clear = useCallback(() => {
    store.clear();
    habitStore.clear();
    gtdStore.clear();
  }, [store, habitStore, gtdStore]);

  const sheet = useMemo(() => buildSheet(scoreEvents(events, registry)), [events]);
  return {
    events, habits, items, sheet, pending, sync, error,
    recordDemo, checkHabit, saveHabit, applyGtd, recordReview, syncNow, clear,
  };
}
