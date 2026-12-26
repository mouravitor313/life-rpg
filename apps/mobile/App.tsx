import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Attributes } from './src/Attributes';
import { applyGtd, CaptureButton } from './src/Gtd';
import { habitActions } from './src/Habits';
import { cancelReminders, useReminders } from './src/reminders';
import { useSharedCapture } from './src/share';
import { describeEvent, isQuiet, SCREENS } from './src/screens';
import { supabase } from './src/supabase';
import { useLifeRpg, useSession } from './src/useLifeRpg';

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
  const life = useLifeRpg(client, session.user.id);
  const { events, data, ledger, sheet, pending, sync, error, syncNow, clear } = life;
  const reminderWarning = useReminders({
    habits: data.habits,
    items: data.items,
    onCheck: habitActions(life).check,
    onChange: applyGtd(life),
  });
  const shared = useSharedCapture(applyGtd(life));
  const recent = events.filter((e) => !isQuiet(e)).slice(-6).reverse();
  const byId = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const describeById = (id: string) => {
    const event = byId.get(id);
    return event ? describeEvent(event, data) : 'Registro';
  };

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

      {SCREENS.map(({ Section }, i) => <Section key={i} life={life} />)}

      <Attributes sheet={sheet} ledger={ledger} describe={describeById} />

      <Text style={styles.section}>ÚLTIMOS REGISTROS</Text>
      {recent.length === 0 ? (
        <Text style={styles.muted}>Nada registrado ainda.</Text>
      ) : (
        recent.map((e) => (
          <View key={e.id} style={styles.row}>
            <Text style={styles.text}>{describeEvent(e, data)}</Text>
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
    <CaptureButton onChange={applyGtd(life)} />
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
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 40 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
});
