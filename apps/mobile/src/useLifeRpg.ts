import { buildSheet, effectiveEvents, scoreEvents, type LifeEvent } from '@life-rpg/core';
import {
  createEventStore,
  createSupabaseRemote,
  createSupabaseTable,
  createTableStore,
  type EventStore,
  type FlushResult,
  type TableStore,
} from '@life-rpg/data';
import { gtdTable, reviewEvent, type Change, type GtdItem } from '@life-rpg/module-gtd';
import { checkEvent, habitsTable, uncheckEvent, type Habit } from '@life-rpg/module-habitos';
import { questsTable, type QuestChange, type QuestRecord } from '@life-rpg/module-missoes';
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
  const questStore: TableStore<QuestRecord> = useMemo(
    () =>
      createTableStore({
        remote: createSupabaseTable(client, questsTable),
        kv: localStorage,
        namespace: userId,
        table: questsTable.table,
      }),
    [client, userId],
  );
  const [events, setEvents] = useState<LifeEvent[]>(() => effectiveEvents(store.events()));
  const [habits, setHabits] = useState<Habit[]>(() => habitStore.items());
  const [items, setItems] = useState<GtdItem[]>(() => gtdStore.items());
  const [quests, setQuests] = useState<QuestRecord[]>(() => questStore.items());
  const countPending = useCallback(
    () => store.pendingCount() + habitStore.pendingCount() + gtdStore.pendingCount() + questStore.pendingCount(),
    [store, habitStore, gtdStore, questStore],
  );
  const [pending, setPending] = useState(countPending);
  const [sync, setSync] = useState<SyncState>('sincronizando');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setEvents(effectiveEvents(store.events()));
    setHabits(habitStore.items());
    setItems(gtdStore.items());
    setQuests(questStore.items());
    setPending(countPending());
  }, [store, habitStore, gtdStore, questStore, countPending]);

  const syncNow = useCallback(async () => {
    setSync('sincronizando');
    const results = await Promise.all([store.sync(), habitStore.sync(), gtdStore.sync(), questStore.sync()]);
    const online = results.every((r) => r.online);
    setSync(online ? 'em dia' : 'offline');
    setError(online ? (results.find((r) => r.error !== null)?.error ?? null) : null);
    refresh();
  }, [store, habitStore, gtdStore, questStore, refresh]);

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

  const checkHabit = useCallback(
    (habit: Habit) => record(checkEvent(habit, new Date(), store.events())),
    [record, store],
  );
  const uncheckHabit = useCallback(
    async (habit: Habit) => {
      const undo = uncheckEvent(habit, new Date(), store.events());
      if (undo) await record(undo);
    },
    [record, store],
  );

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

  /** Grava o estado de um módulo junto com os eventos que a mudança gerou. */
  const commit = useCallback(
    async (save: () => Promise<FlushResult>, created: LifeEvent[]) => {
      // Esses eventos têm id derivado do fato: o que já está registrado não vai de novo.
      const known = new Set(store.events().map((e) => e.id));
      const fresh = created.filter((e) => !known.has(e.id));
      // As duas gravações locais acontecem já nestas chamadas; a tela não espera a rede.
      const saving = save();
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
    [store, refresh],
  );

  const applyGtd = useCallback(
    ({ item, events: created }: Change) => commit(() => gtdStore.save(item), created),
    [commit, gtdStore],
  );
  const applyQuest = useCallback(
    ({ quest, events: created }: QuestChange) => commit(() => questStore.save(quest), created),
    [commit, questStore],
  );

  const clear = useCallback(() => {
    store.clear();
    habitStore.clear();
    gtdStore.clear();
    questStore.clear();
  }, [store, habitStore, gtdStore, questStore]);

  const ledger = useMemo(() => scoreEvents(events, registry), [events]);
  const sheet = useMemo(() => buildSheet(ledger), [ledger]);
  return {
    events, habits, items, quests, ledger, sheet, pending, sync, error,
    recordDemo, checkHabit, uncheckHabit, saveHabit, applyGtd, applyQuest, recordReview, syncNow, clear,
  };
}
