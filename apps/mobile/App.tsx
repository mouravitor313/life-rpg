import { ATTRIBUTES, type LifeEvent } from '@life-rpg/core';
import { describeGtdEvent, isQuietEvent, type GtdItem } from '@life-rpg/module-gtd';
import { HABIT_CHECKED, type Habit } from '@life-rpg/module-habitos';
import { describeQuestEvent, isQuietQuestEvent, toggleWeekly, weeklyQuest, type QuestRecord } from '@life-rpg/module-missoes';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'expo-crypto';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { CaptureButton, Gtd } from './src/Gtd';
import { Habits } from './src/Habits';
import { LABELS } from './src/labels';
import { taskSource, tasksIn } from './src/objectiveSources';
import { Quests } from './src/Quests';
import { cancelReminders, useReminders } from './src/reminders';
import { useSharedCapture } from './src/share';
import { supabase } from './src/supabase';
import { useEvents, useSession } from './src/useLifeRpg';

// Ações provisórias do módulo de exemplo; saem quando `corpo` e `estudos` existirem.
const ACTIONS = [
  { label: 'Treino de 50 min', type: 'demo.workout-completed', payload: { minutes: 50 } },
  { label: 'Estudo de 45 min', type: 'demo.study-session', payload: { minutes: 45 } },
] as const;

const EVENT_LABELS: Record<string, string> = {
  ...Object.fromEntries(ACTIONS.map((a) => [a.type, a.label])),
  'demo.habit-checked': 'Hábito feito',
};

function eventLabel(
  event: LifeEvent,
  habits: readonly Habit[],
  items: readonly GtdItem[],
  quests: readonly QuestRecord[],
): string {
  if (event.type === HABIT_CHECKED) {
    return habits.find((h) => h.id === event.payload['habitId'])?.name ?? 'Hábito feito';
  }
  return describeGtdEvent(event, items) ?? describeQuestEvent(event, quests) ?? EVENT_LABELS[event.type] ?? event.type;
}

export default function App() {
  return (
    <View style={styles.screen}>
      {supabase ? (
        <Gate client={supabase} />
      ) : (
        <View style={styles.center}>
          <Text style={styles.title}>life-rpg</Text>
          <Text style={styles.error}>Falta configurar o banco: preencha apps/mobile/.env.local.</Text>
        </View>
      )}
      <StatusBar style="light" />
    </View>
  );
}

function Gate({ client }: { client: SupabaseClient }) {
  const { session, ready } = useSession(client);
  if (!ready) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>Carregando…</Text>
      </View>
    );
  }
  if (!session) return <Login client={client} />;
  return <Dashboard client={client} session={session} />;
}

function Login({ client }: { client: SupabaseClient }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    const { error: failure } = await client.auth.signInWithPassword({ email: email.trim(), password });
    if (failure) {
      setError(failure.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : failure.message);
    }
    setBusy(false);
  }

  return (
    <View style={styles.center}>
      <Text style={styles.title}>life-rpg</Text>
      <Text style={styles.muted}>Entre com a conta criada no painel do Supabase.</Text>
      <Text style={styles.label}>E-mail</Text>
      <TextInput
        style={styles.input}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        accessibilityLabel="E-mail"
      />
      <Text style={styles.label}>Senha</Text>
      <TextInput
        style={styles.input}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        accessibilityLabel="Senha"
        onSubmitEditing={() => void submit()}
      />
      {error && <Text style={styles.error}>{error}</Text>}
      <Pressable
        style={[styles.button, busy && styles.buttonDisabled]}
        disabled={busy || email === '' || password === ''}
        onPress={() => void submit()}
        accessibilityRole="button"
      >
        <Text style={styles.buttonText}>{busy ? 'Entrando…' : 'Entrar'}</Text>
      </Pressable>
    </View>
  );
}

