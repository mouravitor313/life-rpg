import type { LifeEvent } from '@life-rpg/core';
import { randomUUID } from 'expo-crypto';
import { Pressable, StyleSheet, Text } from 'react-native';
import type { ModuleScreen } from './screens';

// Ações provisórias do módulo de exemplo; saem quando `corpo` e `estudos` existirem.
const ACTIONS = [
  { label: 'Treino de 50 min', type: 'demo.workout-completed', payload: { minutes: 50 } },
  { label: 'Estudo de 45 min', type: 'demo.study-session', payload: { minutes: 45 } },
] as const;

const EVENT_LABELS: Record<string, string> = {
  ...Object.fromEntries(ACTIONS.map((a) => [a.type, a.label])),
  'demo.habit-checked': 'Hábito feito',
};

function demoEvent({ type, payload }: (typeof ACTIONS)[number]): LifeEvent {
  return { id: randomUUID(), module: 'demo', type, occurredAt: new Date().toISOString(), payload, source: 'manual' };
}

export const demoScreen: ModuleScreen = {
  describe: (event) => EVENT_LABELS[event.type] ?? null,
  Section: ({ life }) => (
    <>
      <Text style={styles.section}>REGISTRAR</Text>
      {ACTIONS.map((a) => (
        <Pressable
          key={a.type}
          style={styles.button}
          onPress={() => void life.record(demoEvent(a))}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>{a.label}</Text>
        </Pressable>
      ))}
    </>
  ),
};

const styles = StyleSheet.create({
  section: { color: '#8a99a8', fontSize: 12, letterSpacing: 1.5, marginTop: 32, marginBottom: 8 },
  button: {
    backgroundColor: '#5fd4a0',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  buttonText: { color: '#0b1410', fontSize: 16, fontWeight: '600' },
});
