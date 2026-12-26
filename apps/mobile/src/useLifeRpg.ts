import { buildSheet, scoreEvents, type LifeEvent } from '@life-rpg/core';
import { createEventStore, createSupabaseRemote, type EventStore } from '@life-rpg/data';
import { registry } from '@life-rpg/module-demo';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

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
  const [events, setEvents] = useState<LifeEvent[]>(() => store.events());
  const [pending, setPending] = useState(() => store.pendingCount());
  const [sync, setSync] = useState<SyncState>('sincronizando');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setEvents(store.events());
    setPending(store.pendingCount());
  }, [store]);

  const syncNow = useCallback(async () => {
    setSync('sincronizando');
    const result = await store.sync();
    setSync(result.online ? 'em dia' : 'offline');
    setError(result.online ? result.error : null);
    refresh();
  }, [store, refresh]);

  // Sincroniza ao abrir e sempre que o app volta para o primeiro plano.
  useEffect(() => {
    void syncNow();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncNow();
    });
    return () => sub.remove();
  }, [syncNow]);

  const record = useCallback(
    async (type: string, payload: Record<string, unknown>) => {
      try {
        const result = await store.record({
          id: randomUUID(),
          module: 'demo',
          type,
          occurredAt: new Date().toISOString(),
          payload,
          source: 'manual',
        });
        setSync(result.error === null ? 'em dia' : 'offline');
        setError(result.ledgerError);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
      refresh();
    },
    [store, refresh],
  );

  const sheet = useMemo(() => buildSheet(scoreEvents(events, registry)), [events]);
  return { events, sheet, pending, sync, error, record, syncNow, clear: store.clear };
}