function Dashboard({ client, session }: { client: SupabaseClient; session: Session }) {
  const {
    events, habits, items, quests, sheet, pending, sync, error,
    recordDemo, checkHabit, saveHabit, applyGtd, applyQuest, recordReview, syncNow, clear,
  } = useEvents(client, session.user.id);
  const reminderWarning = useReminders({ habits, items, onCheck: checkHabit, onChange: applyGtd });
  const shared = useSharedCapture(applyGtd);
  const recent = events.filter((e) => !isQuietEvent(e) && !isQuietQuestEvent(e)).slice(-6).reverse();

  function signOut() {
    const leave = () => {
      clear();
      void cancelReminders();
      void client.auth.signOut();
    };
    if (pending === 0) return leave();
    Alert.alert('Sair', `Há ${pending} registro(s) ainda não enviados. Sair apaga esses registros.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Sair mesmo assim', style: 'destructive', onPress: leave },
    ]);
  }

  const status =
    sync === 'offline' ? 'Sem conexão: mostrando o que está salvo aqui' : sync === 'em dia' ? 'Em dia' : 'Sincronizando…';

  return (
    <>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>life-rpg</Text>
          <Text style={styles.muted}>
            {status}
            {pending > 0 ? ` · ${pending} a enviar` : ''}
          </Text>
        </View>
        <View style={styles.level}>
          <Text style={styles.muted}>Nível</Text>
          <Text style={styles.levelNumber}>{sheet.level}</Text>
        </View>
      </View>

      {error && <Text style={styles.error}>{error}</Text>}
      {shared && <Text style={styles.muted} accessibilityLiveRegion="polite">{shared}</Text>}
      {reminderWarning && <Text style={styles.error}>{reminderWarning}</Text>}

      <Quests quests={quests} habits={habits} events={events} onChange={applyQuest} />

      <Habits habits={habits} events={events} onCheck={checkHabit} onSave={saveHabit} />

      <Gtd
        items={items}
        events={events}
        priorities={tasksIn(weeklyQuest(quests, new Date()))}
        onChange={applyGtd}
        onPriority={(item) => applyQuest(toggleWeekly(taskSource(item), randomUUID(), quests, new Date()))}
        onReview={recordReview}
      />

      <Text style={styles.section}>REGISTRAR</Text>
      {ACTIONS.map((a) => (
        <Pressable
          key={a.type}
          style={styles.button}
          onPress={() => void recordDemo(a.type, a.payload)}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>{a.label}</Text>
        </Pressable>
      ))}

      <Text style={styles.section}>ATRIBUTOS</Text>
      {ATTRIBUTES.map((a) => {
        const attr = sheet.attributes[a];
        const span = attr.xpIntoLevel + attr.xpToNext;
        const pct = span === 0 ? 100 : Math.round((attr.xpIntoLevel / span) * 100);
        return (
          <View key={a} style={styles.attribute}>
            <View style={styles.row}>
              <Text style={styles.name}>{LABELS[a]}</Text>
              <Text style={styles.text}>Nv {attr.level}</Text>
            </View>
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${pct}%` }]} />
            </View>
          </View>
        );
      })}

      <Text style={styles.section}>ÚLTIMOS REGISTROS</Text>
      {recent.length === 0 ? (
        <Text style={styles.muted}>Nada registrado ainda.</Text>
      ) : (
        recent.map((e) => (
          <View key={e.id} style={styles.row}>
            <Text style={styles.text}>{eventLabel(e, habits, items, quests)}</Text>
            <Text style={styles.muted}>
              {new Date(e.occurredAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
            </Text>
          </View>
        ))
      )}

      <View style={styles.footer}>
        <Pressable onPress={() => void syncNow()} accessibilityRole="button" hitSlop={12}>
          <Text style={styles.link}>Sincronizar</Text>
        </Pressable>
        <Pressable onPress={signOut} accessibilityRole="button" hitSlop={12}>
          <Text style={styles.link}>Sair</Text>
        </Pressable>
      </View>
    </ScrollView>
    <CaptureButton onChange={applyGtd} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#101418' },
  center: { flex: 1, justifyContent: 'center', padding: 24 },
  content: { padding: 20, paddingTop: 64, paddingBottom: 112 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  headerText: { flex: 1, paddingRight: 12 },
  title: { color: '#e8edf2', fontSize: 28, fontWeight: '700' },
  muted: { color: '#8a99a8', fontSize: 13, marginTop: 4 },
  text: { color: '#e8edf2', fontSize: 15 },
  error: { color: '#ff8f8f', fontSize: 14, marginTop: 12 },
  label: { color: '#8a99a8', fontSize: 13, marginTop: 20, marginBottom: 6 },
  input: {
    backgroundColor: '#182028',
    borderColor: '#2a3542',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: '#e8edf2',
    fontSize: 16,
  },
  button: {
    backgroundColor: '#5fd4a0',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#0b1410', fontSize: 16, fontWeight: '600' },
  level: { alignItems: 'flex-end' },
  levelNumber: { color: '#e8edf2', fontSize: 44, fontWeight: '700', lineHeight: 48 },
  section: { color: '#8a99a8', fontSize: 12, letterSpacing: 1.5, marginTop: 32, marginBottom: 8 },
  attribute: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#2a3542' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  name: { color: '#e8edf2', fontSize: 15, fontWeight: '600' },
  bar: { height: 8, backgroundColor: '#2a3542', borderRadius: 4, overflow: 'hidden', marginTop: 6 },
  barFill: { height: 8, backgroundColor: '#5fd4a0' },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 40 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
});
